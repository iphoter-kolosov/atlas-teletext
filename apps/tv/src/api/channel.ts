/**
 * channel.ts — the TV visitor's sandbox channel key.
 *
 * Each visitor gets a random 4–6 character key from an unambiguous alphabet
 * (no 0/O, 1/I/L), kept in `sessionStorage` and sent on every API call as the
 * header `x-atlas-channel`. The server binds that key to one anonymous sandbox
 * channel (mcp-contract REQ-SAFE-010/011), so a judge who connects their agent to
 * `…/mcp?channel=<key>` publishes pages onto the very TV they are watching.
 *
 * The key is NOT a secret of value: it grants access only to that sandbox, whose
 * pages expire by TTL and are rate/size limited. It identifies a sandbox; it
 * never authorises anything on the owner's real channel.
 */

const STORAGE_KEY = "atlas.channel";
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Generate a random channel key of 4–6 unambiguous characters. */
function generateKey(): string {
  const len = 4 + Math.floor(Math.random() * 3); // 4, 5 or 6
  let out = "";
  const n = ALPHABET.length;
  for (let i = 0; i < len; i++) {
    out += ALPHABET.charAt(Math.floor(Math.random() * n));
  }
  return out;
}

/** The sessionStorage object, or null when it is unavailable (e.g. under tests). */
function storage(): Storage | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

/**
 * Return this visitor's channel key, creating and persisting one on first use.
 * Returns null only when there is no storage (non-browser context), so callers
 * can safely skip the header in that case.
 */
export function getChannelKey(): string | null {
  const s = storage();
  if (!s) return null;
  let key = s.getItem(STORAGE_KEY);
  if (!key) {
    key = generateKey();
    s.setItem(STORAGE_KEY, key);
  }
  return key;
}

/**
 * Headers to send on an API request: the channel key header when we have one,
 * merged with any extra headers. Returns undefined when there is nothing to add
 * and no extras, so callers can pass `fetch(url)` with no init object.
 */
export function channelHeaders(extra?: Record<string, string>): Record<string, string> | undefined {
  const key = getChannelKey();
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (key) headers["x-atlas-channel"] = key;
  return Object.keys(headers).length > 0 ? headers : undefined;
}
