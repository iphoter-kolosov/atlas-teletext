import path from "node:path";
import { fileURLToPath } from "node:url";
/**
 * T-SHOW-05: Playwright tests for show mode, "Atlas Live" (REQ-SHOW-001…017, 020).
 *
 * Runs in both projects: desktop 1536×735 and phone 390×844.
 *
 * Without ATLAS_BASE_URL the TV runs from `vite preview` with fixtures: off air, default page 100,
 * lamp dark. With ATLAS_BASE_URL (a local stand with a live feed) the lamp must be lit and page 400
 * must be the default page.
 *
 * Screenshots: e2e/screenshots/show-<width>x<height>-<page>.png
 */
import { type Page, expect, test } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOTS_DIR = path.resolve(__dirname, "screenshots");

const LIVE_STAND = Boolean(process.env.ATLAS_BASE_URL);
const DEFAULT_PAGE = LIVE_STAND ? "400" : "100";

const PAGE_REQUEST = /\/api\/pages\/(\d{3})(?:\?|$)/;

/** Paths of the /api/pages/:num requests the page makes, in order. */
function recordPageRequests(page: Page): string[] {
  const nums: string[] = [];
  page.on("request", (request) => {
    const m = PAGE_REQUEST.exec(request.url());
    if (m?.[1]) nums.push(m[1]);
  });
  return nums;
}

async function shot(page: Page, pageNum: string): Promise<void> {
  const vp = page.viewportSize();
  const tag = vp ? `${vp.width}x${vp.height}` : "unknown";
  // The channel-change effect lasts at most 250 ms.
  await page.waitForTimeout(450);
  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, `show-${tag}-${pageNum}.png`),
    fullPage: false,
  });
}

async function boxOf(
  page: Page,
  selector: string
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no bounding box for ${selector}`);
  return box;
}

test.describe("T-SHOW-05: show mode", () => {
  test("layout: set centred, remote below, no horizontal scroll, no ellipsis, no scrollbar", async ({
    page,
  }) => {
    const requests = recordPageRequests(page);
    await page.goto("/");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect(page.locator("#remote")).toBeVisible();
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBeGreaterThan(0);

    const vp = page.viewportSize();
    if (!vp) throw new Error("no viewport");

    // REQ-SHOW-004: no horizontal scroll, on the page and on the body.
    const scroll = await page.evaluate(() => ({
      docScrollW: document.documentElement.scrollWidth,
      docClientW: document.documentElement.clientWidth,
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
      innerW: window.innerWidth,
    }));
    expect(scroll.docScrollW).toBeLessThanOrEqual(scroll.docClientW);
    expect(scroll.bodyScrollW).toBeLessThanOrEqual(scroll.bodyClientW);
    // No scrollbar gutter takes width away.
    expect(scroll.innerW).toBe(scroll.docClientW);

    // REQ-SHOW-004: no element is cut with an ellipsis.
    const ellipsis = await page.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter((e) => getComputedStyle(e).textOverflow === "ellipsis")
        .map((e) => `${e.tagName.toLowerCase()}#${e.id}.${e.className}`)
    );
    expect(ellipsis).toEqual([]);

    // REQ-SHOW-004: scrollbars are hidden.
    const scrollbarWidth = await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollbarWidth
    );
    expect(scrollbarWidth).toBe("none");

    // REQ-SHOW-001: the remote's top is below the screen's bottom; both are centred.
    const screen = await boxOf(page, "#tv-screen");
    const set = await boxOf(page, "#tv-set");
    const remote = await boxOf(page, "#remote");
    expect(remote.y).toBeGreaterThanOrEqual(screen.y + screen.height);
    expect(remote.y).toBeGreaterThanOrEqual(set.y + set.height);
    expect(Math.abs(screen.x + screen.width / 2 - vp.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(remote.x + remote.width / 2 - vp.width / 2)).toBeLessThanOrEqual(2);
    // Nothing sticks out of the viewport sideways.
    expect(set.x).toBeGreaterThanOrEqual(-0.5);
    expect(set.x + set.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(remote.x).toBeGreaterThanOrEqual(-0.5);
    expect(remote.x + remote.width).toBeLessThanOrEqual(vp.width + 0.5);

    if (vp.width > 480) {
      // REQ-SHOW-017 desktop: the whole set and the remote are visible without scrolling.
      expect(remote.y + remote.height).toBeLessThanOrEqual(vp.height);
      const vertical = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(vertical).toBeLessThanOrEqual(0);
      // REQ-SHOW-026: 25 whole-pixel rows; at 1536 × 735 the glass is at least 550 px tall.
      expect(Math.round(screen.height) % 25).toBe(0);
      if (vp.width === 1536 && vp.height === 735) expect(screen.height).toBeGreaterThanOrEqual(550);
    } else {
      // REQ-SHOW-017 phone: the set spans the width at the top (within the rounding of one
      // whole-pixel row, REQ-SHOW-026); the remote is below it.
      expect(set.width).toBeGreaterThanOrEqual(vp.width - 10);
      expect(set.y).toBeLessThan(40);
      // Everything is visible, or the page scrolls vertically only.
      const bottom = remote.y + remote.height;
      if (bottom > vp.height) {
        const overflowY = await page.evaluate(
          () => getComputedStyle(document.documentElement).overflowY
        );
        expect(["auto", "scroll"]).toContain(overflowY);
      }
    }

    // The canvas stays crisp and unscaled by CSS transforms (REQ-SHOW-005).
    const canvasStyle = await page.evaluate(() => {
      const c = document.getElementById("tv-screen");
      if (!c) return null;
      const s = getComputedStyle(c);
      return { rendering: s.imageRendering, transform: s.transform };
    });
    expect(canvasStyle).toEqual({ rendering: "pixelated", transform: "none" });

    await shot(page, requests[0] ?? DEFAULT_PAGE);
  });

  test("default page and ON AIR lamp", async ({ page }) => {
    const requests = recordPageRequests(page);
    await page.goto("/");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBeGreaterThan(0);

    // The first page requested is 400 on a live stand, 100 otherwise (REQ-SHOW-012).
    expect(requests[0]).toBe(DEFAULT_PAGE);

    const lamp = page.locator("#on-air-lamp");
    await expect(lamp).toBeVisible();
    await expect(lamp).toHaveAttribute("role", "status");
    await expect(lamp).toContainText("ON AIR");
    if (LIVE_STAND) {
      await expect(lamp).toHaveAttribute("data-on", "true", { timeout: 5_000 });
      await expect(lamp).toHaveAttribute("aria-label", "On air");
    } else {
      await expect(lamp).toHaveAttribute("data-on", "false");
      await expect(lamp).toHaveAttribute("aria-label", "Off air");
    }
  });

  test("dial 101 by keyboard: exactly one request, red Fastext key works", async ({ page }) => {
    const requests = recordPageRequests(page);
    await page.goto("/");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(300);

    const loaded = page.waitForResponse(
      (r) => r.url().endsWith("/api/pages/101") && r.status() === 200,
      { timeout: 5_000 }
    );
    for (const key of ["1", "0", "1"]) await page.keyboard.press(key);
    await loaded;
    expect(requests.filter((n) => n === "101")).toHaveLength(1);

    const red = page.locator("button[data-key='red']");
    await expect(red).toBeEnabled({ timeout: 3_000 });
    await shot(page, "101");

    // Red goes to the page linked by the Fastext row, or answers a decision on a decision page.
    const reaction = page.waitForRequest(
      (r) =>
        (PAGE_REQUEST.test(r.url()) && !r.url().endsWith("/101")) ||
        r.url().includes("/api/decisions/"),
      { timeout: 5_000 }
    );
    await red.click();
    await reaction;
    await expect(page.locator("#tv-screen")).toBeVisible();
  });

  test("dial 101 by clicking the remote keys: exactly one request", async ({ page }) => {
    const requests = recordPageRequests(page);
    await page.goto("/");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(300);

    const loaded = page.waitForResponse(
      (r) => r.url().endsWith("/api/pages/101") && r.status() === 200,
      { timeout: 5_000 }
    );
    await page.locator("button[aria-label='Digit 1']").click();
    await page.locator("button[aria-label='Digit 0']").click();
    await page.locator("button[aria-label='Digit 1']").click();
    await loaded;
    expect(requests.filter((n) => n === "101")).toHaveLength(1);
    await expect(page.locator("button[data-key='red']")).toBeEnabled({ timeout: 3_000 });
  });

  test("page 400 can be dialled (fixture or live)", async ({ page }) => {
    const requests = recordPageRequests(page);
    await page.goto("/");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(300);

    const loaded = page.waitForResponse(
      (r) => r.url().endsWith("/api/pages/400") && r.status() === 200,
      { timeout: 5_000 }
    );
    for (const key of ["4", "0", "0"]) await page.keyboard.press(key);
    await loaded;
    await shot(page, "400");
  });

  test("remote keys: icons only, every key has an aria-label and a title; language switcher order", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("#remote")).toBeVisible({ timeout: 5_000 });

    const keys = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLButtonElement>("#remote button")].map((b) => ({
        key: b.dataset.key ?? b.dataset.lang ?? b.textContent ?? "",
        label: b.getAttribute("aria-label") ?? "",
        title: b.getAttribute("title") ?? "",
        text: (b.textContent ?? "").trim(),
        visible: getComputedStyle(b).display !== "none",
      }))
    );
    for (const k of keys) {
      expect(k.label, `aria-label of ${k.key}`).not.toBe("");
      expect(k.title, `title of ${k.key}`).toBe(k.label);
    }
    // The four Fastext keys and the INDEX / HOLD keys carry no text.
    for (const name of ["red", "green", "yellow", "cyan", "index", "hold"]) {
      expect(keys.find((k) => k.key === name)?.text, name).toBe("");
    }
    // Language buttons: RU · EN · HU minus the current language (EN at start).
    const langs = keys
      .filter((k) => ["ru", "en", "hu"].includes(k.key) && k.visible)
      .map((k) => k.text);
    expect(langs).toEqual(["RU", "HU"]);
  });

  test("film mode is unchanged: no bezel, no lamp, no remote", async ({ page }) => {
    await page.goto("/?film=1");
    await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
    await expect(page.locator("#remote")).toBeHidden();
    await expect(page.locator("#on-air-lamp")).toBeHidden();
    await expect(page.locator(".crt-scanlines")).toBeHidden();
    const set = await page.evaluate(() => {
      const s = getComputedStyle(document.getElementById("tv-set") as HTMLElement);
      return { padding: s.paddingTop, radius: s.borderTopLeftRadius, shadow: s.boxShadow };
    });
    expect(set).toEqual({ padding: "0px", radius: "0px", shadow: "none" });
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });

    test("scanlines are off and nothing animates", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("#tv-screen")).toBeVisible({ timeout: 5_000 });
      await expect(page.locator(".crt-scanlines")).toBeHidden();
      const animated = await page.evaluate(() =>
        [...document.querySelectorAll("*")]
          .filter((e) => getComputedStyle(e).animationName !== "none")
          .map((e) => `${e.tagName.toLowerCase()}.${e.className}`)
      );
      expect(animated).toEqual([]);
    });
  });
});
