import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "../helpers/load-app.mjs";

test("slugifyCity produces stable URL-safe city keys", () => {
  const app = loadApp();

  assert.equal(app.evaluate('slugifyCity("Toronto", "CA")'), "toronto_ca");
  assert.equal(app.evaluate('slugifyCity("St. John\'s", "CA")'), "st_johns_ca");
  assert.equal(app.evaluate('slugifyCity("  ", "")'), "city");
});

test("an explicit zero participant count contributes no cost", () => {
  const app = loadApp();

  assert.equal(
    app.evaluate(
      'costForSlot({ tz: "UTC", people: 0 }, new Date("2026-07-15T12:00:00Z"), 60)',
    ),
    0,
  );
});

test("clock-change warnings ignore offset-neutral DST state changes", () => {
  const app = loadApp();
  const status = app.evaluateJson(
    'getDstStatus({ tz: "America/Vancouver" }, new Date("2026-10-15T00:00:00Z"))',
  );

  assert.equal(status.observes, true);
  assert.equal(status.upcoming, false);
  assert.deepEqual(status.transitionDates, ["2026-03-08T10:00:00.000Z"]);
});

test("transition dates are formatted in the city's local calendar", () => {
  const app = loadApp();

  assert.equal(
    app.evaluate(
      'formatLocalDate({ tz: "Australia/Lord_Howe" }, new Date("2026-10-03T15:30:00Z"))',
    ),
    "2026-10-04",
  );
});
