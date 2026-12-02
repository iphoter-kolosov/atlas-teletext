import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDecisionMeta } from "./decision-api.js";

function stubFetch(status: number, body: string | null): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const ok = status >= 200 && status < 300;
      return {
        ok,
        status,
        // A 204 has no body: reading it must not be needed.
        json: async () => {
          if (body === null) throw new SyntaxError("Unexpected end of JSON input");
          return JSON.parse(body);
        },
      } as unknown as Response;
    })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchDecisionMeta", () => {
  it("204 No Content means no decision", async () => {
    stubFetch(204, null);
    await expect(fetchDecisionMeta("100")).resolves.toBeNull();
  });

  it("404 means no decision", async () => {
    stubFetch(404, "");
    await expect(fetchDecisionMeta("100")).resolves.toBeNull();
  });

  it("204 does not read the body", async () => {
    const json = vi.fn(async () => ({ actionId: "a", sealCode: "s" }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 204, json }) as unknown as Response)
    );
    await expect(fetchDecisionMeta("100")).resolves.toBeNull();
    expect(json).not.toHaveBeenCalled();
  });

  it("200 with a decision returns it", async () => {
    const meta = { actionId: "act-1", sealCode: "AB12", state: "pending", chosenKey: null };
    stubFetch(200, JSON.stringify(meta));
    await expect(fetchDecisionMeta("101")).resolves.toEqual(meta);
  });

  it("a network error means no decision", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      })
    );
    await expect(fetchDecisionMeta("101")).resolves.toBeNull();
  });
});
