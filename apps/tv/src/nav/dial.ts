/**
 * 3-digit dial state machine.
 *
 * Pure function — no side effects. Easy to property-test.
 * Satisfies T-DIAL-01: exactly one PAGE_REQUESTED (complete) per 3 digits.
 */

export interface DialState {
  /** Current buffer: "" | "d" | "dd" */
  readonly buffer: string;
}

export type DialOutput =
  | { readonly type: "ignored" }
  | { readonly type: "buffered"; readonly buffer: string }
  | { readonly type: "complete"; readonly pageNum: string };

/**
 * Process a single character input.
 * - Non-digit input → ignored (state unchanged).
 * - Digit with buffer.length < 2 → buffered.
 * - Digit with buffer.length === 2 → complete (emits 3-digit pageNum).
 */
export function dialDigit(state: DialState, digit: string): DialOutput {
  if (digit.length !== 1 || digit < "0" || digit > "9") {
    return { type: "ignored" };
  }
  const next = state.buffer + digit;
  if (next.length < 3) {
    return { type: "buffered", buffer: next };
  }
  // next.length === 3
  return { type: "complete", pageNum: next };
}

/**
 * Reset the dial buffer to empty.
 */
export function dialReset(): DialState {
  return { buffer: "" };
}
