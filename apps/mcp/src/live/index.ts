/** Atlas Live — public surface of apps/mcp/src/live. */

export { parseLiveLine } from "./contract.js";
export type { LiveEvent, LiveKind, LivePhase, LiveUrgency } from "./contract.js";
export { LiveFeed, nodeLiveFs, realClock } from "./feed.js";
export type { LiveClock, LiveFeedOptions, LiveFs, LiveStatus } from "./feed.js";
export { buildLiveIndexPage, buildLivePages, enginePageSink } from "./pages.js";
export type { PageSink } from "./pages.js";
export { vocabulary } from "./phrases.js";
