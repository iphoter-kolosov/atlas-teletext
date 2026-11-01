/**
 * Unit tests for the channel-change effect.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playChannelChange } from "./fx.js";

// ---------------------------------------------------------------------------
// Mock canvas that tracks context calls
// ---------------------------------------------------------------------------

function makeMockCanvas() {
  const imageData = { data: new Uint8ClampedArray(4 * 4 * 4) };
  const ctx = {
    createImageData: (_w: number, _h: number) => ({ ...imageData, data: new Uint8ClampedArray(4) }),
    putImageData: vi.fn(),
    fillStyle: "",
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  };
  const canvas = {
    width: 2,
    height: 2,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, ctx };
}

describe("playChannelChange", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("reducedMotion = true calls onDone synchronously", () => {
    const { canvas } = makeMockCanvas();
    let called = false;
    playChannelChange(canvas, () => { called = true; }, true);
    expect(called).toBe(true);
  });

  it("reducedMotion = false calls onDone within 250 ms", async () => {
    const { canvas } = makeMockCanvas();
    let called = false;

    // Mock requestAnimationFrame to run callbacks immediately
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      setTimeout(cb, 16);
      return 0;
    });
    vi.stubGlobal("performance", { now: vi.fn(() => Date.now()) });

    playChannelChange(canvas, () => { called = true; }, false);
    await vi.advanceTimersByTimeAsync(250);
    expect(called).toBe(true);
  });

  it("reducedMotion = false does not call onDone synchronously", () => {
    const { canvas } = makeMockCanvas();
    let called = false;

    vi.stubGlobal("requestAnimationFrame", (_cb: FrameRequestCallback) => 0);

    playChannelChange(canvas, () => { called = true; }, false);
    // onDone should NOT have been called yet (effect is async)
    expect(called).toBe(false);
  });
});
