/**
 * @atlas/teletext — public API
 *
 * Pure TypeScript. No I/O. No runtime dependencies.
 * Source of truth for all teletext facts: .kiro/steering/teletext-spec.md
 */

// Types
export type { PageAddress } from "./address.js";
export type {
  Cell,
  FastextLink,
  TeletextPage,
  TeletextRow,
} from "./page.js";
export type {
  Result,
  TeletextError,
  TeletextErrorCode,
} from "./errors.js";
export type { CellDisplay } from "./screen-model.js";
export type { AlphaColour, AttrValue, Colour, MosaicColour } from "./attributes.js";

// Constructors & helpers
export { makePageAddress, formatPageAddress, FASTEXT_SUBPAGE_ANY } from "./address.js";
export { makeEmptyRow, ABSENT_LINK } from "./page.js";
export { ok, err } from "./errors.js";

// Attribute constants
export { ATTR, ALPHA_COLOURS, MOSAIC_COLOURS, ALPHA_COLOUR_CODE, MOSAIC_COLOUR_CODE } from "./attributes.js";

// Builder
export { PageBuilder } from "./builder.js";

// Encoder / Decoder
export { encodeTti, encodeRow } from "./encoder.js";
export { decodeTti, decodeRow } from "./decoder.js";

// Screen model
export { computeScreenModel } from "./screen-model.js";

// Screen reader
export { screenReaderText } from "./screen-reader.js";
