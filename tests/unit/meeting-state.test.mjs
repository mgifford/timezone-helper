import assert from "node:assert/strict";
import test from "node:test";
import { SCORING_POLICY_VERSION } from "../../src/meeting-scoring.js";
import {
  MAX_PARTICIPANTS,
  makeDefaultMeetingState,
  normalizeMeetingState,
  parseMeetingHash,
  parseStoredMeetingState,
  serializeMeetingState,
  serializeStoredMeetingState,
} from "../../src/meeting-state.js";

const sampleState = {
  version: 2,
  referenceZone: "America/Toronto",
  date: "2026-07-15",
  durationMinutes: 90,
  proposedTime: "19:00",
  foldOccurrence: null,
  scoringPolicy: SCORING_POLICY_VERSION,
  cities: [
    { slug: "paris_fr", people: 1 },
    { slug: "ottawa_ca", people: 0 },
  ],
  ruleVersion: "2026f",
};

test("default state uses today in the chosen zone and no invented city or time", () => {
  const state = makeDefaultMeetingState({
    referenceZone: "America/Toronto",
    nowMs: Date.parse("2026-12-21T01:00:00.000Z"),
  });

  assert.equal(state.referenceZone, "America/Toronto");
  assert.equal(state.date, "2026-12-20");
  assert.equal(state.durationMinutes, 60);
  assert.equal(state.proposedTime, null);
  assert.equal(state.foldOccurrence, null);
  assert.deepEqual(state.cities, []);
  assert.equal(state.ruleVersion, "2026f");

  assert.equal(
    makeDefaultMeetingState({ referenceZone: "Not/AZone" }).referenceZone,
    "UTC",
  );
});

test("v2 serialization round-trips explicit zero and the reference settings", () => {
  const hash = serializeMeetingState(sampleState);

  assert.equal(
    hash,
    "#/v2/?zone=America%2FToronto&date=2026-07-15&minutes=90&time=19%3A00&scoring=minute-burden-v1&cities=paris_fr%3A1%2Cottawa_ca%3A0&rules=2026f",
  );
  assert.deepEqual(
    parseMeetingHash(hash, {
      cityExists: slug => ["paris_fr", "ottawa_ca"].includes(slug),
    }),
    { kind: "v2", state: sampleState, issues: [], missing: [] },
  );
});

test("a fold occurrence survives serialization and parsing", () => {
  const foldState = {
    ...sampleState,
    date: "2026-11-01",
    proposedTime: "01:30",
    foldOccurrence: "later",
  };

  const parsed = parseMeetingHash(serializeMeetingState(foldState));

  assert.equal(parsed.kind, "v2");
  assert.equal(parsed.state.foldOccurrence, "later");
  assert.equal(parsed.state.proposedTime, "01:30");
});

test("a v2 link without a scoring policy is readable and marks the missing policy", () => {
  const hash = serializeMeetingState(sampleState).replace(
    `&scoring=${SCORING_POLICY_VERSION}`,
    "",
  );
  const parsed = parseMeetingHash(hash);

  assert.equal(parsed.kind, "v2");
  assert.equal(parsed.state.scoringPolicy, null);
  assert.deepEqual(parsed.missing, ["scoring policy"]);
});

test("null proposed time omits time and fold parameters", () => {
  const state = { ...sampleState, proposedTime: null };
  const hash = serializeMeetingState(state);

  assert.ok(!hash.includes("&time="));
  assert.ok(!hash.includes("&fold="));
  assert.equal(parseMeetingHash(hash).state.proposedTime, null);
});

test("legacy city-only links load with identified defaults", () => {
  const parsed = parseMeetingHash(
    "#/utc/auckland_nz/tokyo_jp:7/paris_fr/calgary_ca:2/ottawa_ca",
    {
      defaultReferenceZone: "America/Toronto",
      nowMs: Date.parse("2026-07-15T20:00:00.000Z"),
      cityExists: slug =>
        ["auckland_nz", "tokyo_jp", "paris_fr", "calgary_ca", "ottawa_ca"].includes(
          slug,
        ),
    },
  );

  assert.equal(parsed.kind, "legacy");
  assert.equal(parsed.state.referenceZone, "America/Toronto");
  assert.equal(parsed.state.date, "2026-07-15");
  assert.equal(parsed.state.durationMinutes, 60);
  assert.equal(parsed.state.proposedTime, null);
  assert.equal(parsed.state.ruleVersion, "2026f");
  assert.deepEqual(parsed.state.cities, [
    { slug: "auckland_nz", people: 1 },
    { slug: "tokyo_jp", people: 7 },
    { slug: "paris_fr", people: 1 },
    { slug: "calgary_ca", people: 2 },
    { slug: "ottawa_ca", people: 1 },
  ]);
  assert.deepEqual(parsed.missing, [
    "reference timezone",
    "meeting date",
    "meeting length",
    "proposed time",
    "time-zone rules version",
    "scoring policy",
  ]);
});

test("legacy links preserve explicit zero and report skipped bad entries", () => {
  const parsed = parseMeetingHash(
    "#/utc/tokyo_jp:abc/paris_fr:0/london_gb:-2/unknown_slug/auckland_nz/auckland_nz:2",
    {
      defaultReferenceZone: "UTC",
      cityExists: slug => ["paris_fr", "auckland_nz"].includes(slug),
    },
  );

  assert.equal(parsed.kind, "legacy");
  assert.deepEqual(parsed.state.cities, [
    { slug: "paris_fr", people: 0 },
    { slug: "auckland_nz", people: 1 },
  ]);
  assert.ok(parsed.issues.length >= 4);
  assert.ok(parsed.issues.some(item => item.code === "legacy-unknown-city"));
  assert.ok(parsed.issues.some(item => item.code === "legacy-duplicate-city"));
});

test("unknown and malformed v2 links are rejected as a whole with a reason", () => {
  const cases = [
    [
      serializeMeetingState(sampleState) + "&extra=1",
      "unknown-parameter",
    ],
    [
      serializeMeetingState(sampleState).replace("minutes=90", "minutes=91"),
      "invalid-duration",
    ],
    [
      serializeMeetingState(sampleState).replace(
        "date=2026-07-15",
        "date=2026-02-30",
      ),
      "invalid-date",
    ],
    [
      serializeMeetingState(sampleState).replace("paris_fr", "not_a_city"),
      "unknown-city",
    ],
    [
      serializeMeetingState(sampleState).replace("rules=2026f", ""),
      "invalid-rule-version",
    ],
    [
      serializeMeetingState({ ...sampleState, proposedTime: null }) +
        "&fold=earlier",
      "fold-without-time",
    ],
  ];

  for (const [hash, code] of cases) {
    const parsed = parseMeetingHash(hash, {
      cityExists: slug => slug !== "not_a_city",
    });
    assert.equal(parsed.kind, "invalid", hash);
    assert.equal(parsed.state, null, hash);
    assert.ok(parsed.issues.some(item => item.code === code), code);
  }
});

test("duplicate cities and out-of-range counts are rejected in v2 links", () => {
  const hash = serializeMeetingState(sampleState);
  const duplicate = hash.replace(
    "cities=paris_fr%3A1%2Cottawa_ca%3A0",
    "cities=paris_fr%3A1%2Cparis_fr%3A1",
  );
  const count = hash.replace("ottawa_ca%3A0", `ottawa_ca%3A${MAX_PARTICIPANTS + 1}`);

  assert.ok(
    parseMeetingHash(duplicate).issues.some(item => item.code === "duplicate-city"),
  );
  assert.ok(
    parseMeetingHash(count).issues.some(item => item.code === "invalid-count"),
  );
});

test("unsupported hashes and malformed state objects do not throw", () => {
  assert.equal(parseMeetingHash("").kind, "empty");
  assert.equal(parseMeetingHash("#").kind, "empty");
  assert.equal(parseMeetingHash("#/v1/paris_fr").kind, "invalid");
  assert.equal(parseMeetingHash("#/utc").kind, "legacy");
  assert.equal(normalizeMeetingState(null).state, null);
  assert.equal(normalizeMeetingState({ version: 1 }).state, null);
  assert.throws(
    () => serializeMeetingState({ ...sampleState, date: "not-a-date" }),
    /meeting date/i,
  );
});

test("stored state validates and corrupt or old storage is ignored safely", () => {
  const raw = serializeStoredMeetingState(sampleState);
  assert.deepEqual(parseStoredMeetingState(raw), {
    state: sampleState,
    issues: [],
  });

  assert.equal(parseStoredMeetingState("{bad json").state, null);
  assert.equal(parseStoredMeetingState("null").state, null);
  assert.equal(
    parseStoredMeetingState(JSON.stringify({ cities: [], params: {} })).state,
    null,
  );
});

test("normalization enforces count bounds, duplicate cities, and fold shape", () => {
  const result = normalizeMeetingState({
    ...sampleState,
    proposedTime: null,
    foldOccurrence: "earlier",
    cities: [
      { slug: "paris_fr", people: -1 },
      { slug: "paris_fr", people: 1 },
    ],
  });

  assert.equal(result.state, null);
  assert.ok(result.issues.some(item => item.code === "invalid-city"));
  assert.ok(result.issues.some(item => item.code === "fold-without-time"));
  assert.equal(
    normalizeMeetingState({ ...sampleState, durationMinutes: 0 }).state,
    null,
  );
});
