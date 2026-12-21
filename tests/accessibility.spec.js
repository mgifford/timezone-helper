import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  APP_URL,
  ROOT_URL,
  addCity,
  openApp,
  setMeetingParameters,
  waitForCityData,
} from "./helpers/app-fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readVersion = (packageName) =>
  JSON.parse(
    readFileSync(
      path.join(ROOT, "node_modules", packageName, "package.json"),
      "utf8",
    ),
  ).version;
const axeCoreVersion = readVersion("axe-core");
const axePlaywrightVersion = readVersion("@axe-core/playwright");
const playwrightVersion = readVersion("@playwright/test");

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const POPULATED_URL = `${APP_URL}#/utc/paris_fr/ottawa_ca`;

function relativeLuminance([red, green, blue]) {
  const channels = [red, green, blue].map(value => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const foregroundLuminance = relativeLuminance(
    foreground.match(/[\d.]+/g).slice(0, 3).map(Number),
  );
  const backgroundLuminance = relativeLuminance(
    background.match(/[\d.]+/g).slice(0, 3).map(Number),
  );
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function serializeRule(rule) {
  return {
    id: rule.id,
    impact: rule.impact,
    description: rule.description,
    help: rule.help,
    helpUrl: rule.helpUrl,
    tags: rule.tags,
    nodes: rule.nodes.map((node) => ({
      target: node.target,
      html: node.html,
      failureSummary: node.failureSummary,
      impact: node.impact,
    })),
  };
}

async function scanAndAttach(page, label, testInfo) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const browser = page.context().browser();
  const artifact = {
    label,
    url: page.url(),
    project: testInfo.project.name,
    browserName: browser?.browserType().name(),
    browserVersion: browser?.version(),
    playwrightVersion,
    axeCoreVersion,
    axePlaywrightVersion,
    tags: WCAG_TAGS,
    violations: results.violations.map(serializeRule),
    incomplete: results.incomplete.map(serializeRule),
    passes: results.passes.map((rule) => ({
      id: rule.id,
      nodeCount: rule.nodes.length,
    })),
    inapplicable: results.inapplicable.map((rule) => rule.id),
  };

  await testInfo.attach(`${label}-axe.json`, {
    body: JSON.stringify(artifact, null, 2),
    contentType: "application/json",
  });

  const summary = results.violations.map((rule) => ({
    id: rule.id,
    impact: rule.impact,
    nodes: rule.nodes.map((node) => node.target),
  }));

  expect(
    results.violations,
    `${label} has axe violations: ${JSON.stringify(summary, null, 2)}`,
  ).toEqual([]);
}

async function expandOptionalMap(page) {
  await page.locator("#cardMap summary").click();
  await expect(
    page.locator("#participantsMapLand path.world-land"),
  ).toBeAttached();
}

test.describe("Accessibility: initial page", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test("has no automatically detectable WCAG 2.2 A/AA violations", async ({
    page,
  }, testInfo) => {
    await scanAndAttach(page, "initial", testInfo);
  });

  test("has a meaningful page title", async ({ page }) => {
    await expect(page).toHaveTitle("Global Meeting Time Helper");
  });

  test("has one non-empty level-one heading", async ({ page }) => {
    const h1 = page.locator("h1");
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText("Global Meeting Time Helper");
  });

  test("declares the page language", async ({ page }) => {
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test("Accessibility: populated light-theme results have no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await openApp(page, { url: POPULATED_URL });
  await setMeetingParameters(page, {
    date: "2026-07-15",
    time: "19:00",
    length: 90,
  });
  await expect(page.locator("#suggestionsContainer table")).not.toHaveCount(0);
  await expandOptionalMap(page);

  await scanAndAttach(page, "populated-light", testInfo);
});

test("Accessibility: populated dark-theme results have no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page, { url: POPULATED_URL });
  await setMeetingParameters(page, {
    date: "2026-07-15",
    time: "19:00",
    length: 90,
  });
  await expect(page.locator("#suggestionsContainer table")).not.toHaveCount(0);
  await expandOptionalMap(page);

  // The current theme uses a short color transition. Let it finish before scanning.
  await page.waitForTimeout(600);

  await scanAndAttach(page, "populated-dark", testInfo);
});

test("Accessibility: ambiguous and invalid city-entry states have no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await openApp(page);

  await page.locator("#cityInput").fill("Barcelona");
  await page.locator("#cityInput").press("Enter");
  await expect(page.locator("#addCityError")).toContainText("matches 2 cities");
  await expect(page.locator("#cityInput")).toHaveAttribute("aria-invalid", "true");
  await scanAndAttach(page, "ambiguous-city", testInfo);

  await page.locator("#cityInput").fill("Springfield");
  await page.locator("#cityInput").press("Enter");
  await expect(page.locator("#addCityError")).toContainText("No city matched");
  await expect(page.locator("#cityInput")).toHaveAttribute("aria-invalid", "true");
  await scanAndAttach(page, "invalid-city", testInfo);
});

test("Accessibility: a one-city empty comparison state has no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await openApp(page);
  await addCity(page, "Paris, FR");
  await expect(page.locator("#comparisonTable")).toHaveCount(0);
  await expect(page.locator("#resultsStatus")).toContainText(
    "Add at least two cities with a participant count above zero",
  );
  await scanAndAttach(page, "one-city", testInfo);
});

test("Accessibility: gap and fold meeting-time states have no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await openApp(page, { url: POPULATED_URL });

  await setMeetingParameters(page, {
    date: "2026-03-08",
    time: "02:30",
    length: 60,
  });
  await expect(page.locator("#meetingTimeError")).toBeVisible();
  await scanAndAttach(page, "gap-error", testInfo);

  await setMeetingParameters(page, {
    date: "2026-11-01",
    time: "01:30",
  });
  await expect(page.locator("#foldChoice")).toBeVisible();
  await scanAndAttach(page, "fold-choice", testInfo);
});

test("Accessibility: missing city data still exposes an alert and no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await page.route("**/data/timezones-complete.json", route => route.abort());
  await page.clock.install({ time: new Date("2026-12-01T18:00:00.000Z") });
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });

  await expect(page.locator("#loadError")).toBeVisible();
  await expect(page.locator("#loadError")).toContainText(
    "Failed to load data/timezones-complete.json",
  );
  await scanAndAttach(page, "city-data-error", testInfo);
});

test("Accessibility: clipboard failure status has no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await openApp(page, { url: POPULATED_URL });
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
  await scanAndAttach(page, "clipboard-failure", testInfo);
});

test("the color-theme selector offers System, Light and Dark, follows system changes, and remembers explicit choices", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);

  const themeSelect = page.getByRole("combobox", { name: "Color theme" });
  await expect(themeSelect).toHaveValue("system");
  await expect(themeSelect.locator("option")).toHaveText([
    "System",
    "Light",
    "Dark",
  ]);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-preference",
    "system",
  );
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("color-scheme"),
    ),
  ).toBe("dark");

  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(themeSelect).toHaveValue("system");

  await themeSelect.selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-preference",
    "dark",
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("global-meeting-helper-theme"),
    ),
  ).toBe("dark");

  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForCityData(page);
  await expect(page.getByRole("combobox", { name: "Color theme" })).toHaveValue(
    "dark",
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("combobox", { name: "Color theme" }).selectOption("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("global-meeting-helper-theme"),
    ),
  ).toBe("system");
});

test("prefers-reduced-motion removes nonessential transitions", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page);
  expect(
    await page.evaluate(() =>
      matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
  ).toBe(true);

  const durations = await page.evaluate(() =>
    ["body", ".card", "button"].map(selector =>
      getComputedStyle(document.querySelector(selector)).transitionDuration,
    ),
  );
  for (const duration of durations) {
    expect(
      duration
        .split(",")
        .every(value => Number.parseFloat(value) <= 0.001),
    ).toBe(true);
  }
});

test("prefers-contrast: more strengthens boundaries and has no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ contrast: "more" });
  await openApp(page);
  expect(
    await page.evaluate(() => matchMedia("(prefers-contrast: more)").matches),
  ).toBe(true);

  const contrastTokens = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      inputBorder: styles.getPropertyValue("--input-border").trim(),
      text: styles.getPropertyValue("--text-primary").trim(),
    };
  });
  expect(contrastTokens.inputBorder).toBe("#111827");
  expect(contrastTokens.text).toBe("#000000");
  await scanAndAttach(page, "contrast-more", testInfo);
});

test("interactive boundaries and body text meet contrast targets in light and dark themes", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);

  const getColors = () =>
    page.evaluate(() => {
      const input = getComputedStyle(document.querySelector("#cityInput"));
      const body = getComputedStyle(document.body);
      return {
        inputBorder: input.borderColor,
        inputBackground: input.backgroundColor,
        bodyText: body.color,
        bodyBackground: body.backgroundColor,
      };
    });

  let colors = await getColors();
  expect(
    contrastRatio(colors.inputBorder, colors.inputBackground),
  ).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(colors.bodyText, colors.bodyBackground)).toBeGreaterThanOrEqual(
    4.5,
  );

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // The normal theme transition is 300ms; wait for the final colors.
  await page.waitForTimeout(400);
  colors = await getColors();
  expect(
    contrastRatio(colors.inputBorder, colors.inputBackground),
  ).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(colors.bodyText, colors.bodyBackground)).toBeGreaterThanOrEqual(
    4.5,
  );
});

test("forced-colors mode keeps controls and text labels available with no axe WCAG 2.2 A/AA violations", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openApp(page, { url: POPULATED_URL });
  await setMeetingParameters(page, {
    date: "2026-07-15",
    time: "19:00",
    length: 90,
  });
  await expandOptionalMap(page);
  expect(
    await page.evaluate(() => matchMedia("(forced-colors: active)").matches),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => getComputedStyle(document.querySelector("#cityInput")).forcedColorAdjust,
    ),
  ).not.toBe("none");
  await expect(page.locator("#comparisonTable .badge").first()).toBeVisible();
  await scanAndAttach(page, "forced-colors-populated", testInfo);
});

test("keyboard-driven journey changes meeting settings, manages cities, compares, and copies both outputs", async ({
  page,
}) => {
  await openApp(page);
  await expect(page.locator("#actionStatus")).toHaveAttribute("role", "status");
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

  const zone = page.locator("#referenceZoneInput");
  await zone.focus();
  await page.keyboard.type("Europe/Paris");
  await expect(zone).toHaveValue("Europe/Paris");

  const date = page.locator("#dateInput");
  await date.focus();
  await date.fill("2026-07-16");
  await date.press("Tab");
  await expect(date).toHaveValue("2026-07-16");

  const length = page.locator("#lengthInput");
  await length.focus();
  await page.keyboard.type("90");
  await expect(length).toHaveValue("90");

  const cityInput = page.locator("#cityInput");
  const cityNames = ["Paris", "Ottawa", "Vancouver"];
  for (const [index, city] of ["Paris, FR", "Ottawa, CA", "Vancouver, CA"].entries()) {
    await cityInput.focus();
    await page.keyboard.type(city);
    await page.keyboard.press("Enter");
    await expect(page.locator("#citiesTable tbody tr")).toHaveCount(index + 1);
    await expect(
      page.locator("#citiesTable tbody tr").filter({ hasText: cityNames[index] }),
    ).toHaveCount(1);
  }
  await expect(page.locator("#actionStatus")).toHaveText(
    "Vancouver, Canada added with 1 participant.",
  );
  await expect(page.locator("#comparisonTable")).toBeVisible();

  const increase = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Ottawa" })
    .getByRole("button", { name: /Increase participants in Ottawa/ });
  await increase.focus();
  await page.keyboard.press("Space");
  await expect(increase).toBeFocused();
  await expect(page.locator("#actionStatus")).toHaveText(
    "Ottawa now has 2 participants.",
  );
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }),
  ).toContainText("−2+");

  const removeVancouver = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Vancouver" })
    .getByRole("button", { name: /Remove Vancouver/ });
  await removeVancouver.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);
  await expect(page.locator("#actionStatus")).toHaveText(
    "Vancouver, Canada removed.",
  );
  await expect.poll(() =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
  ).toMatch(/^Remove Ottawa/);
  await expect(page.locator("#comparisonTable")).toBeVisible();

  const copyMarkdown = page.locator("#copyMarkdownBtn");
  await copyMarkdown.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#copyMarkdownStatus")).toHaveText(
    "Markdown copied.",
  );
  expect(await page.evaluate(() => window.__copiedText)).toContain(
    "We are trying to schedule a call.",
  );

  const copyLink = page.locator("#copyMeetingLinkBtn");
  await copyLink.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#stateStatus")).toHaveText("Meeting link copied.");
  expect(await page.evaluate(() => window.__copiedText)).toContain("#/v2/?");
  const copiedUrl = new URL(await page.evaluate(() => window.__copiedText));
  const copiedParams = new URLSearchParams(
    copiedUrl.hash.slice(copiedUrl.hash.indexOf("?") + 1),
  );
  expect(copiedParams.get("zone")).toBe("Europe/Paris");
  expect(copiedParams.get("date")).toBe("2026-07-16");
  expect(copiedParams.get("minutes")).toBe("90");
});

test("Tab order reaches the primary controls in document order and loops without a trap", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Safari default tab navigation skips buttons unless the user enables it; the keyboard-action tests cover native controls in every engine.",
  );
  await openApp(page);

  const visited = [];
  for (let step = 0; step < 24; step++) {
    await page.keyboard.press("Tab");
    visited.push(
      await page.evaluate(() => {
        const active = document.activeElement;
        return {
          id: active?.id || "",
          tag: active?.tagName || "",
          text: (active?.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60),
          className: typeof active?.className === "string" ? active.className : "",
          focusVisible: active?.matches(":focus-visible") || false,
          outlineStyle: getComputedStyle(active).outlineStyle,
          outlineWidth: Number.parseFloat(getComputedStyle(active).outlineWidth) || 0,
        };
      }),
    );
  }

  const indexOfId = id => visited.findIndex(item => item.id === id);
  const themeIndex = indexOfId("themePreference");
  const zoneIndex = indexOfId("referenceZoneInput");
  const dateIndex = indexOfId("dateInput");
  const timeEnabledIndex = indexOfId("timeEnabled");
  const lengthIndex = indexOfId("lengthInput");
  const cityIndex = indexOfId("cityInput");
  const addCityIndex = visited.findIndex(
    item => item.tag === "BUTTON" && item.text === "Add city",
  );
  const tableRegionIndex = visited.findIndex(item =>
    item.className.split(/\s+/).includes("table-scroll"),
  );
  const copyLinkIndex = indexOfId("copyMeetingLinkBtn");

  expect(themeIndex).toBe(0);
  expect(zoneIndex).toBeGreaterThan(themeIndex);
  expect(dateIndex).toBeGreaterThan(zoneIndex);
  expect(timeEnabledIndex).toBeGreaterThan(dateIndex);
  expect(lengthIndex).toBeGreaterThan(timeEnabledIndex);
  expect(cityIndex).toBeGreaterThan(lengthIndex);
  expect(addCityIndex).toBeGreaterThan(cityIndex);
  expect(tableRegionIndex).toBeGreaterThan(addCityIndex);
  expect(copyLinkIndex).toBeGreaterThan(tableRegionIndex);
  expect(
    visited.filter(item => item.id === "themePreference").length,
  ).toBeGreaterThanOrEqual(2);

  const focusedControls = visited.filter(
    item => item.tag !== "BODY" && item.id !== "dateInput",
  );
  expect(
    focusedControls.every(
      item =>
        item.focusVisible &&
        item.outlineStyle !== "none" &&
        item.outlineWidth >= 2,
    ),
  ).toBe(true);
});

test("WCAG text-spacing overrides at 320px do not cause page-level horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page, { url: POPULATED_URL });
  await expandOptionalMap(page);
  await page.addStyleTag({
    content:
      "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-block-end: 2em !important; }",
  });

  const widths = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth + 2);
  await expect(page.locator("#comparisonTable")).toBeVisible();
});

test.describe("Mobile viewport", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openApp(page);
  });

  test("initial page fits the viewport without horizontal scrolling", async ({
    page,
  }) => {
    const dimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 2);
  });

  test("key initial controls meet the project touch-target target", async ({
    page,
  }) => {
    for (const selector of [
      '#addCityForm button[type="submit"]',
      "#themePreference",
      "#referenceZoneInput",
      "#dateInput",
      "#lengthInput",
      "#cityInput",
    ]) {
      const box = await page.locator(selector).boundingBox();
      expect(box, `${selector} should be visible`).not.toBeNull();
      expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(44);
      if (selector === "#themePreference") {
        expect(box.width, `${selector} width`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("has no axe WCAG 2.2 A/AA violations at mobile viewport", async ({
    page,
  }, testInfo) => {
    await scanAndAttach(page, "initial-mobile", testInfo);
  });
});

test("Accessibility: root mount still reaches the app", async ({ page }) => {
  test.skip(
    !ROOT_URL,
    "The managed local test server is the only mount guaranteed to expose the origin root.",
  );
  await openApp(page, { url: ROOT_URL });
  await waitForCityData(page);
  await expect(page.locator("#cityDatalist option").first()).toBeAttached();
});
