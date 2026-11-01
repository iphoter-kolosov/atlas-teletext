/**
 * Unit tests for the keyboard binding handler.
 */
import { describe, expect, it } from "vitest";
import { TvStateBus, initialState } from "../state/tv-state.js";
import { attachKeyboard } from "./keyboard.js";

function makeWindow(): Window {
  const listeners: Map<string, ((e: KeyboardEvent) => void)[]> = new Map();
  return {
    addEventListener(type: string, handler: (e: KeyboardEvent) => void) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type)!.push(handler);
    },
    removeEventListener(type: string, handler: (e: KeyboardEvent) => void) {
      const arr = listeners.get(type);
      if (arr) {
        const idx = arr.indexOf(handler);
        if (idx !== -1) arr.splice(idx, 1);
      }
    },
    dispatch(key: string) {
      const arr = listeners.get("keydown") ?? [];
      const e = {
        key,
        preventDefault: () => {},
        target: null,
      } as unknown as KeyboardEvent;
      for (const h of arr) h(e);
    },
  } as unknown as Window & { dispatch(key: string): void };
}

describe("attachKeyboard", () => {
  it("digit keys emit DIGIT_ENTERED", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    const digits: string[] = [];
    bus.on("DIGIT_ENTERED", (e) => digits.push(e.digit));

    win.dispatch("1");
    win.dispatch("0");
    win.dispatch("1");

    expect(digits).toEqual(["1", "0", "1"]);
  });

  it("R key emits FASTEXT_PRESSED with key 0 (red)", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    const events: number[] = [];
    bus.on("FASTEXT_PRESSED", (e) => events.push(e.key));

    win.dispatch("R");
    win.dispatch("r");

    expect(events).toEqual([0, 0]);
  });

  it("G key emits FASTEXT_PRESSED with key 1 (green)", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    const events: number[] = [];
    bus.on("FASTEXT_PRESSED", (e) => events.push(e.key));

    win.dispatch("G");
    expect(events).toEqual([1]);
  });

  it("I key emits INDEX_PRESSED", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    let indexPressed = false;
    bus.on("INDEX_PRESSED", () => { indexPressed = true; });

    win.dispatch("I");
    expect(indexPressed).toBe(true);
  });

  it("/ key emits REVEAL_PRESSED", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    let revealPressed = false;
    bus.on("REVEAL_PRESSED", () => { revealPressed = true; });

    win.dispatch("/");
    expect(revealPressed).toBe(true);
  });

  it("H key emits HOLD_PRESSED", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    attachKeyboard(win, bus);

    let holdPressed = false;
    bus.on("HOLD_PRESSED", () => { holdPressed = true; });

    win.dispatch("H");
    expect(holdPressed).toBe(true);
  });

  it("unsubscribe removes keyboard listeners", () => {
    const bus = new TvStateBus(initialState());
    const win = makeWindow() as Window & { dispatch(key: string): void };
    const unsub = attachKeyboard(win, bus);

    const digits: string[] = [];
    bus.on("DIGIT_ENTERED", (e) => digits.push(e.digit));

    win.dispatch("5");
    unsub();
    win.dispatch("6");

    expect(digits).toEqual(["5"]);
  });
});
