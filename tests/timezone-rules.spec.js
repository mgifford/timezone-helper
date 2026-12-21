import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { APP_URL, openApp, setMeetingParameters } from "./helpers/app-fixtures.js";
import { formatOffsetLabel } from "../src/meeting-time.js";
import { RULE_METADATA } from "../src/timezone-rules-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(
  readFileSync(path.join(ROOT, "tests/fixtures/timezone-rules.json"), "utf8"),
);

test("bundled browser rules match every independent fixture", async ({ page }) => {
  await openApp(page);

  const mismatches = await page.evaluate(async (fixtureCases) => {
    const rules = await import(
      new URL("src/timezone-rules.js", document.baseURI).href
    );
    const problems = [];
    const pad = (value) => String(value).padStart(2, "0");

    for (const fixtureCase of fixtureCases.instantCases) {
      const instantMs = Date.parse(fixtureCase.instant);
      for (const [zoneId, expected] of Object.entries(fixtureCase.zones)) {
        const actualOffset = rules.offsetAt(instantMs, zoneId);
        const parts = rules.localPartsAt(instantMs, zoneId);
        const local = `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
        if (
          actualOffset !== expected.offsetSeconds ||
          rules.isDstAt(instantMs, zoneId) !== expected.isDst ||
          local !== expected.local
        ) {
          problems.push({ instant: fixtureCase.instant, zoneId, expected, parts });
        }
      }
    }

    for (const fixtureCase of fixtureCases.transitionCases) {
      const instantMs = Date.parse(fixtureCase.at);
      const found = rules.transitionsBetween(
        fixtureCase.zone,
        instantMs,
        instantMs + 1,
      );
      if (
        rules.offsetAt(instantMs - 1, fixtureCase.zone) !==
          fixtureCase.before.offsetSeconds ||
        rules.offsetAt(instantMs, fixtureCase.zone) !==
          fixtureCase.after.offsetSeconds ||
        rules.isDstAt(instantMs - 1, fixtureCase.zone) !==
          fixtureCase.before.isDst ||
        rules.isDstAt(instantMs, fixtureCase.zone) !== fixtureCase.after.isDst ||
        found.length !== 1 ||
        found[0].offsetSeconds !== fixtureCase.after.offsetSeconds ||
        found[0].isDst !== fixtureCase.after.isDst
      ) {
        problems.push({ transition: fixtureCase, found });
      }
    }

    for (const check of fixtureCases.rollbackChecks) {
      if (
        rules.offsetAt(Date.parse(check.before), check.zone) !== check.beforeOffset ||
        rules.offsetAt(Date.parse(check.after), check.zone) !== check.afterOffset
      ) {
        problems.push({ rollbackCheck: check });
      }
    }

    return problems;
  }, fixture);

  expect(mismatches).toEqual([]);
});

test("pinned rules, not stale Intl formatting, drive the displayed 2026 results", async ({
  page,
}) => {
  const instantCase = fixture.instantCases.find(
    fixtureCase => fixtureCase.instant === "2026-12-01T18:00:00.000Z",
  );
  if (!instantCase) throw new Error("Missing 2026-12-01 independent fixture case.");
  const expected = instantCase.zones;
  const yesNo = value => (value ? "Yes" : "No");

  await page.addInitScript(() => {
    Intl.DateTimeFormat.prototype.formatToParts = function staleFormatToParts() {
      throw new Error("stale Intl formatting must not be consulted");
    };
  });

  await openApp(page, {
    url: `${APP_URL}#/utc/vancouver_ca/edmonton_ca/havana_cu`,
    time: "2026-12-01T18:00:00.000Z",
  });

  const rows = page.locator("#citiesTable tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "Vancouver" }).locator("td").first())
    .toContainText(formatOffsetLabel(expected["America/Vancouver"].offsetSeconds));
  await expect(rows.filter({ hasText: "Vancouver" }).locator("td").nth(3))
    .toHaveText(yesNo(expected["America/Vancouver"].isDst));
  await expect(rows.filter({ hasText: "Edmonton" }).locator("td").first())
    .toContainText(formatOffsetLabel(expected["America/Edmonton"].offsetSeconds));
  await expect(rows.filter({ hasText: "Edmonton" }).locator("td").nth(3))
    .toHaveText(yesNo(expected["America/Edmonton"].isDst));
  await expect(rows.filter({ hasText: "Havana" }).locator("td").first())
    .toContainText(formatOffsetLabel(expected["America/Havana"].offsetSeconds));
  await expect(rows.filter({ hasText: "Havana" }).locator("td").nth(3))
    .toHaveText(yesNo(expected["America/Havana"].isDst));
  await expect(page.locator("#timeZoneRulesInfo")).toHaveText(
    `Time zone rules: IANA ${RULE_METADATA.release}; supported 1970–2100 (UTC).`,
  );

  await setMeetingParameters(page, {
    date: "2026-12-01",
    time: "19:00",
    length: 60,
  });
  await expect(page.locator("#suggestionsContainer")).toContainText("Option A");
  await expect(page.locator("#markdownOutput")).toHaveValue(/Clock changes:/);
});

test("missing rule data produces an accessible error", async ({ page }) => {
  await page.route("**/src/timezone-rules-data.js", (route) => route.abort());
  await page.clock.install({ time: new Date("2026-12-01T18:00:00.000Z") });
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });

  const error = page.locator("#loadError");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("Time-zone rules could not be loaded");
});

test("an unknown detected user zone is not silently shown as UTC", async ({ page }) => {
  await page.addInitScript(() => {
    const originalResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function resolvedOptions() {
      return { ...originalResolvedOptions.call(this), timeZone: "Test/Not_A_Zone" };
    };
  });
  await openApp(page);

  await expect(page.locator("#loadError")).toContainText(
    `timezone "Test/Not_A_Zone", which is not in the bundled IANA ${RULE_METADATA.release} rules`,
  );
  await expect(page.locator("#referenceZoneInput")).toHaveValue("UTC");
  await expect(page.locator("#loadError")).toContainText(
    "The reference timezone was set to UTC; choose another supported zone.",
  );
});

test("out-of-range dates produce an accessible error instead of a silent result", async ({
  page,
}) => {
  await openApp(page, {
    url: `${APP_URL}#/utc/paris_fr/ottawa_ca`,
  });

  await page.evaluate(() => {
    const dateInput = document.querySelector("#dateInput");
    dateInput.value = "2101-01-01";
    dateInput.dispatchEvent(new Event("change", { bubbles: true }));
  });

  await expect(page.locator("#meetingTimeError")).toBeVisible();
  await expect(page.locator("#meetingTimeError")).toContainText(
    "outside the supported time-zone rule range",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "outside the supported time-zone rule range",
  );
  await expect(page.locator("#markdownOutput")).toHaveValue("");
});

test.describe("browser timezone aliases", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  test("uses the browser alias as the visible reference timezone", async ({
    page,
  }) => {
    await openApp(page);

    const detected = await page.evaluate(
      () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    await expect(page.locator("#referenceZoneInput")).toHaveValue(detected);
    await expect(page.locator("#dateInput")).toHaveValue("2026-07-16");
    await expect(page.locator("#citiesTable tbody tr")).toContainText(
      "No time zones added yet.",
    );
    await expect(page.locator("#cityInput")).toHaveValue("");
  });
});
