/**
 * Playwright configuration for Atlas TV tests (smoke + show mode).
 *
 * T-SMOKE-01: load the TV, navigate to page 101, press the red key.
 * T-SHOW-05: show mode layout, remote and ON AIR lamp (e2e/show.test.ts).
 * Screenshots saved to e2e/screenshots/.
 *
 * Run: pnpm --filter @atlas/tv e2e
 * (Requires browsers installed: pnpm exec playwright install chromium)
 *
 * ATLAS_BASE_URL (REQ-SHOW-020): when set, no web server is started and the tests run against that URL,
 * for example a local stand with a live feed. The show tests then also expect the ON AIR lamp lit and
 * page 400 as the default page. Without it: `vite preview` with the fixtures (off air → page 100).
 */
import { defineConfig, devices } from "@playwright/test";

const externalBaseUrl = process.env.ATLAS_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/test-results",
  snapshotDir: "./e2e/screenshots",
  timeout: 30_000,
  // Retry once on CI to reduce flakiness from animation timing.
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/playwright-report" }]],

  use: {
    // The stand given by ATLAS_BASE_URL, or the Vite preview server started below.
    baseURL: externalBaseUrl ?? "http://localhost:4173",
    trace: "on-first-retry",
  },

  // Start the Vite preview server before running tests, unless an external stand is given.
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: "pnpm preview --port 4173",
          port: 4173,
          reuseExistingServer: !process.env.CI,
          timeout: 10_000,
        },
      }),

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
      // Phone 390×844 on Chromium (Pixel 7 profile; WebKit is not installed on the build host)
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
