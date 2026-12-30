import { defineConfig, devices } from "@playwright/test";
import { latestRelease, RELEASE_SEEN_KEY } from "./src/lib/releases";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 2,
  outputDir: "test-results",
  reporter: "html",
  use: {
    baseURL: "http://localhost:4173/Nasta/",
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: RELEASE_SEEN_KEY, value: latestRelease.id }] }] },
    trace: process.env.CI ? "on-first-retry" : "off",
    video: "off",
    screenshot: "only-on-failure",
    // Block service workers so Playwright's page.route() mocks work correctly.
    // The VitePWA service worker (active in preview builds) would otherwise intercept
    // fetch calls to transport.integration.sl.se before Playwright can mock them.
    serviceWorkers: "block",
    // Enforce consistent timezone and locale to make tests deterministic in local & CI
    timezoneId: "Europe/Stockholm",
    locale: "en-US",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: /(?:pwa|mobile-(?:compat|critical|core))\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      testMatch: /(?:journey-scroll|theme-preferences|saved-card-actions|viola-layout)\.spec\.ts/,
      use: {
        ...devices["Desktop Firefox"],
        // CI's headless Linux Firefox cannot create the WebGL2 context used by maps.
        // CI supplies a virtual display through xvfb-run.
        headless: !(process.env.CI && process.platform === "linux"),
      },
    },
    {
      name: "mobile-safari",
      testMatch: /.*\.spec\.ts/,
      grep: /mobile-(?:compat|critical)\.spec|location-lifecycle\.spec|native-motion\.spec|@mobile-core/,
      use: { ...devices["iPhone 17"], browserName: "webkit" },
    },
    {
      name: "mobile-chromium",
      testMatch: /.*\.spec\.ts/,
      grep: /location-lifecycle\.spec|native-motion\.spec|@mobile-smoke/,
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "pwa-chromium",
      testMatch: /pwa\.spec\.ts/,
      use: {
        ...devices["Pixel 7"],
        serviceWorkers: "allow",
      },
    },
  ],
  webServer: {
    command: "node node_modules/vite/bin/vite.js preview --host localhost --port 4173 --strictPort",
    url: "http://localhost:4173/Nasta/",
    reuseExistingServer: !process.env.CI,
  },
});
