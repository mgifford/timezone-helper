import { expect, test } from "@playwright/test";
import {
  APP_URL,
  ROOT_URL,
  openApp,
  setMeetingParameters,
  waitForCityData,
} from "./helpers/app-fixtures.js";

test("loads city data and a deterministic initial state under the Pages subpath", async ({
  page,
}) => {
  await openApp(page);

  await expect(page).toHaveTitle("Global Meeting Time Helper");
  expect(await page.locator("#cityDatalist option").count()).toBeGreaterThan(1000);
  await expect(page.locator("#referenceZoneInput")).toHaveValue("America/Toronto");
  await expect(page.locator("#dateInput")).toHaveValue("2026-07-15");
  await expect(page.locator("#timeEnabled")).not.toBeChecked();
  await expect(page.locator("#timeInput")).toHaveValue("");
  await expect(page.locator("#timeInputRow")).toBeHidden();
  await expect(page.locator("#cardTimezones")).toBeHidden();
  await expect(page.locator("#cityInput")).toHaveValue("");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  await expect(page.locator("#timeZoneRulesInfo")).toContainText("IANA 2026f");
});

test("loads the same initialized app from the origin root", async ({ page }) => {
  test.skip(
    !ROOT_URL,
    "The managed local test server is the only mount guaranteed to expose the origin root.",
  );
  await openApp(page, { url: ROOT_URL });

  await expect(page).toHaveTitle("Global Meeting Time Helper");
  expect(await page.locator("#cityDatalist option").count()).toBeGreaterThan(1000);
  await expect(page.locator("#referenceZoneInput")).toHaveValue("America/Toronto");
  await expect(page.locator("#cityInput")).toHaveValue("");
});

test("adds an exact city, produces populated options, and exports Markdown", async ({
  page,
}) => {
  await openApp(page);

  await page.locator("#cityInput").fill("Paris, FR");
  // Baseline characterization: current main commits an exact match on blur.
  // Issues #4 and #17 will replace this with an explicit Add action and update
  // this smoke path.
  await page.locator("#cityInput").press("Tab");

  const parisRow = page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" });
  await expect(parisRow).toHaveCount(1);
  await expect(page.locator("#cardSuggestions")).toBeHidden();

  await page.locator("#cityInput").fill("Ottawa, CA");
  await page.locator("#cityInput").press("Tab");
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);

  await expect(page.locator("#cardSuggestions")).toBeVisible();
  await expect(page.locator("#suggestionsContainer")).toContainText("Option A");
  await expect(page.locator("#suggestionsContainer table").first()).toBeVisible();
  await expect(page.locator("#markdownOutput")).toHaveValue(/Option A/);

  await setMeetingParameters(page, {
    date: "2026-07-15",
    time: "19:00",
    length: 90,
  });

  await expect(page.locator("#suggestionsContainer")).toContainText("2026-07-15");
  await expect(page.locator("#markdownOutput")).toHaveValue(/2026-07-15/);
  await expect(page.locator("#markdownOutput")).toHaveValue(/Paris:/);
  await expect(page.locator("#markdownOutput")).toHaveValue(/Ottawa:/);
});

test("local assets and city data resolve successfully under the subpath", async ({
  page,
}) => {
  await openApp(page);

  const assetUrls = await page.evaluate(() => {
    const urls = [
      ...document.querySelectorAll("link[href]"),
      ...document.querySelectorAll("script[src]"),
      ...document.querySelectorAll("img[src]"),
    ]
      .map((element) => element.href || element.src)
      .filter((url) => new URL(url).origin === window.location.origin);

    return [...new Set(urls)];
  });

  expect(assetUrls.length).toBeGreaterThan(0);

  for (const url of assetUrls) {
    const response = await page.context().request.get(url);
    expect(response.status(), `asset failed: ${url}`).toBeLessThan(400);
  }

  const dataResponse = await page
    .context()
    .request.get(new URL("data/timezones-complete.json", APP_URL).href);
  expect(dataResponse.ok(), "city data request failed").toBeTruthy();
  await waitForCityData(page);
});
