import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  WORLD_MAP,
  markerRadius,
  projectLatLonToSvg
} from "../../src/world-map.js";
import {
  WORLD_LAND_PATH,
  WORLD_LAND_STATS
} from "../../src/world-land-path.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = readFileSync(
  path.join(ROOT, "data/natural-earth-110m/ne_110m_land.geojson")
);
const collection = JSON.parse(source.toString("utf8"));
const cities = JSON.parse(
  readFileSync(path.join(ROOT, "data/timezones-complete.json"), "utf8")
);

const roundCoordinate = value =>
  Number.isInteger(Math.round(value * 10) / 10)
    ? String(Math.round(value * 10) / 10)
    : (Math.round(value * 10) / 10).toFixed(1);

test("Natural Earth land source is pinned, public domain, and used by a reproducible path generator", () => {
  assert.equal(
    createHash("sha256").update(source).digest("hex"),
    WORLD_MAP.sourceSha256
  );
  assert.match(WORLD_MAP.license, /Public domain/i);
  assert.match(WORLD_MAP.licenseUrl, /naturalearthdata\.com\/about\/terms-of-use/);
  assert.equal(WORLD_MAP.sourceDataset, "Natural Earth 1:110m Land");
  assert.equal(WORLD_MAP.projection, "equirectangular");
  assert.equal(WORLD_MAP.viewBox, "0 0 1200 600");
  assert.equal(WORLD_MAP.generator, "scripts/build-world-map.mjs");
  assert.equal(
    collection.features.reduce(
      (total, feature) => total + feature.geometry.coordinates.length,
      0
    ),
    WORLD_LAND_STATS.sourceRings
  );
});

test("land path and participant markers share the documented equirectangular projection and viewBox", () => {
  assert.deepEqual(projectLatLonToSvg(90, -180), { x: 16, y: 8 });
  assert.deepEqual(projectLatLonToSvg(-90, 180), { x: 1184, y: 592 });
  assert.equal(projectLatLonToSvg(90.001, 0), null);
  assert.equal(projectLatLonToSvg(0, 180.001), null);
  assert.equal(projectLatLonToSvg(Number.NaN, 0), null);
  assert.equal(projectLatLonToSvg(null, 0), null);

  const expected = [
    ["Paris", 48.8567, 2.3522, 607.63, 141.49],
    ["Toronto", 43.7417, -79.3733, 342.48, 158.08],
    ["Vancouver", 49.25, -123.1, 200.61, 140.21],
    ["Sydney", -33.8667, 151.2, 1090.56, 409.88],
    ["Kathmandu", 27.71, 85.32, 876.82, 210.10],
    ["Auckland", -36.8492, 174.7653, 1167.02, 419.56],
    ["Apia", -13.8333, -171.75, 42.77, 344.88],
    ["Neiafu", -18.6508, -173.9831, 35.52, 360.51],
    ["Pago Pago", -14.274, -170.7046, 46.16, 346.31]
  ];
  for (const [name, lat, lon, x, y] of expected) {
    const projected = projectLatLonToSvg(lat, lon);
    assert.ok(projected, name);
    assert.equal(projected.x.toFixed(2), x.toFixed(2), name);
    assert.equal(projected.y.toFixed(2), y.toFixed(2), name);
  }

  const firstRing = collection.features[0].geometry.coordinates[0];
  const firstPoint = firstRing[0];
  const firstProjected = projectLatLonToSvg(firstPoint[1], firstPoint[0]);
  assert.equal(
    WORLD_LAND_PATH.startsWith(
      `M${roundCoordinate(firstProjected.x)} ${roundCoordinate(firstProjected.y)}`
    ),
    true,
    "the land path starts with the same projected first coordinate"
  );
  assert.equal(
    (WORLD_LAND_PATH.match(/M/g) || []).length,
    WORLD_LAND_STATS.sourceRings
  );
  assert.equal(
    WORLD_LAND_STATS.polarAntimeridianEdges,
    1,
    "the only antimeridian jump is the documented Antarctica pole edge"
  );
});

test("all city coordinates fit within the shared viewBox with the largest marker radius", () => {
  assert.ok(cities.length > 2000, "expected the full city dataset");
  let checked = 0;
  for (const city of cities) {
    const projected = projectLatLonToSvg(city.lat, city.lon);
    assert.ok(projected, `${city.city}, ${city.countryCode}`);
    const radius = markerRadius(999);
    assert.ok(
      projected.x - radius >= 0 &&
        projected.x + radius <= WORLD_MAP.width &&
        projected.y - radius >= 0 &&
        projected.y + radius <= WORLD_MAP.height,
      `${city.city}, ${city.countryCode} with maximum marker radius`
    );
    checked += 1;
  }
  assert.equal(checked, cities.length);
});

test("marker size increases with participant count and never exceeds the boundary-safe maximum", () => {
  assert.equal(markerRadius(0), 0);
  const radii = [1, 2, 4, 9, 16].map(markerRadius);
  assert.ok(radii.every((radius, index) => index === 0 || radius > radii[index - 1]));
  assert.ok(radii.every(radius => radius <= 12));
  assert.equal(markerRadius(100), 12);
  assert.equal(markerRadius(999), 12);
});
