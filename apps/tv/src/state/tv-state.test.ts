/**
 * Unit tests for TV state bus and navigator wiring.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEmptyRow, makePageAddress } from "@atlas/teletext";
import type { TeletextPage } from "@atlas/teletext";
import { Navigator } from "../nav/navigator.js";
import { TvStateBus, initialState } from "./tv-state.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePage(magazine: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, page: number): TeletextPage {
  const addrResult = makePageAddress(magazine, page, 0);
  if (!addrResult.ok) throw new Error("bad address");
  return {
    address: addrResult.value,
    rows: Array.from({ length: 25 }, () => makeEmptyRow()),
    fastextLinks: Array.from({ length: 6 }, () => ({ present: false as const })),
    cycleTime: 8,
    pageStatus: 0x8000,
    subcode: 0,
    region: 0,
  };
}

// ---------------------------------------------------------------------------
// Event bus tests
// ---------------------------------------------------------------------------

describe("TvStateBus", () => {
  it("calls handler when matching event is emitted", () => {
    const bus = new TvStateBus(initialState());
    const received: string[] = [];
    bus.on("DIGIT_ENTERED", (e) => received.push(e.digit));
    bus.emit({ type: "DIGIT_ENTERED", digit: "5" });
    expect(received).toEqual(["5"]);
  });

  it("does not call handler for different event type", () => {
    const bus = new TvStateBus(initialState());
    let called = false;
    bus.on("HOLD_PRESSED", () => {
      called = true;
    });
    bus.emit({ type: "REVEAL_PRESSED" });
    expect(called).toBe(false);
  });

  it("unsubscribe removes handler", () => {
    const bus = new TvStateBus(initialState());
    let count = 0;
    const unsub = bus.on("FLASH_TICK", () => {
      count++;
    });
    bus.emit({ type: "FLASH_TICK" });
    unsub();
    bus.emit({ type: "FLASH_TICK" });
    expect(count).toBe(1);
  });

  it("onAny handler receives all events", () => {
    const bus = new TvStateBus(initialState());
    const types: string[] = [];
    bus.onAny((e) => types.push(e.type));
    bus.emit({ type: "FLASH_TICK" });
    bus.emit({ type: "HOLD_PRESSED" });
    expect(types).toEqual(["FLASH_TICK", "HOLD_PRESSED"]);
  });
});

// ---------------------------------------------------------------------------
// Navigator tests
// ---------------------------------------------------------------------------

describe("Navigator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("three DIGIT_ENTERED events dispatch PAGE_REQUESTED once", () => {
    const bus = new TvStateBus(initialState());
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const _nav = new Navigator(bus);
    const requested: string[] = [];
    bus.on("PAGE_REQUESTED", (e) => requested.push(e.num));

    bus.emit({ type: "DIGIT_ENTERED", digit: "1" });
    bus.emit({ type: "DIGIT_ENTERED", digit: "0" });
    bus.emit({ type: "DIGIT_ENTERED", digit: "1" });

    expect(requested).toEqual(["101"]);
  });

  it("HOLD_PRESSED toggles hold state", () => {
    const bus = new TvStateBus(initialState());
    const _nav = new Navigator(bus);

    bus.emit({ type: "HOLD_PRESSED" });
    expect(bus.state.hold).toBe(true);
    bus.emit({ type: "HOLD_PRESSED" });
    expect(bus.state.hold).toBe(false);
  });

  it("REVEAL_PRESSED toggles reveal state", () => {
    const bus = new TvStateBus(initialState());
    const _nav = new Navigator(bus);

    expect(bus.state.reveal).toBe(false);
    bus.emit({ type: "REVEAL_PRESSED" });
    expect(bus.state.reveal).toBe(true);
    bus.emit({ type: "REVEAL_PRESSED" });
    expect(bus.state.reveal).toBe(false);
  });

  it("loading an absent page triggers PAGE_NOT_FOUND after 10 s", async () => {
    const bus = new TvStateBus(initialState());
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const _nav = new Navigator(bus);

    const notFounds: string[] = [];
    bus.on("PAGE_NOT_FOUND", (e) => notFounds.push(e.num));

    bus.emit({ type: "PAGE_REQUESTED", num: "999" });
    expect(notFounds).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(10_001);
    expect(notFounds).toEqual(["999"]);
  });

  it("PAGE_LOADED sets current page and clears loading state", () => {
    const bus = new TvStateBus(initialState());
    const _nav = new Navigator(bus);
    const page = makePage(1, 0);

    bus.state.loading = true;
    bus.emit({ type: "PAGE_LOADED", pages: [page] });

    expect(bus.state.loading).toBe(false);
    expect(bus.state.currentPage).toBe(page);
    expect(bus.state.subpages).toHaveLength(1);
  });
});
