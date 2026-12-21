import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "../helpers/load-app.mjs";

test("slugifyCity produces stable URL-safe city keys", () => {
  const app = loadApp();

  assert.equal(app.evaluate('slugifyCity("Toronto", "CA")'), "toronto_ca");
  assert.equal(app.evaluate('slugifyCity("St. John\'s", "CA")'), "st_johns_ca");
  assert.equal(app.evaluate('slugifyCity("  ", "")'), "city");
});

test("parseHash keeps the legacy city-and-weight format", () => {
  const app = loadApp("#/utc/auckland_nz/tokyo_jp:7/paris_fr");

  assert.deepEqual(app.evaluateJson("parseHash()"), {
    reference: "utc",
    items: [
      { slug: "auckland_nz", people: null },
      { slug: "tokyo_jp", people: 7 },
      { slug: "paris_fr", people: null },
    ],
  });
});

test("parseHash ignores missing, non-numeric, and non-positive weights", () => {
  const app = loadApp("#/utc/tokyo_jp:abc/paris_fr:0/london_gb:-2");

  assert.deepEqual(app.evaluateJson("parseHash().items"), [
    { slug: "tokyo_jp", people: null },
    { slug: "paris_fr", people: null },
    { slug: "london_gb", people: null },
  ]);
});

test("local range formatting labels a UTC date rollover", () => {
  const app = loadApp();

  assert.equal(
    app.evaluate(
      'formatLocalRange24and12({ tz: "UTC" }, new Date("2026-07-15T23:30:00Z"), 60)',
    ),
    "23:30-00:30 (11:30pm-12:30am) (different day)",
  );
});
