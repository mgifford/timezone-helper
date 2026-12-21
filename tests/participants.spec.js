import { expect, test } from "@playwright/test";
import { openApp } from "./helpers/app-fixtures.js";

async function tabUntilFocused(page, id, limit = 50) {
  for (let attempt = 0; attempt < limit; attempt++) {
    const focused = await page.evaluate(() => document.activeElement?.id || "");
    if (focused === id) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not reach #${id} with Tab`);
}

test("meeting details come first and the four main sections have a logical DOM order", async ({
  page,
}) => {
  await openApp(page);

  await expect(page.locator("main")).toHaveCount(1);
  await expect(
    page.locator("main > section").evaluateAll(sections =>
      sections.map(section => section.id),
    ),
  ).resolves.toEqual([
    "cardMeeting",
    "cardParticipants",
    "cardSuggestions",
    "cardShare",
  ]);
  await expect(page.locator("main h2")).toHaveText([
    "1. Meeting details",
    "2. Participants",
    "3. Suggested meeting times",
    "4. Share options",
  ]);
  await expect(page.locator("#cardParticipants")).toBeVisible();
  await expect(page.locator("#cardShare")).toBeVisible();
  await expect(page.locator("#addCityForm")).toHaveCount(1);
  await expect(page.locator("#cityInput")).toHaveCount(1);
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
  await expect(page.locator("#referenceZoneInput")).toBeVisible();
});

test("blur and typing do not add a city; Add city and Enter do", async ({
  page,
}) => {
  await openApp(page);
  const input = page.locator("#cityInput");
  const paris = page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" });

  await input.fill("Paris, FR");
  await input.press("ArrowDown");
  await input.press("Escape");
  await expect(paris).toHaveCount(0);
  await expect(input).toHaveValue("Paris, FR");
  await input.dispatchEvent("change");
  await input.press("Tab");
  await expect(paris).toHaveCount(0);
  await expect(input).toHaveValue("Paris, FR");
  await expect(page.locator("#resultsStatus")).toContainText(
    "Add at least two cities with a participant count above zero",
  );

  await page.getByRole("button", { name: "Add city" }).click();
  await expect(paris).toHaveCount(1);
  await expect(input).toHaveValue("");
  await expect(page.locator("#actionStatus")).toHaveText(
    "Paris, France added with 1 participant.",
  );

  await input.fill("Ottawa, CA");
  await input.press("Enter");
  await expect(page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }))
    .toHaveCount(1);
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);
  await expect(input).toHaveValue("");
  await expect(page.locator("#actionStatus")).toHaveText(
    "Ottawa, Canada added with 1 participant.",
  );

  await input.fill("Ottawa, CA");
  await input.press("Enter");
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Ottawa" }),
  ).toHaveCount(1);
  await expect(page.locator("#addCityError")).toContainText("already");
  await expect(input).toHaveValue("Ottawa, CA");
  await expect(page.locator("#actionStatus")).toHaveText("");
});

test("ambiguous and unknown city input stays editable and explains the choices", async ({
  page,
}) => {
  await openApp(page);
  const input = page.locator("#cityInput");
  const error = page.locator("#addCityError");

  await input.fill("Barcelona");
  await input.press("Enter");

  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(1);
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
  await expect(input).toHaveValue("Barcelona");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAttribute("aria-describedby", /addCityError/);
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("matches 2 cities");
  await expect(error).toContainText("Barcelona, ES (Europe/Madrid)");
  await expect(error).toContainText("Barcelona, VE (America/Caracas)");

  await input.fill("Barcelona, ES");
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await input.press("Enter");
  const barcelona = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Barcelona" });
  await expect(barcelona).toHaveCount(1);
  await expect(barcelona).toContainText("Spain");
  await expect(barcelona).toContainText("Europe/Madrid");
  await expect(input).toHaveValue("");
  await expect(error).toBeHidden();

  await input.fill("Springfield");
  await input.press("Enter");
  await expect(input).toHaveValue("Springfield");
  await expect(error).toBeVisible();
  await expect(error).toContainText('No city matched "Springfield"');
  await expect(barcelona).toHaveCount(1);

  await input.fill("Hamilton, New Zealand");
  await input.press("Enter");
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Hamilton" }),
  ).toHaveCount(1);
  await expect(input).toHaveValue("");
});

test("keyboard-only city selection requires the explicit Add action", async ({
  page,
}) => {
  await openApp(page);

  await page.keyboard.press("Tab");
  await tabUntilFocused(page, "cityInput");
  await page.keyboard.type("Paris, FR");
  await page.keyboard.press("Tab");

  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" }),
  ).toHaveCount(0);

  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#cityInput")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.locator("#citiesTable tbody tr").filter({ hasText: "Paris" }),
  ).toHaveCount(1);
  await expect(page.locator("#cityInput")).toHaveValue("");
});

test("at 320 CSS pixels the theme control is in flow and populated results scroll locally", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2,
    ),
  ).toBe(true);

  const heading = await page.locator("h1").boundingBox();
  const theme = await page.locator(".theme-picker").boundingBox();
  expect(heading).not.toBeNull();
  expect(theme).not.toBeNull();
  const overlap =
    theme.x < heading.x + heading.width &&
    theme.x + theme.width > heading.x &&
    theme.y < heading.y + heading.height &&
    theme.y + theme.height > heading.y;
  expect(overlap).toBe(false);

  await page.evaluate(() => {
    window.location.hash = "#/utc/paris_fr/ottawa_ca";
  });
  await expect(page.locator("#suggestionsContainer")).toContainText("Option A");

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2,
    ),
  ).toBe(true);
  const regions = await page.locator(".table-scroll").evaluateAll(regions =>
    regions.map(region => ({
      role: region.getAttribute("role") || region.tagName,
      label: region.getAttribute("aria-label"),
      tabindex: region.getAttribute("tabindex"),
    })),
  );
  expect(regions.length).toBe(2);
  expect(regions.map(region => region.label)).toContain(
    "Meeting option comparison table",
  );
  expect(
    regions.every(
      region =>
        (region.role === "region" || region.role === "SECTION") &&
        Boolean(region.label) &&
        region.tabindex === "0",
    ),
  ).toBe(true);
});

test("removing rows moves focus through the remaining Remove buttons and back to the city field", async ({
  page,
}) => {
  await openApp(page);
  await page.locator("#cityInput").fill("Paris, FR");
  await page.locator("#addCityForm button[type='submit']").click();
  await page.locator("#cityInput").fill("Ottawa, CA");
  await page.locator("#addCityForm button[type='submit']").click();
  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(2);

  const removeParis = page
    .locator("#citiesTable tbody tr")
    .filter({ hasText: "Paris" })
    .getByRole("button", { name: /Remove Paris/ });
  await removeParis.focus();
  await page.keyboard.press("Space");

  await expect(page.locator("#citiesTable tbody tr")).toHaveCount(1);
  await expect(page.locator("#actionStatus")).toHaveText("Paris, France removed.");
  await expect.poll(() =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
  ).toMatch(/^Remove Ottawa/);

  await page.keyboard.press("Space");
  await expect(page.locator("#cityInput")).toBeFocused();
  await expect(page.locator("#actionStatus")).toHaveText("Ottawa, Canada removed.");
  await expect(page.locator("#citiesTable tbody tr")).toContainText(
    "No time zones added yet.",
  );
});
