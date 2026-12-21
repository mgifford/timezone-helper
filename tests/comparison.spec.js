import { expect, test } from "@playwright/test";
import { APP_URL, addCity, openApp } from "./helpers/app-fixtures.js";
import { serializeMeetingState } from "../src/meeting-state.js";
import { SCORING_POLICY_VERSION } from "../src/meeting-scoring.js";
import { getRuleMetadata } from "../src/timezone-rules.js";

const RULE_VERSION = getRuleMetadata().release;

function comparisonLink(overrides = {}) {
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

function optionHeaders(page) {
  return page.locator('#comparisonTable thead th[id^="option-col-"]');
}

function cityRow(page, slug) {
  return page.locator(`#city-row-${slug}`).locator("xpath=ancestor::tr");
}

async function comparisonOptionId(page, kindText) {
  const header = optionHeaders(page).filter({ hasText: kindText });
  await expect(header).toHaveCount(1);
  return header.getAttribute("id");
}

test("renders one semantic comparison table with UTC headers and local cells", async ({
  page,
}) => {
  await openApp(page, {
    url: comparisonLink({
      proposedTime: "19:07",
      durationMinutes: 60,
    }),
  });

  await expect(page.locator("#suggestionsContainer table")).toHaveCount(1);
  const table = page.locator("#comparisonTable");
  await expect(table).toBeVisible();
  await expect(table.locator("caption")).toContainText(
    "Compare meeting options for 2026-07-15 in America/Toronto.",
  );
  await expect(optionHeaders(page)).toHaveCount(3);

  const headers = optionHeaders(page);
  await expect(headers.nth(0)).toContainText("Option A");
  await expect(headers.nth(0)).toContainText("Recommended automatic option");
  await expect(headers.nth(0)).toContainText("2026-07-15 14:00–15:00 UTC");
  await expect(headers.nth(0)).toContainText("60 minutes");
  await expect(headers.nth(1)).toContainText("Option B");
  await expect(headers.nth(1)).toContainText("Automatic alternative");
  await expect(headers.nth(2)).toContainText("Option C");
  await expect(headers.nth(2)).toContainText("organizer's chosen time");
  await expect(headers.nth(2)).toContainText(
    /2026-07-15 23:07.*2026-07-16 00:07 UTC/,
  );
  await expect(headers.nth(2)).toContainText("60 minutes");

  const semantics = await table.evaluate(tableEl => {
    const ids = new Set(
      [...tableEl.querySelectorAll("th[id]")].map(header => header.id),
    );
    return {
      rowHeaders: [...tableEl.querySelectorAll("tbody th[scope='row']")].length,
      columnHeaders: [...tableEl.querySelectorAll("thead th[scope='col']")].length,
      invalidHeaders: [...tableEl.querySelectorAll("td")].filter(td =>
        td.headers
          .split(/\s+/)
          .filter(Boolean)
          .some(id => !ids.has(id)),
      ).length,
    };
  });
  expect(semantics.rowHeaders).toBe(3);
  expect(semantics.columnHeaders).toBe(4);
  expect(semantics.invalidHeaders).toBe(0);

  await expect(
    page.getByRole("region", { name: "Meeting option comparison table" }),
  ).toHaveAttribute("tabindex", "0");
  await expect(
    page.getByRole("columnheader", {
      name: /Option A.*Recommended automatic option.*2026-07-15 14:00–15:00 UTC.*60 minutes/,
    }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("rowheader", {
      name: /Paris, France.*Europe\/Paris.*UTC\+02:00.*2 participants/,
    }),
  ).toHaveCount(1);

  const parisRow = page.locator("#comparisonTable tbody tr").filter({
    has: page.locator("#city-row-paris_fr"),
  });
  await expect(parisRow.locator("th")).toContainText("Europe/Paris");
  await expect(parisRow.locator("th")).toContainText("UTC+02:00");
  await expect(parisRow.locator("th")).toContainText("2 participants");
  await expect(
    parisRow.locator('td[headers~="option-col-C"]'),
  ).toContainText("2026-07-16 01:07-02:07 (UTC+02:00)");
  await expect(
    parisRow.locator('td[headers~="option-col-C"]'),
  ).toContainText("60 min overnight (23:00–05:00)");

  const torontoRow = cityRow(page, "toronto_ca");
  await expect(
    torontoRow.locator('td[headers~="option-col-A"]'),
  ).toContainText("2026-07-15 10:00-11:00 (UTC−04:00)");
  await expect(
    torontoRow.locator('td[headers~="option-col-A"]'),
  ).toContainText("all 60 min within 09:00–17:00");

  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Option summaries",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Worst individual burden:",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "Total weighted burden:",
  );
  await expect(page.locator("#suggestionsContainer")).not.toContainText(
    "Option C (total weighted burden 0 points)",
  );

  expect(await page.locator("#suggestionsContainer").getAttribute("role")).toBeNull();
  expect(
    await page.locator("#suggestionsContainer").getAttribute("aria-live"),
  ).toBeNull();
  await expect(page.locator("#resultsStatus")).toHaveAttribute("role", "status");
  await expect(page.locator("#resultsStatus")).toHaveText(
    "3 meeting options compared for 2026-07-15 in America/Toronto.",
  );
  await expect(page.locator("#resultsStatus #comparisonTable")).toHaveCount(0);
});

test("keeps same-zone cities as separate counted rows and shows two automatic options", async ({
  page,
}) => {
  await openApp(page, {
    url: comparisonLink({
      cities: [
        { slug: "toronto_ca", people: 3 },
        { slug: "ottawa_ca", people: 1 },
      ],
    }),
  });

  await expect(optionHeaders(page)).toHaveCount(2);
  await expect(page.locator("#suggestionsContainer")).not.toContainText("Option C");
  await expect(cityRow(page, "toronto_ca").locator("th")).toContainText(
    "America/Toronto · UTC−04:00",
  );
  await expect(cityRow(page, "ottawa_ca").locator("th")).toContainText(
    "America/Toronto · UTC−04:00",
  );
  await expect(cityRow(page, "toronto_ca").locator("th")).toContainText(
    "3 participants",
  );
  await expect(cityRow(page, "ottawa_ca").locator("th")).toContainText(
    "1 participant",
  );
  await expect(page.locator("#comparisonTable tbody tr")).toHaveCount(2);
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "across 4 participants",
  );
});

test("shows both offsets for a transition during the organizer's proposed meeting", async ({
  page,
}) => {
  await openApp(page, {
    url: comparisonLink({
      date: "2026-11-01",
      proposedTime: "01:30",
      foldOccurrence: "earlier",
      cities: [
        { slug: "paris_fr", people: 1 },
        { slug: "ottawa_ca", people: 1 },
      ],
    }),
  });

  const organizerId = await comparisonOptionId(page, "organizer's chosen time");
  const header = page.locator(`#${organizerId}`);
  await expect(header).toContainText("2026-11-01 05:30–06:30 UTC");

  const ottawaCell = cityRow(page, "ottawa_ca").locator(
    `td[headers~="${organizerId}"]`,
  );
  await expect(ottawaCell).toContainText(
    "2026-11-01 01:30-01:30 (UTC−04:00 → UTC−05:00)",
  );
  await expect(ottawaCell).toContainText("60 min overnight (23:00–05:00)");
  await expect(ottawaCell.locator(".local-time")).toContainText("UTC−04:00");
  await expect(ottawaCell.locator(".local-time")).toContainText("UTC−05:00");
});

test("keeps zero-count cities visible but excludes them from totals and affected cities", async ({
  page,
}) => {
  await openApp(page, {
    url: comparisonLink({
      proposedTime: "19:07",
      cities: [
        { slug: "paris_fr", people: 2 },
        { slug: "toronto_ca", people: 2 },
        { slug: "vancouver_ca", people: 0 },
      ],
    }),
  });

  await expect(page.locator("#comparisonTable tbody tr")).toHaveCount(3);
  const vancouver = cityRow(page, "vancouver_ca");
  await expect(vancouver.locator("th")).toContainText(
    "0 participants — not scored",
  );
  await expect(vancouver).toContainText(
    "This row is not included in totals.",
  );
  await expect(page.locator("#suggestionsContainer")).toContainText(
    "across 4 participants",
  );
  await expect(page.locator("#suggestionsContainer")).not.toContainText(
    "5 participants",
  );
  await expect(page.locator(".option-summaries")).not.toContainText(
    "Vancouver (",
  );
});

test("comparison rows, option labels, local times and counts agree with the Markdown export", async ({
  page,
}) => {
  await openApp(page, {
    url: comparisonLink({ proposedTime: "19:07" }),
  });
  await expect(page.locator("#comparisonTable")).toBeVisible();

  const comparison = await page.evaluate(() => {
    const markdown = document.querySelector("#markdownOutput").value;
    const blocks = Object.fromEntries(
      markdown
        .split(/\n(?=\d+\. \*\*Option )/)
        .slice(1)
        .map(block => {
          const match = block.match(/^\d+\. \*\*Option ([A-Z])/);
          return [match[1], block];
        }),
    );
    const headers = [
      ...document.querySelectorAll('#comparisonTable thead th[id^="option-col-"]'),
    ].map(header => ({
      letter: header.id.replace("option-col-", ""),
      text: header.innerText,
    }));
    const rows = [...document.querySelectorAll("#comparisonTable tbody tr")].map(
      row => ({
        city: row.querySelector(".city-label").textContent.trim(),
        people: row.querySelector("th").innerText.match(/(\d+) participants?/)[1],
        cells: [...row.querySelectorAll("td")].map(cell => ({
          letter: cell.headers.match(/option-col-([A-Z])/)[1],
          localTime: cell.querySelector(".local-time").textContent.trim(),
          label: cell.querySelector(".badge").textContent.trim(),
          text: cell.innerText,
        })),
      }),
    );
    return { headers, rows, blocks, markdown };
  });

  expect(comparison.headers.map(header => header.letter)).toEqual(["A", "B", "C"]);
  expect(Object.keys(comparison.blocks)).toEqual(["A", "B", "C"]);
  for (const row of comparison.rows) {
    for (const cell of row.cells) {
      const block = comparison.blocks[cell.letter];
      expect(block).toContain(`Option ${cell.letter}`);
      expect(block).toContain(`${row.city}:`);
      expect(block).toContain(cell.localTime.split(" (UTC")[0]);
      expect(block).toContain(cell.localTime.slice(cell.localTime.indexOf("(UTC")));
      expect(block).toContain(cell.label);
      expect(block).toContain(`× ${row.people} =`);
    }
  }
  await expect(page.locator("#markdownOutput")).toHaveValue(
    /Total weighted burden: .* across 5 participants/,
  );
});

test("empty and one-city setups do not render a comparison table until two active cities exist", async ({
  page,
}) => {
  await openApp(page);
  await expect(page.locator("#comparisonTable")).toHaveCount(0);
  await expect(page.locator("#resultsStatus")).toContainText(
    "Add at least two cities with a participant count above zero",
  );

  await addCity(page, "Paris, FR");
  await expect(page.locator("#comparisonTable")).toHaveCount(0);
  await expect(page.locator("#resultsStatus")).toContainText(
    "Add at least two cities with a participant count above zero",
  );

  await addCity(page, "Ottawa, CA");
  await expect(page.locator("#comparisonTable")).toHaveCount(1);
  await expect(optionHeaders(page)).toHaveCount(2);
});

test("long city names stay complete in a keyboard-scrollable comparison region at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page, {
    url: comparisonLink({
      proposedTime: "19:07",
      cities: [
        { slug: "san_francisco_de_macoris_do", people: 1 },
        { slug: "puerto_baquerizo_moreno_ec", people: 1 },
      ],
    }),
  });

  await expect(page.locator("#comparisonTable .city-label")).toHaveText([
    "San Francisco de Macoris",
    "Puerto Baquerizo Moreno",
  ]);
  const region = page.getByRole("region", {
    name: "Meeting option comparison table",
  });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("tabindex", "0");

  const metrics = await region.evaluate(element => ({
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(metrics.pageWidth).toBeLessThanOrEqual(metrics.viewportWidth + 2);
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);

  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => region.evaluate(element => element.scrollLeft))
    .toBeGreaterThan(0);
});

test("classification labels remain text in forced-colors mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openApp(page, {
    url: comparisonLink({ proposedTime: "19:07" }),
  });

  expect(
    await page.evaluate(() => matchMedia("(forced-colors: active)").matches),
  ).toBe(true);
  await expect(page.locator("#comparisonTable caption")).toBeVisible();
  const labels = await page
    .locator("#comparisonTable .badge")
    .allInnerTexts();
  expect(labels).toContain("all 60 min within 09:00–17:00");
  expect(labels).toContain("60 min overnight (23:00–05:00)");
  expect(labels.every(label => label.trim().length > 0)).toBe(true);
  await expect(page.locator("#comparisonTable")).toBeVisible();
});

test("the comparison stays usable at 320px with 200% text size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page, {
    url: comparisonLink({ proposedTime: "19:07" }),
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForTimeout(100);

  const layout = await page.evaluate(() => {
    const clientWidth = document.documentElement.clientWidth;
    const overflow = [...document.querySelectorAll("body *")]
      .filter(element => {
        if (element.closest(".table-scroll")) return false;
        const box = element.getBoundingClientRect();
        return box.right > clientWidth + 1 || box.left < -1;
      })
      .slice(0, 20)
      .map(element => ({
        tag: element.tagName,
        id: element.id,
        className: String(element.className).slice(0, 80),
        right: Math.round(element.getBoundingClientRect().right),
        text: (element.textContent || "").trim().slice(0, 80),
      }));
    return {
      clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflow,
    };
  });
  expect(layout.scrollWidth, JSON.stringify(layout)).toBeLessThanOrEqual(
    layout.clientWidth + 2,
  );
  const region = page.getByRole("region", {
    name: "Meeting option comparison table",
  });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#comparisonTable .city-label").first()).toHaveText(
    "Paris",
  );
  await expect(page.locator("#comparisonTable caption")).toBeVisible();
  expect(
    await region.evaluate(element => element.scrollWidth > element.clientWidth),
  ).toBe(true);
});
