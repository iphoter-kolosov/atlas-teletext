import path from "node:path";
import { fileURLToPath } from "node:url";
/**
 * T-SMOKE-01: Playwright smoke tests for Atlas TV.
 *
 * Test flow:
 *   1. Load the TV at / — the default page loads automatically (100 off air, 400 on air).
 *   2. Dial page 101 using the on-screen digit buttons.
 *   3. Confirm page 101 is shown (canvas is visible).
 *   4. Press the red Fastext key (which on page 101 links to page 200).
 *   5. Take a screenshot for visual review.
 *
 * Screenshots are saved to e2e/screenshots/ keyed by viewport.
 * Acceptance: both desktop (1536×735) and mobile (390×844) tests pass.
 */
import { expect, test } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOTS_DIR = path.resolve(__dirname, "screenshots");

test.describe("T-SMOKE-01: Atlas TV smoke test", () => {
  test("loads the TV and shows the canvas", async ({ page }) => {
    await page.goto("/");

    // The canvas should be visible immediately.
    const canvas = page.locator("#tv-screen");
    await expect(canvas).toBeVisible({ timeout: 5_000 });

    // The screen mirror (accessible region) should be present.
    const mirror = page.locator('[role="region"][aria-label="Teletext page"]');
    await expect(mirror).toBeAttached();
  });

  test("dial 101 and press red Fastext key", async ({ page, viewport }) => {
    await page.goto("/");

    // Wait for the initial page to load.
    const canvas = page.locator("#tv-screen");
    await expect(canvas).toBeVisible({ timeout: 5_000 });

    // Give the page a moment to render (the API call to fixtures/100.tti).
    await page.waitForTimeout(500);

    // Dial 1 → 0 → 1 using the on-screen digit buttons.
    await page.click("button[aria-label='Digit 1']");
    await page.click("button[aria-label='Digit 0']");
    await page.click("button[aria-label='Digit 1']");

    // Wait for page 101 to load (fixture served by Vite preview).
    await page.waitForTimeout(1_000);

    // Page 101 red link goes to 200. Click the red Fastext button.
    const redBtn = page.locator("button[data-key='red']");
    // The red button on page 101 should be enabled (present link = 200).
    await expect(redBtn).not.toBeDisabled({ timeout: 3_000 });
    await redBtn.click();

    // Wait briefly for navigation to page 200 (may show "searching" if not found).
    await page.waitForTimeout(500);

    // Take a screenshot. File is named by viewport size for the spec requirement.
    const vpTag = viewport ? `${viewport.width}x${viewport.height}` : "unknown";
    const screenshotPath = path.join(SCREENSHOTS_DIR, `smoke-${vpTag}.png`);
    await page.screenshot({
      path: screenshotPath,
      fullPage: false,
    });

    // Verify the canvas is still visible after navigation.
    await expect(canvas).toBeVisible();
  });

  test("remote control is accessible (aria-labels present)", async ({ page }) => {
    await page.goto("/");

    // All Fastext buttons are icon-only; their words are in aria-label and title (REQ-SHOW-014).
    const fastext: Array<[string, string]> = [
      ["red", "Red key"],
      ["green", "Green key"],
      ["yellow", "Yellow key"],
      ["cyan", "Cyan key"],
    ];
    for (const [colour, label] of fastext) {
      const btn = page.locator(`button[data-key='${colour}'][aria-label='${label}']`);
      await expect(btn).toBeAttached();
    }

    // Digit buttons 0–9 should be present.
    for (let d = 0; d <= 9; d++) {
      const btn = page.locator(`button[aria-label='Digit ${d}']`);
      await expect(btn).toBeAttached();
    }
  });
});
