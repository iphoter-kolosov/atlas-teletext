import { describe, expect, it } from "vitest";
import { defaultConfig } from "../config.js";

describe("config.liveEventsFile (REQ-LIVE-029)", () => {
  it("is undefined when LIVE_EVENTS_FILE is unset", () => {
    expect(defaultConfig({}).liveEventsFile).toBeUndefined();
  });

  it("is undefined when LIVE_EVENTS_FILE is empty", () => {
    expect(defaultConfig({ LIVE_EVENTS_FILE: "" }).liveEventsFile).toBeUndefined();
  });

  it("carries the path from LIVE_EVENTS_FILE", () => {
    expect(defaultConfig({ LIVE_EVENTS_FILE: "/var/atlas/live.jsonl" }).liveEventsFile).toBe(
      "/var/atlas/live.jsonl"
    );
  });
});
