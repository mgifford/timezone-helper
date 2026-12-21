import { expect, test } from "@playwright/test";
import { APP_URL, openApp } from "./helpers/app-fixtures.js";
import { serializeMeetingState } from "../src/meeting-state.js";
import { SCORING_POLICY_VERSION } from "../src/meeting-scoring.js";
import { getRuleMetadata } from "../src/timezone-rules.js";

const RULE_VERSION = getRuleMetadata().release;

function stateLink(overrides = {}) {
  return `${APP_URL}${serializeMeetingState({
    version: 2,
    referenceZone: "America/Toronto",
    date: "2026-07-15",
    durationMinutes: 60,
    proposedTime: null,
    foldOccurrence: null,
    scoringPolicy: SCORING_POLICY_VERSION,
    cities: [
      { slug: "paris_fr", people: 2 },
      { slug: "toronto_ca", people: 2 },
      { slug: "vancouver_ca", people: 1 },
    ],
    ruleVersion: RULE_VERSION,
    ...overrides,
  })}`;
}

test("the interface explains burden, affected counts, and disadvantaged cities", async ({
  page,
}) => {
  await openApp(page, { url: stateLink() });

  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Burden points per minute of local time: 0 within 09:00–17:00",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Option A (total weighted burden 60 points)",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Total weighted burden: 60 points across 5 participants.",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Worst individual burden: 60 points (Vancouver).",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "1 of 5 participants has some time outside 09:00–17:00.",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Cities affected: Vancouver (60 points per person).",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "60 min early/late (07:00–09:00 or 17:00–21:00)",
  );
  await expect(page.locator("#markdownOutput")).toHaveValue(
    /Total weighted burden: 60 points across 5 participants/,
  );
  await expect(page.locator("#markdownOutput")).toHaveValue(
    /Cities affected: Vancouver \(60 points per person\)/,
  );

  const optionText = await page.locator("#suggestionsContainer").innerText();
  expect(optionText).toContain("Start: 2026-07-15 14:00 UTC; length 60 minutes.");
  expect(optionText.indexOf("Option A")).toBeLessThan(optionText.indexOf("Option B"));
});

test("a meeting spanning 17:00 labels only the minutes outside working hours", async ({
  page,
}) => {
  await openApp(page, {
    url: stateLink({
      durationMinutes: 90,
      proposedTime: "16:00",
      cities: [
        { slug: "paris_fr", people: 1 },
        { slug: "ottawa_ca", people: 1 },
      ],
    }),
  });

  const organizer = page
    .locator("#comparisonTable thead th")
    .filter({ hasText: "organizer's chosen time" });
  await expect(organizer).toHaveCount(1);
  const organizerId = await organizer.getAttribute("id");
  const ottawaRow = page.locator("#comparisonTable tbody tr").filter({
    has: page.locator("#city-row-ottawa_ca"),
  });
  const organizerCell = ottawaRow.locator(
    `td[headers~="${organizerId}"]`,
  );
  await expect(organizerCell).toContainText("30 min outside 09:00–17:00");
  await expect(organizerCell).toContainText(
    "60 min within 09:00–17:00; 30 min early/late (07:00–09:00 or 17:00–21:00)",
  );
  await expect(organizerCell).toContainText("30 burden points per person");
});

test("a proposed time that is already an automatic option is marked rather than duplicated", async ({
  page,
}) => {
  await openApp(page, {
    url: stateLink({
      durationMinutes: 60,
      proposedTime: "09:00",
      cities: [
        { slug: "paris_fr", people: 1 },
        { slug: "ottawa_ca", people: 1 },
      ],
    }),
  });

  const optionHeaders = page.locator(
    '#comparisonTable thead th[id^="option-col-"]',
  );
  await expect(optionHeaders).toHaveCount(2);
  await expect(optionHeaders.first()).toContainText("Option A");
  await expect(optionHeaders.first()).toContainText("organizer's chosen time");
  await expect(optionHeaders.first()).toContainText("Recommended automatic option");
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Option A (total weighted burden 0 points)",
  );
  await expect(page.locator("#suggestionsContainer")).not.toContainText("Option C");
  await expect(page.locator("#markdownOutput")).toHaveValue(
    /1\. \*\*Option A \(organizer's chosen time\)\*\*: 2026-07-15 13:00 UTC/,
  );
  await expect(page.locator("#markdownOutput")).not.toHaveValue(/Option C/);
});

test("a proposed time off the 15-minute grid is retained as its own option", async ({
  page,
}) => {
  await openApp(page, {
    url: stateLink({
      durationMinutes: 60,
      proposedTime: "19:07",
      cities: [
        { slug: "paris_fr", people: 1 },
        { slug: "ottawa_ca", people: 1 },
      ],
    }),
  });

  const optionHeaders = page.locator(
    '#comparisonTable thead th[id^="option-col-"]',
  );
  await expect(optionHeaders).toHaveCount(3);
  await expect(optionHeaders.nth(2)).toContainText("Option C");
  await expect(optionHeaders.nth(2)).toContainText("organizer's chosen time");
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Start: 2026-07-15 23:07 UTC; length 60 minutes.",
  );
});
