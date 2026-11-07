/**
 * @atlas/sandbox — public API.
 *
 * A replayable "company of agents" day. `replay` and the page builders are pure
 * and deterministic (no clock, no randomness). `buildSandboxPages` is the one
 * convenience that loads the two fixtures from disk and returns pages 300/301/302
 * ready to seed into the showcase; the MCP server calls it at seed time.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TeletextPage } from "@atlas/teletext";
import { replay } from "./replay.js";
import { type RealWeek, type ReplayScript, loadRealWeek, loadScript } from "./script.js";

export type { ReplayScript, RealWeek, RealDay, ScriptError } from "./script.js";
export { loadScript, loadRealWeek } from "./script.js";
export type { ReplayResult } from "./replay.js";
export { replay } from "./replay.js";
export { buildDayPage, buildBeforeAfterPage, buildRealWeekPage } from "./pages.js";

/** Showcase page numbers the sandbox contributes. */
export const SANDBOX_PAGE_NUMBERS = ["300", "301", "302"] as const;

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, file), "utf8"));
}

/** Load and validate the scripted fictional day from the fixture. */
export function loadDayScript(): ReplayScript {
  return loadScript(readJson("day-script.json"));
}

/** Load and validate the real anonymised week from the fixture (never mutated). */
export function loadRealWeekFixture(): RealWeek {
  return loadRealWeek(readJson("real-interruptions-2026-10.json"));
}

/**
 * Load both fixtures, run the replay, and return pages 300/301/302 for seeding.
 * This is the seam the MCP server uses at seed time (REQ-SB-015); the replay runs
 * here, not on a timer.
 */
export function buildSandboxPages(): readonly TeletextPage[] {
  const script = loadDayScript();
  const week = loadRealWeekFixture();
  return replay(script, week).pages;
}
