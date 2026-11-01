/**
 * Decision key stub.
 * POST /api/keys — always resolves immediately.
 * Will be replaced with the real sealed-decision endpoint when spec `seal` is implemented.
 */

export type FastextKeyName = "red" | "green" | "yellow" | "cyan";

/**
 * Record a Fastext key press on a decision page.
 * @param page The 3-char page address string (e.g. "101")
 * @param key The colour of the key pressed
 */
export async function postKeyPress(page: string, key: FastextKeyName): Promise<void> {
  // Stub: always resolves, no real HTTP call.
  // When the seal spec is implemented, this will POST to /api/keys and await a 200.
  void page;
  void key;
  return Promise.resolve();
}
