import { type CallContext, type Engine, createEngine } from "../src/engine.js";
import { defaultConfig } from "../src/config.js";

export function freshEngine(): Engine {
  return createEngine(defaultConfig({}), ":memory:");
}

export const MAIN_TOKEN = defaultConfig({}).mainChannelToken;

export function mainCtx(now: number): CallContext {
  return { token: MAIN_TOKEN, sessionId: "test", now };
}

export function anonCtx(sessionId: string, now: number): CallContext {
  return { sessionId, now };
}
