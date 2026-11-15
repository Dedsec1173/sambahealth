import { defineConfig, devices } from "@playwright/test";

/**
 * Phase 4/5 / L-04: browser E2E for the patient PWA and the provider portal.
 *
 * Read-only by default. Point it at any deployment:
 *   E2E_BASE_URL=https://staging.example.com npx playwright test
 *
 * The default target is the live Render service, because that is the only
 * deployed environment today.
 */
const BASE_URL = (process.env.E2E_BASE_URL || "https://samba-health.onrender.com").replace(/\/+$/, "");

export default defineConfig({
  testDir: ".",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["json", { outputFile: "artifacts/results.json" }]],
  outputDir: "artifacts",
  use: {
    baseURL: BASE_URL,
    // Drive the system Chrome when asked, so a machine without the bundled
    // browser can still run the suite: E2E_CHANNEL=chrome.
    channel: process.env.E2E_CHANNEL || undefined,
    // A cold Render instance can take ~50 s to answer the first request.
    navigationTimeout: 120_000,
    actionTimeout: 30_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      // L-04 names the 390 px viewport explicitly.
      name: "mobile-390",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
});
