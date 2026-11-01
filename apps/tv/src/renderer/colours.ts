/**
 * Standard teletext colour palette.
 * Maps Colour strings from @atlas/teletext to 24-bit RGB hex values.
 *
 * Source: design.md colour palette table.
 */
import type { Colour } from "@atlas/teletext";

export const COLOUR_MAP: Record<Colour, string> = {
  black: "#000000",
  red: "#FF0000",
  green: "#00FF00",
  yellow: "#FFFF00",
  blue: "#0000FF",
  magenta: "#FF00FF",
  cyan: "#00FFFF",
  white: "#FFFFFF",
};
