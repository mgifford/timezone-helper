import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { APP_URL, openApp } from "./helpers/app-fixtures.js";
import { serializeMeetingState } from "../src/meeting-state.js";
import { SCORING_POLICY_VERSION } from "../src/meeting-scoring.js";
import { getRuleMetadata } from "../src/timezone-rules.js";
import { markerRadius, projectLatLonToSvg } from "../src/world-map.js";

const RULE_VERSION = getRuleMetadata().release;
const ORIGIN = new URL(APP_URL).origin;

function mapLink(overrides = {}) {
  return `${APP_URL}${serializeMeetingState({
    version: 2,
    referenceZone: "America/Toronto",
    date: "2026-07-15",
    durationMinutes: 60,
    proposedTime: null,
    foldOccurrence: null,
    scoringPolicy: SCORING_POLICY_VERSION,
    cities: [
      { slug: "paris_fr", people: 1 },
      { slug: "toronto_ca", people: 1 }
    ],
    ruleVersion: RULE_VERSION,
    ...overrides
  })}`;
}

async function openMap(page) {
  const details = page.locator("#cardMap");
  await expect(details).toBeVisible();
  const summary = details.locator("summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => details.evaluate(element => element.open)).toBe(true);
  await expect(page.locator("#participantsMapLand path.world-land")).toBeAttached();
  await expect(page.locator("#participantsMap")).toBeVisible();
}

test("the optional map loads its land path and markers only when opened", async ({
  page
}) => {
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await openApp(page, { url: mapLink() });

  const details = page.locator("#cardMap");
  await expect(details).toBeVisible();
  expect(await details.evaluate(element => element.open)).toBe(false);
  await expect(page.locator("#participantsMap")).toBeHidden();
  expect(requests.filter(url => url.includes("world-land-path.js"))).toHaveLength(0);

  const summary = details.locator("summary");
  await expect(summary).toHaveText("Show participant map");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => details.evaluate(element => element.open)).toBe(true);
  await expect(summary).toBeFocused();
  await expect(page.locator("#participantsMapLand path.world-land")).toBeAttached();
  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(2);

  expect(
    requests.filter(url => url.includes("world-land-path.js")).length,
  ).toBe(1);
  expect(
    requests
      .filter(url => /^https?:/.test(url))
      .every(url => new URL(url).origin === ORIGIN),
  ).toBe(true);

  await expect(page.getByRole("img", { name: "Map of selected participant cities" }))
    .toHaveCount(1);
  await expect(page.locator("#participantsMap")).toHaveAttribute(
    "viewBox",
    "0 0 1200 600",
  );
  await expect(page.locator("#participantsMap")).toHaveAttribute(
    "aria-describedby",
    "participantsMapDescription",
  );
  await expect(page.locator("#participantsMapDescription")).toContainText(
    "No political or time-zone boundaries are shown.",
  );
  await expect(page.locator("#participantsMapCities")).toContainText(
    "Paris, France — 1 participant (Europe/Paris).",
  );
  await expect(page.locator("#participantsMapCities")).toContainText(
    "Toronto, Canada — 1 participant (America/Toronto).",
  );

  const markers = await page
    .locator("#participantsMapMarkers circle")
    .evaluateAll(circles =>
      circles.map(circle => ({
        slug: circle.getAttribute("data-city-slug"),
        participants: circle.getAttribute("data-participants"),
        cx: circle.getAttribute("cx"),
        cy: circle.getAttribute("cy"),
        r: circle.getAttribute("r"),
        title: circle.querySelector("title")?.textContent,
      })),
    );
  const expected = {
    paris_fr: { lat: 48.8567, lon: 2.3522, name: "Paris" },
    toronto_ca: { lat: 43.7417, lon: -79.3733, name: "Toronto" },
  };
  for (const marker of markers) {
    const city = expected[marker.slug];
    expect(city).toBeDefined();
    const point = projectLatLonToSvg(city.lat, city.lon);
    expect(marker.cx).toBe(point.x.toFixed(1));
    expect(marker.cy).toBe(point.y.toFixed(1));
    expect(marker.r).toBe(markerRadius(1).toFixed(1));
    expect(marker.participants).toBe("1");
    expect(marker.title).toContain(`${city.name},`);
    expect(marker.title).toContain("1 participant");
  }
});

test("changing participant counts updates marker size and removes zero-count cities", async ({
  page
}) => {
  await openApp(page, {
    url: mapLink({
      cities: [
        { slug: "paris_fr", people: 1 },
        { slug: "toronto_ca", people: 2 },
        { slug: "vancouver_ca", people: 1 }
      ]
    })
  });
  await openMap(page);

  const toronto = () =>
    page.locator('#participantsMapMarkers circle[data-city-slug="toronto_ca"]');
  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(3);
  await expect(toronto()).toHaveAttribute("data-participants", "2");
  await expect(toronto()).toHaveAttribute("r", markerRadius(2).toFixed(1));

  const increase = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Toronto" })
    .getByRole("button", { name: /Increase participants in Toronto/ });
  await increase.click();
  await expect(toronto()).toHaveAttribute("data-participants", "3");
  await expect(toronto()).toHaveAttribute("r", markerRadius(3).toFixed(1));

  const decrease = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Toronto" })
    .getByRole("button", { name: /Decrease participants in Toronto/ });
  await decrease.click();
  await decrease.click();
  await decrease.click();
  await expect(toronto()).toHaveCount(0);
  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(2);
  await expect(page.locator("#participantsMapCities")).not.toContainText("Toronto");

  const paris = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Paris" })
    .getByRole("button", { name: /Decrease participants in Paris/ });
  await paris.click();
  await expect(page.locator("#cardMap")).toBeHidden();
  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(0);

  await page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Paris" })
    .getByRole("button", { name: /Increase participants in Paris/ })
    .click();
  await expect(page.locator("#cardMap")).toBeVisible();
  expect(
    await page.locator("#cardMap").evaluate(element => element.open),
  ).toBe(false);
});

test("invalid or missing city coordinates are rejected instead of plotted at zero, zero", async ({
  page
}) => {
  const sourceCities = JSON.parse(
    readFileSync(
      new URL("../data/timezones-complete.json", import.meta.url),
      "utf8",
    ),
  );
  const citiesWithInvalidCoordinate = sourceCities.map(city =>
    city.city === "Paris" && city.countryCode === "FR"
      ? { ...city, lat: null, lon: null }
      : city,
  );
  await page.route("**/data/timezones-complete.json", route =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(citiesWithInvalidCoordinate),
    }),
  );

  await openApp(page, { url: mapLink() });
  await expect(page.locator("#comparisonTable")).toBeVisible();
  await openMap(page);

  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(1);
  await expect(page.locator("#participantsMapMarkers circle")).toHaveAttribute(
    "data-city-slug",
    "toronto_ca",
  );
  await expect(page.locator("#mapStatus")).toContainText(
    "1 of 2 selected cities are shown on the map.",
  );
  await expect(page.locator("#mapStatus")).toContainText("invalid or missing coordinates");
  await expect(page.locator("#participantsMapCities")).toContainText(
    "not plotted: coordinates unavailable",
  );
  expect(
    await page.evaluate(() => {
      const paris = allCities.find(city => city.slug === "paris_fr");
      return { lat: paris.lat, lon: paris.lon };
    }),
  ).toEqual({ lat: null, lon: null });
});

test("an optional map module failure does not block meeting planning", async ({
  page
}) => {
  await page.route("**/src/world-map.js", route => route.abort());
  await openApp(page, { url: mapLink() });
  await expect(page.locator("#comparisonTable")).toBeVisible();

  await page.locator("#cardMap summary").click();
  await expect(page.locator("#mapStatus")).toContainText(
    "The optional map could not load.",
  );
  await expect(page.locator("#mapWrapper")).toBeHidden();
  await expect(page.locator("#participantsMapCities li")).toHaveCount(2);

  await page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Toronto" })
    .getByRole("button", { name: /Increase participants in Toronto/ })
    .click();
  await expect(page.locator("#comparisonTable")).toBeVisible();
});

test("a land-path load failure leaves the participant data and comparison usable", async ({
  page
}) => {
  await page.route("**/src/world-land-path.js", route => route.abort());
  await openApp(page, { url: mapLink() });
  await page.locator("#cardMap summary").click();

  await expect(page.locator("#participantsMapMarkers circle")).toHaveCount(2);
  await expect(page.locator("#mapStatus")).toContainText(
    "The optional land outline could not load.",
  );
  await expect(page.locator("#comparisonTable")).toBeVisible();
  await expect(page.locator("#participantsMapDescription")).toBeVisible();
});

test("the expanded map reflows at 320px with long city names and enlarged text", async ({
  page
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page, {
    url: mapLink({
      cities: [
        { slug: "san_francisco_de_macoris_do", people: 1 },
        { slug: "puerto_baquerizo_moreno_ec", people: 1 }
      ]
    })
  });
  await openMap(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForTimeout(100);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2,
    ),
  ).toBe(true);
  await expect(page.locator("#participantsMapCities")).toContainText(
    "San Francisco de Macoris, Dominican Republic",
  );
  await expect(page.locator("#participantsMapCities")).toContainText(
    "Puerto Baquerizo Moreno, Ecuador",
  );
  await expect(page.locator("#participantsMap")).toBeVisible();
});
