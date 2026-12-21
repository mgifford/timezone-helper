import assert from "node:assert/strict";
import test from "node:test";
import {
  MeetingTimeError,
  describeMeetingInZone,
  formatLocalRange,
  getReferenceDateSample,
  getTodayDateValue,
  isMeetingTimeError,
  parseDateValue,
  resolveWallTime,
} from "../../src/meeting-time.js";
import { TimezoneRuleError } from "../../src/timezone-rules.js";

const iso = (instantMs) => new Date(instantMs).toISOString();

test("Toronto spring-forward gap is rejected instead of coerced", () => {
  assert.deepEqual(
    resolveWallTime("2026-03-08", "02:30", "America/Toronto"),
    { status: "nonexistent" },
  );
});

test("a valid Toronto time after spring-forward resolves and round-trips", () => {
  const result = resolveWallTime("2026-03-08", "03:30", "America/Toronto");

  assert.equal(result.status, "valid");
  assert.equal(iso(result.instantMs), "2026-03-08T07:30:00.000Z");
  assert.equal(result.offsetSeconds, -14400);
});

test("Toronto fall-back fold exposes both occurrences and requires a choice", () => {
  const result = resolveWallTime("2026-11-01", "01:30", "America/Toronto");

  assert.equal(result.status, "ambiguous");
  assert.deepEqual(
    result.choices.map((choice) => iso(choice.instantMs)),
    ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"],
  );
  assert.deepEqual(
    result.choices.map((choice) => choice.offsetSeconds),
    [-14400, -18000],
  );

  const afterFold = resolveWallTime("2026-11-01", "02:30", "America/Toronto");
  assert.equal(afterFold.status, "valid");
  assert.equal(iso(afterFold.instantMs), "2026-11-01T07:30:00.000Z");
});

test("European, southern-hemisphere, and 30-minute transitions are handled", () => {
  assert.equal(
    resolveWallTime("2026-03-29", "02:30", "Europe/Paris").status,
    "nonexistent",
  );
  assert.equal(
    resolveWallTime("2026-10-25", "02:30", "Europe/Paris").status,
    "ambiguous",
  );
  assert.equal(
    resolveWallTime("2026-04-05", "02:30", "Australia/Sydney").status,
    "ambiguous",
  );
  assert.equal(
    resolveWallTime("2026-10-04", "02:30", "Australia/Sydney").status,
    "nonexistent",
  );

  const lordHoweFold = resolveWallTime(
    "2026-04-05",
    "01:45",
    "Australia/Lord_Howe",
  );
  assert.equal(lordHoweFold.status, "ambiguous");
  assert.deepEqual(
    lordHoweFold.choices.map((choice) => choice.offsetSeconds),
    [39600, 37800],
  );
  assert.equal(
    resolveWallTime("2026-10-04", "02:15", "Australia/Lord_Howe").status,
    "nonexistent",
  );
});

test("Kathmandu and a reference zone other than the default resolve correctly", () => {
  const kathmandu = resolveWallTime(
    "2026-07-15",
    "12:30",
    "Asia/Kathmandu",
  );
  assert.equal(iso(kathmandu.instantMs), "2026-07-15T06:45:00.000Z");
  assert.equal(kathmandu.offsetSeconds, 20700);

  const paris = resolveWallTime("2026-07-15", "19:00", "Europe/Paris");
  assert.equal(iso(paris.instantMs), "2026-07-15T17:00:00.000Z");
});

test("reference dates resolve to a local midday in several zones", () => {
  const cases = [
    ["America/Toronto", "2026-07-15", "2026-07-15T16:00:00.000Z"],
    ["Asia/Kathmandu", "2026-07-15", "2026-07-15T06:15:00.000Z"],
    ["Australia/Sydney", "2026-07-15", "2026-07-15T02:00:00.000Z"],
  ];

  for (const [zoneId, date, expected] of cases) {
    assert.equal(iso(getReferenceDateSample(date, zoneId)), expected, zoneId);
  }

  // Midnight DST rollbacks can make a local date non-monotonic over UTC.
  // Sampling must still find a valid instant on that date.
  assert.ok(
    Number.isFinite(
      getReferenceDateSample("1987-10-25", "America/Goose_Bay"),
    ),
  );
});

test("a skipped calendar date is distinguishable from a wall-time gap", () => {
  assert.equal(
    resolveWallTime("2011-12-30", "12:00", "Pacific/Apia").status,
    "nonexistent",
  );
  assert.throws(
    () => getReferenceDateSample("2011-12-30", "Pacific/Apia"),
    (error) =>
      error instanceof MeetingTimeError && error.code === "NONEXISTENT_DATE",
  );
});

test("the normalized meeting model covers date changes and offset changes", () => {
  const torontoToParis = describeMeetingInZone(
    Date.parse("2026-07-15T23:00:00.000Z"),
    90,
    "America/Toronto",
  );
  const paris = describeMeetingInZone(
    Date.parse("2026-07-15T23:00:00.000Z"),
    90,
    "Europe/Paris",
  );

  assert.equal(torontoToParis.start.time24, "19:00");
  assert.equal(torontoToParis.start.date, "2026-07-15");
  assert.equal(torontoToParis.start.offsetLabel, "UTC−04:00");
  assert.equal(paris.start.date, "2026-07-16");
  assert.equal(paris.start.time24, "01:00");
  assert.equal(paris.end.time24, "02:30");
  assert.equal(paris.start.offsetLabel, "UTC+02:00");

  const fold = describeMeetingInZone(
    Date.parse("2026-11-01T05:30:00.000Z"),
    60,
    "America/Toronto",
  );
  assert.equal(fold.start.time24, fold.end.time24);
  assert.equal(fold.sameLocalDate, true);
  assert.equal(fold.offsetChanged, true);
  assert.equal(fold.start.offsetLabel, "UTC−04:00");
  assert.equal(fold.end.offsetLabel, "UTC−05:00");
});

test("Auckland and Pago Pago are shown on their respective local dates", () => {
  const auckland = describeMeetingInZone(
    Date.parse("2026-12-01T12:00:00.000Z"),
    60,
    "Pacific/Auckland",
  );
  const pagoPago = describeMeetingInZone(
    Date.parse("2026-12-01T12:00:00.000Z"),
    60,
    "Pacific/Pago_Pago",
  );

  assert.equal(auckland.start.date, "2026-12-02");
  assert.equal(pagoPago.start.date, "2026-12-01");
});

test("formatted ranges include local dates and both offsets when they differ", () => {
  const fold = describeMeetingInZone(
    Date.parse("2026-11-01T05:30:00.000Z"),
    60,
    "America/Toronto",
  );
  assert.equal(
    formatLocalRange(fold),
    "2026-11-01 01:30-01:30 (UTC−04:00 → UTC−05:00)",
  );

  const rollover = describeMeetingInZone(
    Date.parse("2026-07-15T23:30:00.000Z"),
    60,
    "UTC",
  );
  assert.equal(
    formatLocalRange(rollover, { include12Hour: true }),
    "2026-07-15 23:30 (11:30pm) (UTC+00:00) – 2026-07-16 00:30 (12:30am) (UTC+00:00)",
  );

  const midnight = describeMeetingInZone(
    Date.parse("2026-07-15T04:00:00.000Z"),
    60,
    "America/Toronto",
  );
  assert.equal(midnight.start.time24, "00:00");
  assert.equal(
    formatLocalRange(midnight),
    "2026-07-15 00:00-01:00 (UTC−04:00)",
  );
});

test("leap dates validate and invalid dates/times fail clearly", () => {
  assert.deepEqual(parseDateValue("2028-02-29"), {
    year: 2028,
    month: 2,
    day: 29,
  });
  assert.equal(resolveWallTime("2028-02-29", "12:00", "UTC").status, "valid");
  assert.equal(parseDateValue("2026-02-29"), null);
  assert.throws(
    () => resolveWallTime("2026-02-30", "12:00", "UTC"),
    (error) => error instanceof MeetingTimeError && error.code === "INVALID_DATE",
  );
  assert.throws(
    () => resolveWallTime("2026-07-15", "24:00", "UTC"),
    (error) => error instanceof MeetingTimeError && error.code === "INVALID_TIME",
  );
});

test("out-of-range wall times and meeting ends fail loudly", () => {
  assert.equal(
    resolveWallTime("1969-12-31", "12:00", "UTC").status,
    "out-of-range",
  );
  assert.equal(
    resolveWallTime("2101-01-01", "12:00", "UTC").status,
    "out-of-range",
  );

  assert.throws(
    () =>
      describeMeetingInZone(
        Date.parse("2100-12-31T23:30:00.000Z"),
        60,
        "UTC",
      ),
    (error) =>
      error instanceof TimezoneRuleError && isMeetingTimeError(error),
  );
});

test("today in a zone is formatted as a date the native date input accepts", () => {
  assert.equal(
    getTodayDateValue("America/Toronto", Date.parse("2026-12-21T01:00:00Z")),
    "2026-12-20",
  );
});
