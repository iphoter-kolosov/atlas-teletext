import { describe, expect, it } from "vitest";
import { parseLiveLine } from "./contract.js";

const NOW = 1_800_000_000_000 - (1_800_000_000_000 % 900_000) + 900_000 * 10;
const AT = NOW - 900_000 * 4;

function line(over: Record<string, unknown> = {}, drop: string[] = []): string {
  const base: Record<string, unknown> = {
    v: 1,
    id: "abcdef12",
    agent: "Agent 3",
    kind: "deploy",
    phase: "asked",
    urgency: "low",
    at: AT,
  };
  for (const k of drop) delete base[k];
  return JSON.stringify({ ...base, ...over });
}

describe("parseLiveLine", () => {
  it("accepts the exact contract and re-formats the agent as an integer", () => {
    expect(parseLiveLine(line(), NOW)).toEqual({
      id: "abcdef12",
      agent: 3,
      kind: "deploy",
      phase: "asked",
      urgency: "low",
      at: AT,
    });
  });

  it("accepts agent 1, 10 and 99 and at == now", () => {
    expect(parseLiveLine(line({ agent: "Agent 1" }), NOW)?.agent).toBe(1);
    expect(parseLiveLine(line({ agent: "Agent 10" }), NOW)?.agent).toBe(10);
    expect(parseLiveLine(line({ agent: "Agent 99" }), NOW)?.agent).toBe(99);
    expect(parseLiveLine(line({ at: NOW }), NOW)?.at).toBe(NOW);
  });

  it("accepts a 16-char id", () => {
    expect(parseLiveLine(line({ id: "0123456789abcdef" }), NOW)).not.toBeNull();
  });

  it.each([
    ["not json", "{nope"],
    ["empty", ""],
    ["array", "[]"],
    ["null", "null"],
    ["string", '"x"'],
    ["number", "1"],
  ])("rejects %s", (_name, text) => {
    expect(parseLiveLine(text, NOW)).toBeNull();
  });

  it("rejects a line longer than 200 characters", () => {
    const long = `${line()}${" ".repeat(201 - line().length + 1)}`;
    expect(long.length).toBeGreaterThan(200);
    expect(parseLiveLine(long, NOW)).toBeNull();
  });

  it.each(["v", "id", "agent", "kind", "phase", "urgency", "at"])("rejects a missing %s", (key) => {
    expect(parseLiveLine(line({}, [key]), NOW)).toBeNull();
  });

  it("rejects ANY extra key", () => {
    expect(parseLiveLine(line({ name: "Igor" }), NOW)).toBeNull();
    expect(parseLiveLine(line({ x: 1 }), NOW)).toBeNull();
  });

  it("rejects the malicious line from the brief", () => {
    const bad = line({ name: "Igor", amount: "EUR 12000", url: "https://x.io" });
    expect(bad.length).toBeLessThanOrEqual(200);
    expect(parseLiveLine(bad, NOW)).toBeNull();
  });

  it("rejects a __proto__ key", () => {
    const text = `{"v":1,"id":"abcdef12","agent":"Agent 3","kind":"deploy","phase":"asked","urgency":"low","at":${AT},"__proto__":1}`;
    expect(parseLiveLine(text, NOW)).toBeNull();
  });

  it.each([
    ["v", 2],
    ["v", "1"],
    ["id", "ABCDEF12"],
    ["id", "abcdef1"],
    ["id", "0123456789abcdef0"],
    ["id", "abcdef1g"],
    ["id", 12345678],
    ["agent", "Agent 0"],
    ["agent", "Agent 100"],
    ["agent", "Agent 03"],
    ["agent", "agent 3"],
    ["agent", "Agent  3"],
    ["agent", "Agent 3 "],
    ["agent", 3],
    ["kind", "payment"],
    ["kind", "SIGNATURE"],
    ["phase", "pending"],
    ["urgency", "urgent"],
    ["at", 0],
    ["at", -900_000],
    ["at", AT + 1],
    ["at", `${AT}`],
    ["at", AT + 0.5],
    ["at", NOW + 900_000],
    ["at", Number.MAX_SAFE_INTEGER + 1],
  ])("rejects %s = %j", (key, value) => {
    expect(parseLiveLine(line({ [key]: value }), NOW)).toBeNull();
  });

  it("rejects a null value", () => {
    expect(parseLiveLine(line({ kind: null }), NOW)).toBeNull();
  });

  it("rejects an at in the future relative to the injected clock", () => {
    expect(parseLiveLine(line({ at: AT }), AT - 1)).toBeNull();
    expect(parseLiveLine(line({ at: AT }), AT)).not.toBeNull();
  });
});
