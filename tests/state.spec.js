import { expect, test } from "@playwright/test";
import {
  APP_URL,
  addCity,
  openApp,
  setMeetingParameters,
  waitForCityData,
} from "./helpers/app-fixtures.js";
import { serializeMeetingState } from "../src/meeting-state.js";
import { SCORING_POLICY_VERSION } from "../src/meeting-scoring.js";
import { getRuleMetadata } from "../src/timezone-rules.js";

const RULE_VERSION = getRuleMetadata().release;
const STORAGE_KEY = "global-meeting-helper-v2";

const meetingState = (overrides = {}) => ({
  version: 2,
  referenceZone: "America/Toronto",
  date: "2026-07-15",
  durationMinutes: 90,
  proposedTime: "19:00",
  foldOccurrence: null,
  scoringPolicy: SCORING_POLICY_VERSION,
  cities: [
    { slug: "paris_fr", people: 1 },
    { slug: "ottawa_ca", people: 1 },
  ],
  ruleVersion: RULE_VERSION,
  ...overrides,
});

const linkFor = (overrides) => serializeMeetingState(meetingState(overrides));

async function snapshot(page) {
  return page.evaluate(() => ({
    zone: document.querySelector("#referenceZoneInput").value,
    date: document.querySelector("#dateInput").value,
    minutes: document.querySelector("#lengthInput").value,
    timeEnabled: document.querySelector("#timeEnabled").checked,
    time: document.querySelector("#timeInput").value,
    remember: document.querySelector("#rememberState").checked,
    cities: [...document.querySelectorAll("#citiesTable tbody tr")].map(row =>
      [...row.cells].map(cell => cell.innerText),
    ),
    markdown: document.querySelector("#markdownOutput").value,
  }));
}

async function installClipboardCapture(page) {
  await page.evaluate(() => {
    window.__copiedText = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async text => {
          window.__copiedText = text;
        },
      },
    });
  });
}

test("a copied v2 link restores the full setup in a different browser timezone", async ({
  page,
  browser,
}) => {
  await openApp(page);
  await addCity(page, "Paris, FR");
  await addCity(page, "Ottawa, CA");
  await page.locator("#referenceZoneInput").selectOption("Asia/Kathmandu");
  await setMeetingParameters(page, {
    date: "2026-12-15",
    time: "12:30",
    length: 90,
  });

  const hash = await page.evaluate(() => window.location.hash);
  expect(hash.startsWith("#/v2/?")).toBeTruthy();
  const params = new URLSearchParams(hash.slice(hash.indexOf("?") + 1));
  expect(params.get("zone")).toBe("Asia/Kathmandu");
  expect(params.get("date")).toBe("2026-12-15");
  expect(params.get("minutes")).toBe("90");
  expect(params.get("time")).toBe("12:30");
  expect(params.get("cities")).toBe("paris_fr:1,ottawa_ca:1");
  expect(params.get("rules")).toBe(RULE_VERSION);
  expect(params.get("scoring")).toBe(SCORING_POLICY_VERSION);

  await installClipboardCapture(page);
  await page.locator("#copyMeetingLinkBtn").click();
  await expect(page.locator("#stateStatus")).toHaveText("Meeting link copied.");
  const link = await page.evaluate(() => window.__copiedText);
  expect(link).toBe(await page.evaluate(() => window.location.href));

  const before = await snapshot(page);
  const context = await browser.newContext({
    timezoneId: "Pacific/Auckland",
    locale: "en-CA",
  });
  try {
    const other = await context.newPage();
    await openApp(other, { url: link, time: "2031-05-01T00:00:00.000Z" });

    expect(await snapshot(other)).toEqual(before);
    await expect(other.locator("#referenceZoneInput")).toHaveValue(
      "Asia/Kathmandu",
    );
    await expect(other.locator("#dateInput")).toHaveValue("2026-12-15");
    await expect(other.locator("#timeEnabled")).toBeChecked();
    await expect(other.locator("#timeInput")).toHaveValue("12:30");
    await expect(other.locator("#lengthInput")).toHaveValue("90");
    await expect(other.locator("#stateStatus")).toHaveText("");
  } finally {
    await context.close();
  }
});

test("legacy city links load with explicit defaults and identify missing settings", async ({
  page,
}) => {
  await openApp(page, {
    url: `${APP_URL}#/utc/paris_fr/ottawa_ca:7`,
  });

  await expect(page.locator("#stateStatus")).toContainText(
    "Legacy link loaded with defaults.",
  );
  await expect(page.locator("#stateStatus")).toContainText(
    "meeting date, meeting length, proposed time, time-zone rules version",
  );
  await expect(page.locator("#referenceZoneInput")).toHaveValue(
    "America/Toronto",
  );
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#lengthInput")).toHaveValue("60");
  await expect(page.locator("#timeEnabled")).not.toBeChecked();
  await expect(page.locator("#timeInput")).toHaveValue("");
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }),
  ).toContainText("−7+");
  expect(await page.evaluate(() => window.location.hash)).toBe(
    "#/utc/paris_fr/ottawa_ca:7",
  );

  await setMeetingParameters(page, { date: "2026-08-20" });

  await expect.poll(() => page.evaluate(() => window.location.hash)).toMatch(
    /^#\/v2\/\?/,
  );
  await expect(page.locator("#dateInput")).toHaveValue("2026-08-20");
  await expect(page.locator("#stateStatus")).toHaveText("");
});

test("a chosen fold occurrence survives reload and remains selected", async ({
  page,
}) => {
  await openApp(page);
  await addCity(page, "Paris, FR");
  await addCity(page, "Ottawa, CA");
  await setMeetingParameters(page, {
    date: "2026-11-01",
    time: "01:30",
    length: 60,
  });

  await expect(page.locator("#foldChoice")).toBeVisible();
  expect(await page.evaluate(() => window.location.hash)).not.toContain("&fold=");
  await page.locator("#foldOccurrence1").check();
  await expect(page.locator("#foldOccurrence1")).toBeChecked();
  expect(await page.evaluate(() => window.location.hash)).toContain("&fold=later");
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "organizer's chosen time",
  );

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForCityData(page);

  await expect(page.locator("#timeEnabled")).toBeChecked();
  await expect(page.locator("#timeInput")).toHaveValue("01:30");
  await expect(page.locator("#foldOccurrence1")).toBeChecked();
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "organizer's chosen time",
  );
});

test("zero participant counts survive reload and are excluded from results and map", async ({
  page,
}) => {
  await openApp(page);
  await addCity(page, "Paris, FR");
  await addCity(page, "Ottawa, CA");
  await expect(page.locator("#cardMap")).toBeVisible();

  const parisRow = page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" });
  await parisRow.getByRole("button", { name: /Decrease participants in Paris/ }).click();

  expect(await page.evaluate(() => window.location.hash)).toContain(
    "cities=paris_fr%3A0%2Cottawa_ca%3A1",
  );
  await expect(page.locator("#resultsStatus")).toContainText(
    "Add at least two cities with a participant count above zero",
  );
  await expect(page.locator("#markdownOutput")).toHaveValue("");
  await expect(page.locator("#cardMap")).toBeHidden();

  const ottawaRow = page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" });
  await ottawaRow.getByRole("button", { name: /Decrease participants in Ottawa/ }).click();

  expect(await page.evaluate(() => window.location.hash)).toContain(
    "cities=paris_fr%3A0%2Cottawa_ca%3A0",
  );
  await expect(page.locator("#resultsStatus")).toContainText(
    "All participant counts are zero.",
  );
  await expect(page.locator("#markdownOutput")).toHaveValue("");
  await expect(page.locator("#cardMap")).toBeHidden();

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForCityData(page);

  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" }).locator("td").nth(4),
  ).toHaveText("−0+");
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }).locator("td").nth(4),
  ).toHaveText("−0+");
  await expect(page.locator("#resultsStatus")).toContainText(
    "All participant counts are zero.",
  );
  await expect(page.locator("#cardMap")).toBeHidden();
});

test("remembering is opt-in, restores on a hashless reload, and can be cleared", async ({
  page,
}) => {
  await openApp(page);
  await expect(page.locator("#rememberState")).not.toBeChecked();
  expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

  await addCity(page, "Paris, FR");
  await addCity(page, "Ottawa, CA");
  await setMeetingParameters(page, {
    date: "2026-12-15",
    time: "12:30",
    length: 90,
  });
  expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

  await page.locator("#rememberState").check();
  await expect(page.locator("#stateStatus")).toHaveText(
    "This setup is now remembered in this browser.",
  );
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  expect(stored.date).toBe("2026-12-15");
  expect(stored.durationMinutes).toBe(90);
  expect(stored.cities).toEqual([
    { slug: "paris_fr", people: 1 },
    { slug: "ottawa_ca", people: 1 },
  ]);

  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await waitForCityData(page);
  await expect(page.locator("#rememberState")).toBeChecked();
  await expect(page.locator("#dateInput")).toHaveValue("2026-12-15");
  await expect(page.locator("#timeInput")).toHaveValue("12:30");
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);

  await page.locator("#clearSavedStateBtn").click();
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(page.locator("#stateStatus")).toContainText(
    "Saved settings cleared.",
  );
  expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await waitForCityData(page);
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#cardParticipants")).toBeVisible();
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
});

test("a shared link takes precedence over saved data and invalid links do not fall back", async ({
  page,
}) => {
  await openApp(page);
  await setMeetingParameters(page, { date: "2026-08-01" });
  await page.locator("#rememberState").check();
  await expect(page.locator("#rememberState")).toBeChecked();

  const shared = linkFor({
    referenceZone: "Europe/Paris",
    date: "2026-12-25",
    durationMinutes: 30,
    proposedTime: "09:30",
    cities: [
      { slug: "paris_fr", people: 2 },
      { slug: "ottawa_ca", people: 3 },
    ],
  });
  await page.goto(`${APP_URL}${shared}`, { waitUntil: "domcontentloaded" });
  await waitForCityData(page);

  await expect(page.locator("#referenceZoneInput")).toHaveValue("Europe/Paris");
  await expect(page.locator("#dateInput")).toHaveValue("2026-12-25");
  await expect(page.locator("#lengthInput")).toHaveValue("30");
  await expect(page.locator("#timeInput")).toHaveValue("09:30");
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" }).locator("td").nth(4),
  ).toHaveText("−2+");
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }).locator("td").nth(4),
  ).toHaveText("−3+");

  await page.goto(
    `${APP_URL}#/v2/?zone=Not%2FAZone&date=2026-12-25&minutes=30&cities=&rules=${RULE_VERSION}`,
    { waitUntil: "domcontentloaded" },
  );
  await waitForCityData(page);
  await expect(page.locator("#stateStatus")).toContainText(
    "This meeting link could not be loaded:",
  );
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#cardParticipants")).toBeVisible();
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
  await expect(page.locator("#rememberState")).not.toBeChecked();
});

test("a link from an older rules release is recalculated with a visible warning", async ({
  page,
}) => {
  const oldRulesLink = linkFor({ ruleVersion: "2025b" });
  await openApp(page, { url: `${APP_URL}${oldRulesLink}` });

  await expect(page.locator("#stateStatus")).toContainText(
    "This link was created with IANA 2025b time-zone rules.",
  );
  await expect(page.locator("#stateStatus")).toContainText(
    `recalculated with the bundled IANA ${RULE_VERSION} rules`,
  );
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#suggestionsContainer")).toContainText("Option A");
});

test("a previous v2 link without a scoring policy still loads with a warning", async ({
  page,
}) => {
  const oldLink = linkFor().replace(
    `&scoring=${encodeURIComponent(SCORING_POLICY_VERSION)}`,
    "",
  );
  expect(oldLink).not.toContain("scoring=");
  await openApp(page, { url: `${APP_URL}${oldLink}` });

  await expect(page.locator("#stateStatus")).toContainText(
    "This link predates recorded scoring policy versions.",
  );
  await expect(page.locator("#stateStatus")).toContainText(
    `Results use the current ${SCORING_POLICY_VERSION} policy.`,
  );
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#suggestionsContainer")).toContainText("Option A");
});

test("corrupt saved settings are ignored without breaking the page", async ({
  page,
}) => {
  await page.addInitScript(key => {
    localStorage.setItem(key, "{not valid json");
  }, STORAGE_KEY);
  await openApp(page);

  await expect(page.locator("#stateStatus")).toContainText(
    "Saved settings were ignored:",
  );
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(page.locator("#referenceZoneInput")).toHaveValue(
    "America/Toronto",
  );
  await expect(page.locator("#cardParticipants")).toBeVisible();
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
});

test("settings auto-saved by the earlier version are not restored without opt-in", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "global-meeting-helper-v1",
      JSON.stringify({
        cities: [{ slug: "paris_fr", people: 2 }],
        params: {
          date: "2026-08-01",
          timeEnabled: true,
          time: "19:00",
          length: "90",
          referenceZone: "Europe/Paris",
        },
      }),
    );
  });
  await openApp(page);

  await expect(page.locator("#stateStatus")).toContainText(
    "Settings saved by an earlier version were not restored because saving is now opt-in.",
  );
  await expect(page.locator("#rememberState")).not.toBeChecked();
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#cardParticipants")).toBeVisible();
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
});

test("denied localStorage still allows the default flow and reports save failure", async ({
  browser,
}) => {
  const context = await browser.newContext({
    timezoneId: "America/Toronto",
    locale: "en-CA",
  });
  await context.addInitScript(() => {
    for (const method of ["getItem", "setItem", "removeItem"]) {
      Storage.prototype[method] = function blockedStorage() {
        throw new DOMException("Storage is blocked", "SecurityError");
      };
    }
  });

  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.clock.install({ time: new Date("2026-07-15T20:00:00.000Z") });
    await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
    await waitForCityData(page);

    await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
    await expect(page.locator("#stateStatus")).toContainText(
      "did not allow reading saved settings",
    );
    await page.locator("#rememberState").click();
    await expect(page.locator("#rememberState")).not.toBeChecked();
    await expect(page.locator("#stateStatus")).toContainText(
      "did not allow saving the setup",
    );
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("copy actions report success and failure with visible status", async ({
  page,
}) => {
  await openApp(page);
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
  await installClipboardCapture(page);

  await page.locator("#copyMeetingLinkBtn").click();
  await expect(page.locator("#stateStatus")).toHaveText("Meeting link copied.");
  expect(await page.evaluate(() => window.__copiedText)).toContain("#/v2/?");

  await addCity(page, "Paris, FR");
  await addCity(page, "Ottawa, CA");
  await page.locator("#copyMarkdownBtn").click();
  await expect(page.locator("#copyMarkdownStatus")).toHaveText(
    "Markdown copied.",
  );
  expect(await page.evaluate(() => window.__copiedText)).toContain(
    "We are trying to schedule a call.",
  );

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("Clipboard denied");
        },
      },
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: () => false,
    });
  });

  await page.locator("#copyMeetingLinkBtn").click();
  await expect(page.locator("#stateStatus")).toContainText(
    "Could not copy the meeting link.",
  );
  await page.locator("#copyMarkdownBtn").click();
  await expect(page.locator("#copyMarkdownStatus")).toContainText(
    "Could not copy Markdown.",
  );
});

test("count edits keep focus and hash navigation supports back and forward", async ({
  page,
}) => {
  const first = linkFor({
    durationMinutes: 90,
    cities: [
      { slug: "paris_fr", people: 1 },
      { slug: "ottawa_ca", people: 1 },
      { slug: "vancouver_ca", people: 1 },
    ],
  });
  await openApp(page, { url: `${APP_URL}${first}` });
  await page.evaluate(() => {
    window.__hashChanges = 0;
    window.addEventListener("hashchange", () => {
      window.__hashChanges += 1;
    });
  });

  const increase = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Ottawa" })
    .getByRole("button", { name: /Increase participants in Ottawa/ });
  await increase.focus();
  await page.keyboard.press("Space");
  await expect(increase).toBeFocused();
  await expect(page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }))
    .toContainText("−2+");
  await expect(page.locator("#actionStatus")).toHaveText(
    "Ottawa now has 2 participants.",
  );
  expect(await page.evaluate(() => window.__hashChanges)).toBe(0);

  const remove = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Paris" })
    .getByRole("button", { name: /Remove Paris/ });
  await remove.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);
  await expect(page.locator("#actionStatus")).toHaveText("Paris, France removed.");
  await expect.poll(() =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
  ).toMatch(/^Remove Ottawa/);
  expect(await page.evaluate(() => window.__hashChanges)).toBe(0);

  const second = linkFor({
    referenceZone: "Europe/Paris",
    date: "2026-08-01",
    durationMinutes: 30,
    proposedTime: null,
    cities: [{ slug: "paris_fr", people: 2 }],
  });
  await page.evaluate(hash => {
    window.location.hash = hash;
  }, second);
  await expect(page.locator("#dateInput")).toHaveValue("2026-08-01");
  expect(await page.evaluate(() => window.__hashChanges)).toBe(1);

  await page.evaluate(() => window.history.back());
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);
  expect(await page.evaluate(() => window.__hashChanges)).toBe(2);
});
