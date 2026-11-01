# Atlas TV

Browser-based teletext viewer for Atlas Teletext. Vite + TypeScript, no UI framework.

## Running

```
pnpm --filter @atlas/tv dev
```

Open http://localhost:5173 — page 100 (index) loads automatically.

## Font attribution

Character glyphs use bitmaps from **[Bedstead](https://bjh21.me.uk/bedstead/)** (CC0),
a typeface based on the SAA5050 teletext character generator.
Bitmaps are in `assets/g0-english-bedstead.json` (9 rows × 5 px per glyph, bit 4 = leftmost pixel).

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| 0–9 | Dial digit |
| R | Red Fastext |
| G | Green Fastext |
| Y | Yellow Fastext |
| C | Cyan Fastext |
| I | Index (page 100) |
| / | Reveal concealed text |
| H | Hold / release subpage rotation |
