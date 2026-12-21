import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  APP_URL,
  ROOT_URL,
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

  // The current theme uses a short color transition. Let it finish before scanning.
  await page.waitForTimeout(600);

  await scanAndAttach(page, "populated-dark", testInfo);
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
      "#themeToggle",
      "#cityInput",
    ]) {
      const box = await page.locator(selector).boundingBox();
      expect(box, `${selector} should be visible`).not.toBeNull();
      expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(44);
      if (selector === "#themeToggle") {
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
