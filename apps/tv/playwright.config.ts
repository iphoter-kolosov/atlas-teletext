/**
 * Playwright configuration for Atlas TV smoke tests.
 *
 * T-SMOKE-01: load the TV, navigate to page 101, press the red key.
 * Screenshots saved to e2e/screenshots/.
 *
 * Run: pnpm --filter @atlas/tv e2e
 * (Requires browsers installed: pnpm exec playwright install chromium)
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/test-results",
  snapshotDir: "./e2e/screenshots",
  timeout: 30_000,
  // Retry once on CI to reduce flakiness from animation timing.
  retries: process.env["CI"] ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/playwright-report" }]],

  use: {
    // Vite preview server URL (started before tests).
    baseURL: "http://localhost:4173",
    trace: "on-first-retry",
  },

  // Start the Vite preview server before running tests.
  webServer: {
    command: "pnpm preview --port 4173",
    port: 4173,
    reuseExistingServer: !process.env["CI"],
    timeout: 10_000,
  },

  projects: [
    {
      // Desktop 1536×735
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1536, height: 735 },
      },
    },
    {
      // Phone 390×844 (iPhone 14)
      name: "mobile",
      use: {
        ...devices["iPhone 14"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
