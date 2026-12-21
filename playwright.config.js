import { defineConfig, devices } from "@playwright/test";

const externalBaseUrl = process.env.BASE_URL;
const defaultBaseUrl = `http://127.0.0.1:${process.env.PORT || 4173}/timezone-helper`;
const baseURL = `${(externalBaseUrl || defaultBaseUrl).replace(/\/+$/, "")}/`;

export default defineConfig({
  testDir: "./tests",
  outputDir: "test-results/artifacts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  timeout: 60_000,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["list"],
    ["json", { outputFile: "test-results.json" }],
  ],
  use: {
    baseURL,
    colorScheme: "light",
    locale: "en-CA",
    timezoneId: "America/Toronto",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 5"] },
    },
    {
      name: "mobile-safari",
      use: { ...devices["iPhone 12"] },
    },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: "node tests/server.mjs",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 20_000,
      },
});
