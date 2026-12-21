export const TEST_TIME = "2026-07-15T20:00:00.000Z";
export const TEST_TIMEZONE = "America/Toronto";

export const BASE_URL = (
  process.env.BASE_URL ||
  `http://127.0.0.1:${process.env.PORT || 4173}/timezone-helper`
).replace(/\/+$/, "");

export const APP_URL = `${BASE_URL}/`;
export const ROOT_URL = process.env.BASE_URL
  ? null
  : new URL("/", `${BASE_URL}/`).href;

export async function waitForCityData(page) {
  await page.waitForFunction(() => {
    return document.querySelectorAll("#cityDatalist option").length > 1000;
  });
}

export async function openApp(page, { url = APP_URL, time = TEST_TIME } = {}) {
  await page.clock.install({ time: new Date(time) });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForCityData(page);
}

export async function addCity(page, label) {
  await page.locator("#cityInput").fill(label);
  // Characterizes the current commit-on-blur entry path; issue #4 will replace it.
  await page.locator("#cityInput").press("Tab");
}

export async function setMeetingParameters(page, { date, time, length } = {}) {
  await page.evaluate(
    ({ nextDate, nextTime, nextLength }) => {
      const dateInput = document.querySelector("#dateInput");
      const timeInput = document.querySelector("#timeInput");
      const lengthInput = document.querySelector("#lengthInput");
      const timeEnabled = document.querySelector("#timeEnabled");

      if (nextDate !== undefined) dateInput.value = nextDate;
      if (nextTime !== undefined) timeInput.value = nextTime;
      if (nextLength !== undefined) lengthInput.value = String(nextLength);

      if (nextTime !== undefined && timeEnabled && !timeEnabled.checked) {
        timeEnabled.checked = true;
        timeEnabled.dispatchEvent(new Event("change", { bubbles: true }));
      }

      for (const input of [dateInput, timeInput, lengthInput]) {
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    },
    { nextDate: date, nextTime: time, nextLength: length },
  );
}
