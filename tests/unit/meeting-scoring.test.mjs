import assert from "node:assert/strict";
import test from "node:test";
import { localPartsAt } from "../../src/timezone-rules.js";
import { resolveWallTime } from "../../src/meeting-time.js";
import {
  CATEGORY_WEIGHTS,
  burdenPerPerson,
  classifyHour,
  compareMeetingChoices,
  describeScoreBreakdown,
  formatBurdenPoints,
  measureMinutesInZone,
  meetingScoreLabel,
  scoreMeetingInZone,
  summarizeMeetingScores,
} from "../../src/meeting-scoring.js";

const start = (iso) => Date.parse(iso);
const iso = (instantMs) => new Date(instantMs).toISOString();
const totalMinutes = (minutes) =>
  Object.values(minutes).reduce((total, value) => total + value, 0);

test("hour classification boundaries and burden weights are explicit", () => {
  const expected = [
    "terrible",
    "terrible",
    "terrible",
    "terrible",
    "terrible",
    "poor",
    "poor",
    "ok",
    "ok",
    "good",
    "good",
    "good",
    "good",
    "good",
    "good",
    "good",
    "good",
    "ok",
    "ok",
    "ok",
    "ok",
    "poor",
    "poor",
    "terrible",
  ];

  for (let hour = 0; hour < 24; hour++) {
    assert.equal(classifyHour(hour), expected[hour], `hour ${hour}`);
  }
  assert.deepEqual({ ...CATEGORY_WEIGHTS }, {
    good: 0,
    ok: 1,
    poor: 3,
    terrible: 6,
  });
  assert.throws(() => classifyHour(24), RangeError);
});

test("the complete interval is charged, not just its start and end hours", () => {
  const exactEnd = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T16:00:00.000Z"),
    60,
  );
  assert.deepEqual(exactEnd.minutes, {
    good: 60,
    ok: 0,
    poor: 0,
    terrible: 0,
  });
  assert.equal(exactEnd.category, "good");
  assert.equal(exactEnd.label, "all 60 min within 09:00–17:00");
  assert.equal(exactEnd.burdenPerPerson, 0);

  const halfHourLate = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T16:00:00.000Z"),
    90,
  );
  assert.deepEqual(halfHourLate.minutes, {
    good: 60,
    ok: 30,
    poor: 0,
    terrible: 0,
  });
  assert.equal(halfHourLate.category, "ok");
  assert.equal(halfHourLate.label, "30 min outside 09:00–17:00");
  assert.equal(halfHourLate.burdenPerPerson, 30);
  assert.equal(
    halfHourLate.breakdown,
    "60 min within 09:00–17:00; 30 min early/late (07:00–09:00 or 17:00–21:00)",
  );
});

test("early, late, less convenient, and overnight bands produce the expected burden", () => {
  const early = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T08:30:00.000Z"),
    60,
  );
  assert.deepEqual(early.minutes, {
    good: 30,
    ok: 30,
    poor: 0,
    terrible: 0,
  });
  assert.equal(early.burdenPerPerson, 30);

  const late = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T17:00:00.000Z"),
    60,
  );
  assert.deepEqual(late.minutes, {
    good: 0,
    ok: 60,
    poor: 0,
    terrible: 0,
  });
  assert.equal(late.label, "60 min outside 09:00–17:00");

  const lessConvenient = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T22:00:00.000Z"),
    60,
  );
  assert.equal(lessConvenient.category, "poor");
  assert.equal(lessConvenient.burdenPerPerson, 180);
  assert.equal(lessConvenient.label, "60 min in less convenient hours");

  const overnight = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T23:30:00.000Z"),
    60,
  );
  assert.deepEqual(overnight.minutes, {
    good: 0,
    ok: 0,
    poor: 0,
    terrible: 60,
  });
  assert.equal(overnight.category, "terrible");
  assert.equal(overnight.burdenPerPerson, 360);
  assert.equal(overnight.label, "60 min overnight (23:00–05:00)");

  const mixed = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T22:30:00.000Z"),
    90,
  );
  assert.deepEqual(mixed.minutes, {
    good: 0,
    ok: 0,
    poor: 30,
    terrible: 60,
  });
  assert.equal(mixed.category, "terrible");
  assert.equal(mixed.burdenPerPerson, 450);
  assert.ok(mixed.breakdown.includes("60 min overnight"));
  assert.ok(mixed.breakdown.includes("30 min less convenient"));
});

test("half-hour and quarter-hour offsets place hour boundaries at the right UTC instants", () => {
  const kolkata = scoreMeetingInZone(
    "Asia/Kolkata",
    start("2026-07-15T03:00:00.000Z"),
    60,
  );
  assert.deepEqual(kolkata.minutes, {
    good: 30,
    ok: 30,
    poor: 0,
    terrible: 0,
  });

  const kathmandu = scoreMeetingInZone(
    "Asia/Kathmandu",
    start("2026-07-15T14:45:00.000Z"),
    60,
  );
  assert.deepEqual(kathmandu.minutes, {
    good: 0,
    ok: 30,
    poor: 30,
    terrible: 0,
  });
  assert.equal(kathmandu.burdenPerPerson, 120);
  assert.equal(kathmandu.category, "poor");
});

test("DST gap and fold intervals keep elapsed duration and use real post-transition clocks", () => {
  const gap = scoreMeetingInZone(
    "America/Toronto",
    start("2026-03-08T06:30:00.000Z"),
    90,
  );
  assert.deepEqual(gap.minutes, {
    good: 0,
    ok: 0,
    poor: 0,
    terrible: 90,
  });
  assert.equal(totalMinutes(gap.minutes), 90);

  const foldFirst = scoreMeetingInZone(
    "America/Toronto",
    start("2026-11-01T05:30:00.000Z"),
    60,
  );
  assert.deepEqual(foldFirst.minutes, {
    good: 0,
    ok: 0,
    poor: 0,
    terrible: 60,
  });
  assert.equal(totalMinutes(foldFirst.minutes), 60);
});

test("classification labels and breakdowns come from the same minute totals", () => {
  const scoring = scoreMeetingInZone(
    "UTC",
    start("2026-01-15T16:00:00.000Z"),
    90,
  );
  assert.equal(scoring.category, "ok");
  assert.equal(meetingScoreLabel(scoring.minutes), scoring.label);
  assert.equal(describeScoreBreakdown(scoring.minutes), scoring.breakdown);
  assert.equal(burdenPerPerson(scoring.minutes), scoring.burdenPerPerson);
  assert.equal(formatBurdenPoints(scoring.burdenPerPerson), "30");
});

test("weighted sums, worst individual burden, and affected counts ignore zero counts", () => {
  const summary = summarizeMeetingScores([
    { people: 3, scoring: { burdenPerPerson: 30 } },
    { people: 2, scoring: { burdenPerPerson: 60 } },
    { people: 4, scoring: { burdenPerPerson: 0 } },
    { people: 0, scoring: { burdenPerPerson: 999 } },
  ]);

  assert.deepEqual(summary, {
    totalParticipants: 9,
    participantsAffected: 5,
    totalWeightedBurden: 210,
    worstIndividualBurden: 60,
  });
  assert.deepEqual(
    summarizeMeetingScores([{ people: 0, scoring: { burdenPerPerson: 12 } }]),
    {
      totalParticipants: 0,
      participantsAffected: 0,
      worstIndividualBurden: 0,
      totalWeightedBurden: 0,
    },
  );
});

test("ranking uses total burden, then worst individual burden, then UTC instant", () => {
  const choices = [
    { name: "later UTC", totalWeightedBurden: 10, worstIndividualBurden: 5, startMs: 300 },
    { name: "earlier UTC", totalWeightedBurden: 10, worstIndividualBurden: 5, startMs: 100 },
    { name: "worse worst", totalWeightedBurden: 10, worstIndividualBurden: 8, startMs: 50 },
    { name: "lower total", totalWeightedBurden: 9, worstIndividualBurden: 100, startMs: 500 },
  ];

  assert.deepEqual(
    choices.sort(compareMeetingChoices).map(choice => choice.name),
    ["lower total", "earlier UTC", "later UTC", "worse worst"],
  );
});

function enumerateQuarterHours(date, zone, durationMinutes) {
  const unique = new Set();
  for (let position = 0; position < 96; position++) {
    const totalMinutes = position * 15;
    const hour = Math.floor(totalMinutes / 60);
    const minute = totalMinutes % 60;
    const time =
      `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const resolution = resolveWallTime(date, time, zone);
    const instants =
      resolution.status === "valid"
        ? [resolution.instantMs]
        : resolution.status === "ambiguous"
          ? resolution.choices.map(choice => choice.instantMs)
          : [];
    for (const instantMs of instants) {
      if (instantMs + durationMinutes * 60000 < Date.UTC(2101, 0, 1)) {
        unique.add(instantMs);
      }
    }
  }
  return [...unique].sort((a, b) => a - b);
}

function rankMeetingChoices(cities, date, zone, durationMinutes) {
  return enumerateQuarterHours(date, zone, durationMinutes)
    .map(startMs => ({
      startMs,
      ...summarizeMeetingScores(
        cities.map(city => ({
          people: city.people,
          scoring: scoreMeetingInZone(city.tz, startMs, durationMinutes),
        })),
      ),
    }))
    .sort(compareMeetingChoices);
}

test("full-day ranking across Asia-Pacific cities differs from the old partial-hour window", () => {
  const cities = [
    { name: "Tokyo", tz: "Asia/Tokyo", people: 1 },
    { name: "Sydney", tz: "Australia/Sydney", people: 1 },
    { name: "Auckland", tz: "Pacific/Auckland", people: 1 },
  ];
  const ranked = rankMeetingChoices(cities, "2026-07-15", "America/Toronto", 60);

  assert.equal(iso(ranked[0].startMs), "2026-07-15T04:00:00.000Z");
  assert.equal(ranked[0].totalWeightedBurden, 0);
  assert.equal(ranked[0].worstIndividualBurden, 0);
  // The previous 06:00–21:00 local heuristic picked 2026-07-16T00:00Z.
  // The full-day grid adds the zero-burden local-midnight start (04:00Z in
  // Toronto), which wins the documented earliest-UTC tie-break.
});

test("the Paris/Toronto/Vancouver ranking reflects full interval cost rather than endpoint hours", () => {
  const cities = [
    { name: "Paris", tz: "Europe/Paris", people: 2 },
    { name: "Toronto", tz: "America/Toronto", people: 2 },
    { name: "Vancouver", tz: "America/Vancouver", people: 1 },
  ];
  const ranked = rankMeetingChoices(cities, "2026-07-15", "America/Toronto", 60);

  assert.equal(iso(ranked[0].startMs), "2026-07-15T14:00:00.000Z");
  assert.equal(ranked[0].totalWeightedBurden, 60);
  assert.equal(ranked[0].worstIndividualBurden, 60);
  assert.equal(ranked[0].participantsAffected, 1);
  // The old start/end-hour heuristic tied 13:00Z and 14:00Z and listed
  // 13:00Z first. At 13:00Z, Vancouver is 06:00–07:00 and the full hour is
  // "poor", so the complete-interval score makes 14:00Z the unique winner.
});

test("participant weights change the recommendation", () => {
  const base = [
    { name: "Paris", tz: "Europe/Paris", people: 2 },
    { name: "Toronto", tz: "America/Toronto", people: 2 },
    { name: "Vancouver", tz: "America/Vancouver", people: 1 },
  ];
  const heavierVancouver = base.map(city =>
    city.name === "Vancouver" ? { ...city, people: 5 } : city,
  );

  assert.equal(
    iso(rankMeetingChoices(base, "2026-07-15", "America/Toronto", 60)[0].startMs),
    "2026-07-15T14:00:00.000Z",
  );
  assert.equal(
    iso(
      rankMeetingChoices(
        heavierVancouver,
        "2026-07-15",
        "America/Toronto",
        60,
      )[0].startMs,
    ),
    "2026-07-15T16:00:00.000Z",
  );
});

test("a date-line pair is scored on each city's own local calendar", () => {
  const cities = [
    { name: "Auckland", tz: "Pacific/Auckland", people: 1 },
    { name: "Pago Pago", tz: "Pacific/Pago_Pago", people: 1 },
  ];
  const ranked = rankMeetingChoices(
    cities,
    "2026-12-01",
    "Pacific/Auckland",
    60,
  );

  assert.equal(iso(ranked[0].startMs), "2026-11-30T20:00:00.000Z");
  assert.equal(ranked[0].totalWeightedBurden, 0);
  assert.deepEqual(
    cities.map(city => localPartsAt(ranked[0].startMs, city.tz).day),
    [1, 30],
  );
});
