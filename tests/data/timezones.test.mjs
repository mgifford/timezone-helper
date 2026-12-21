import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadApp } from "../helpers/load-app.mjs";
import { RULE_METADATA } from "../../src/timezone-rules-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (relativePath) =>
  JSON.parse(readFileSync(path.join(ROOT, relativePath), "utf8"));

const cities = readJson("data/timezones-complete.json");
const metadata = readJson("data/metadata.json");
const knownDefects = readJson("tests/fixtures/known-defects.json");

test("dataset size and timezone count match metadata", () => {
  assert.equal(metadata.entryCount, cities.length);
  assert.equal(
    metadata.uniqueTimezoneIdentifiers,
    new Set(cities.map((city) => city.tz)).size,
  );
});

test("rule metadata and metadata.json identify the same pinned release", () => {
  assert.equal(metadata.tzdbVersion, RULE_METADATA.release);
  assert.equal(metadata.tzdbReleaseDate, RULE_METADATA.releaseDate);
  assert.equal(metadata.tzdbReleaseCommit, RULE_METADATA.releaseCommit);
  assert.equal(metadata.rulesSupportedFrom, RULE_METADATA.supportedFrom);
  assert.equal(metadata.rulesSupportedTo, RULE_METADATA.supportedTo);
  assert.deepEqual(metadata.rulesSourceSha512, {
    tzdata: RULE_METADATA.sources.tzdata.sha512,
    tzcode: RULE_METADATA.sources.tzcode.sha512,
  });
});

test("every city has the fields the app requires and bounded coordinates", () => {
  for (const city of cities) {
    assert.equal(typeof city.city, "string", "city name must be a string");
    assert.ok(city.city.length > 0, "city name must not be empty");
    assert.equal(typeof city.tz, "string", "IANA zone must be a string");
    assert.ok(city.tz.length > 0, "IANA zone must not be empty");
    assert.equal(typeof city.countryCode, "string");
    assert.ok(city.countryCode.length > 0, "country code must not be empty");
    assert.equal(typeof city.observesDst, "boolean");
    assert.ok(Number.isFinite(city.lat) && city.lat >= -90 && city.lat <= 90);
    assert.ok(Number.isFinite(city.lon) && city.lon >= -180 && city.lon <= 180);
    assert.ok(
      Array.isArray(city.identifiers) && city.identifiers.includes(city.tz),
      "the primary zone must appear in its identifier list",
    );
  }
});

test("stable city slugs and visible city/country labels are unique", () => {
  const app = loadApp();
  app.context.__cities = cities;
  const slugs = app.evaluateJson(
    "__cities.map((city) => slugifyCity(city.city, city.countryCode))",
  );

  assert.equal(new Set(slugs).size, cities.length, "city slugs must be unique");
  assert.ok(slugs.every(Boolean), "city slugs must not be empty");

  const labels = cities.map((city) => `${city.city}, ${city.countryCode}`);
  assert.equal(
    new Set(labels).size,
    cities.length,
    "city/country labels must disambiguate every city",
  );
});

test("known-defect inventory links to issues and has reproducible descriptions", () => {
  assert.ok(Array.isArray(knownDefects.defects));
  assert.ok(knownDefects.defects.length > 0);

  const ids = new Set();
  for (const defect of knownDefects.defects) {
    assert.match(defect.id, /^[a-z0-9-]+$/, "defect ids are stable kebab-case");
    assert.ok(!ids.has(defect.id), `duplicate defect id: ${defect.id}`);
    ids.add(defect.id);
    assert.match(
      defect.issue,
      /^https:\/\/github\.com\/mgifford\/timezone-helper\/issues\/\d+$/,
    );
    assert.ok(defect.title.length > 0);
    assert.ok(defect.expected.length > 0);
    assert.ok(defect.actual.length > 0);
    assert.ok(Array.isArray(defect.steps) && defect.steps.length > 0);
  }
});
