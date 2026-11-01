/**
 * Unit tests for the page API adapter.
 * Uses a fetch stub instead of MSW to avoid framework dependencies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageDecodeError, PageNotFoundError, fetchPage } from "./page-api.js";

// Minimal valid .tti for testing
const VALID_TTI = `PN,10000
SC,0000
PS,8000
RE,0
CT,8,T
OL,0,Hello
`;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fetchPage", () => {
  it("returns TeletextPage[] on 200 with valid .tti", async () => {
    fetchMock.mockResolvedValueOnce(new Response(VALID_TTI, { status: 200 }));
    const pages = await fetchPage("100");
    expect(pages).toHaveLength(1);
    expect(pages[0]?.address.magazine).toBe(1);
    expect(pages[0]?.address.page).toBe(0);
    expect(fetch).toHaveBeenCalledWith("/api/pages/100");
  });

  it("throws PageNotFoundError on 404", async () => {
    fetchMock.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    const error = await fetchPage("999").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PageNotFoundError);
    expect((error as PageNotFoundError).pageNum).toBe("999");
  });

  it("throws PageDecodeError on malformed body (no PN lines)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("THIS IS NOT TTI FORMAT AT ALL", { status: 200 })
    );
    const error = await fetchPage("100").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PageDecodeError);
  });

  it("throws PageDecodeError on invalid PN in body", async () => {
    const badTti = `PN,0FF00\nSC,0000\n`;
    fetchMock.mockResolvedValueOnce(new Response(badTti, { status: 200 }));
    const error = await fetchPage("100").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PageDecodeError);
  });

  it("throws PageDecodeError on non-200/non-404 response", async () => {
    fetchMock.mockResolvedValueOnce(new Response("error", { status: 500 }));
    const error = await fetchPage("100").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PageDecodeError);
  });
});
