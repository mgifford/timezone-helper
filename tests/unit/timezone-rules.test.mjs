import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  SUPPORTED_FROM_MS,
  SUPPORTED_TO_MS,
  TimezoneRuleError,
  getRuleMetadata,
  getZoneIdentifiers,
  hasZone,
  isDstAt,
  localPartsAt,
  offsetAt,
  transitionsBetween,
} from "../../src/timezone-rules.js";
import {
  RULE_METADATA,
  TIMEZONE_RULES_DATA,
} from "../../src/timezone-rules-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (relativePath) =>
  JSON.parse(readFileSync(path.join(ROOT, relativePath), "utf8"));
const fixture = readJson("tests/fixtures/timezone-rules.json");

test("the reference-zone picker list is sorted, unique, and includes aliases", () => {
  const identifiers = getZoneIdentifiers();

  assert.equal(identifiers.length, Object.keys(TIMEZONE_RULES_DATA.zones).length);
  assert.deepEqual(identifiers, [...identifiers].sort());
  assert.equal(new Set(identifiers).size, identifiers.length);
  assert.ok(identifiers.includes("Asia/Calcutta"));
  assert.ok(identifiers.every(hasZone));
});
const cities = readJson("data/timezones-complete.json");

function localText(parts) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

test("metadata identifies the pinned release, sources, support bounds and counts", () => {
  const metadata = getRuleMetadata();

  assert.equal(metadata.release, fixture.source.release);
  assert.equal(metadata.releaseDate, fixture.source.releaseDate);
  assert.equal(metadata.releaseCommit, fixture.source.releaseCommit);
  assert.equal(metadata.supportedFrom, "1970-01-01T00:00:00.000Z");
  assert.equal(metadata.supportedTo, "2101-01-01T00:00:00.000Z");
  assert.equal(SUPPORTED_FROM_MS, Date.UTC(1970, 0, 1));
  assert.equal(SUPPORTED_TO_MS, Date.UTC(2101, 0, 1));
  assert.match(metadata.sources.tzdata.sha512, /^[a-f0-9]{128}$/);
  assert.match(metadata.sources.tzcode.sha512, /^[a-f0-9]{128}$/);
  assert.equal(metadata.zoneCount, Object.keys(TIMEZONE_RULES_DATA.zones).length);
  assert.equal(metadata.timelineCount, TIMEZONE_RULES_DATA.timelines.length);
  assert.equal(
    metadata.transitionCount,
    TIMEZONE_RULES_DATA.timelines.reduce(
      (total, timeline) => total + timeline[2].length,
      0,
    ),
  );
  assert.notEqual(getRuleMetadata().sources.tzdata, metadata.sources.tzdata);
});

test("every city identifier used by the app is covered by the pinned rules", () => {
  const identifiers = new Set();

  for (const city of cities) {
    identifiers.add(city.tz);
    for (const identifier of city.identifiers) identifiers.add(identifier);
  }

  for (const identifier of identifiers) {
    assert.ok(hasZone(identifier), `missing rules for ${identifier}`);
  }
});

test("instant fixtures match pinned offsets, wall times and DST flags", () => {
  for (const fixtureCase of fixture.instantCases) {
    const instantMs = Date.parse(fixtureCase.instant);

    for (const [zoneId, expected] of Object.entries(fixtureCase.zones)) {
      assert.equal(
        offsetAt(instantMs, zoneId),
        expected.offsetSeconds,
        `${zoneId} offset at ${fixtureCase.instant}`,
      );
      assert.equal(
        isDstAt(instantMs, zoneId),
        expected.isDst,
        `${zoneId} DST flag at ${fixtureCase.instant}`,
      );
      assert.equal(
        localText(localPartsAt(instantMs, zoneId)),
        expected.local,
        `${zoneId} local time at ${fixtureCase.instant}`,
      );
    }
  }
});

test("transition fixtures have the exact before/after offsets and DST flags", () => {
  for (const fixtureCase of fixture.transitionCases) {
    const instantMs = Date.parse(fixtureCase.at);
    const { zone } = fixtureCase;

    assert.equal(
      offsetAt(instantMs - 1, zone),
      fixtureCase.before.offsetSeconds,
      `${zone} offset immediately before ${fixtureCase.at}`,
    );
    assert.equal(
      isDstAt(instantMs - 1, zone),
      fixtureCase.before.isDst,
      `${zone} DST flag immediately before ${fixtureCase.at}`,
    );
    assert.equal(offsetAt(instantMs, zone), fixtureCase.after.offsetSeconds);
    assert.equal(isDstAt(instantMs, zone), fixtureCase.after.isDst);

    const transitions = transitionsBetween(zone, instantMs, instantMs + 1);
    assert.deepEqual(transitions, [
      {
        instantMs,
        offsetSeconds: fixtureCase.after.offsetSeconds,
        isDst: fixtureCase.after.isDst,
      },
    ]);
    assert.deepEqual(
      transitionsBetween(zone, instantMs - 1, instantMs),
      [],
      "transition ranges exclude their upper bound",
    );
  }
});

test("permanent-time and no-transition zones do not invent DST transitions", () => {
  for (const zoneId of fixture.noTransitionsIn2026) {
    assert.deepEqual(
      transitionsBetween(zoneId, Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)),
      [],
      `${zoneId} should have no 2026 transitions`,
    );
  }

  assert.equal(isDstAt(Date.parse("2026-07-15T12:00:00Z"), "America/Vancouver"), true);
  assert.equal(isDstAt(Date.parse("2027-07-15T12:00:00Z"), "America/Vancouver"), false);
});

test("the 2026 autumn change does not roll back affected offsets", () => {
  for (const check of fixture.rollbackChecks) {
    assert.equal(
      offsetAt(Date.parse(check.before), check.zone),
      check.beforeOffset,
      `${check.zone} offset before the autumn transition`,
    );
    assert.equal(
      offsetAt(Date.parse(check.after), check.zone),
      check.afterOffset,
      `${check.zone} offset after the autumn transition`,
    );
  }
});

test("aliases preserve the full supported-range behavior of their target", () => {
  for (const { alias, canonical } of fixture.aliases) {
    assert.ok(hasZone(alias), `missing alias ${alias}`);
    assert.ok(hasZone(canonical), `missing target ${canonical}`);
    assert.deepEqual(
      transitionsBetween(alias, SUPPORTED_FROM_MS, SUPPORTED_TO_MS),
      transitionsBetween(canonical, SUPPORTED_FROM_MS, SUPPORTED_TO_MS),
      `${alias} must match ${canonical}`,
    );
  }
});

test("invalid zones, instants and ranges fail loudly", () => {
  assert.throws(
    () => offsetAt(SUPPORTED_FROM_MS, "Not/A_Zone"),
    (error) => error instanceof TimezoneRuleError && error.code === "UNKNOWN_ZONE",
  );
  assert.throws(
    () => offsetAt(SUPPORTED_FROM_MS - 1, "UTC"),
    (error) => error instanceof TimezoneRuleError && error.code === "OUT_OF_RANGE",
  );
  assert.throws(
    () => offsetAt(SUPPORTED_TO_MS, "UTC"),
    (error) => error instanceof TimezoneRuleError && error.code === "OUT_OF_RANGE",
  );
  assert.throws(
    () => localPartsAt(Number.NaN, "UTC"),
    (error) => error instanceof TimezoneRuleError && error.code === "INVALID_INSTANT",
  );
  assert.throws(
    () => transitionsBetween("UTC", SUPPORTED_TO_MS, SUPPORTED_TO_MS - 1),
    (error) => error instanceof TimezoneRuleError && error.code === "OUT_OF_RANGE",
  );
});

test("supported range boundaries allow offset lookups and transition-window ends", () => {
  assert.equal(offsetAt(SUPPORTED_FROM_MS, "UTC"), 0);
  assert.equal(offsetAt(SUPPORTED_TO_MS - 1, "UTC"), 0);
  assert.deepEqual(
    transitionsBetween("UTC", SUPPORTED_TO_MS, SUPPORTED_TO_MS),
    [],
  );
  assert.ok(RULE_METADATA.zoneCount > 0);
});
