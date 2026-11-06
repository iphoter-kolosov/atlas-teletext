/**
 * HTTP adapter: fetch a page from the fixture server.
 * GET /api/pages/:num → decode .tti → TeletextPage[]
 *
 * Errors: PageNotFoundError (404) | PageDecodeError (bad body or no pages)
 * No silent fallbacks; errors carry a reason.
 *
 * Sends the visitor's channel key as `x-atlas-channel` so an anonymous visitor
 * reads their own sandbox channel (falling back to the read-only showcase on the
 * server). In a non-browser context (tests) there is no key and the request is a
 * plain `fetch(url)`.
 */
import { type TeletextPage, decodeTti } from "@atlas/teletext";
import { channelHeaders } from "./channel.js";

export class PageNotFoundError extends Error {
  readonly code = "PAGE_NOT_FOUND" as const;
  readonly pageNum: string;
  constructor(pageNum: string) {
    super(`Page ${pageNum} not found (404)`);
    this.pageNum = pageNum;
    this.name = "PageNotFoundError";
  }
}

export class PageDecodeError extends Error {
  readonly code = "PAGE_DECODE_ERROR" as const;
  readonly pageNum: string;
  readonly reason: string;
  constructor(pageNum: string, reason: string) {
    super(`Failed to decode page ${pageNum}: ${reason}`);
    this.pageNum = pageNum;
    this.reason = reason;
    this.name = "PageDecodeError";
  }
}

/**
 * Fetch and decode a teletext page.
 * @param num 3-digit decimal page number string (e.g. "101")
 * @throws PageNotFoundError on 404
 * @throws PageDecodeError on malformed response body or body with no pages
 */
export async function fetchPage(num: string): Promise<TeletextPage[]> {
  const headers = channelHeaders();
  const response = headers
    ? await fetch(`/api/pages/${num}`, { headers })
    : await fetch(`/api/pages/${num}`);

  if (response.status === 404) {
    throw new PageNotFoundError(num);
  }

  if (!response.ok) {
    throw new PageDecodeError(num, `HTTP ${response.status}`);
  }

  const text = await response.text();
  const result = decodeTti(text);

  if (!result.ok) {
    throw new PageDecodeError(num, result.error.reason);
  }

  if (result.value.length === 0) {
    throw new PageDecodeError(num, "decoded .tti contains no pages");
  }

  return result.value;
}
