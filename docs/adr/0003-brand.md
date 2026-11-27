# ADR 0003 — Brand: logo and palette

- **Status:** Proposed. **Owner should confirm the logo direction.**
- **Date:** 2026-11-27

## Context

The owner's "Plaaka Logo" design canvas has five logo explorations (01 The Key, 02 Greek Key, 03 Cobblestones, 04 Plaka Slab, 05 Card p) and a second board of six font alternatives for the Greek Key. The second board suggests Greek Key is the favoured direction, but no single final logo is marked.

## Decision

- **Logo:** **02 Greek Key**, using the custom all-meander wordmark (no font) and the standalone meander "P" mark. It is pure stroke geometry, so it renders the same in SVG on web, `react-native-svg` on mobile and in generated PNG app icons, with no font licensing or loading. The geometry lives in `packages/brand/src/index.ts`. `pnpm brand:icons` regenerates every icon, adaptive icon, splash and favicon from it.
- **Palette:** the canvas swatches (Limestone `#EEE9DF`, Paver `#C9C1AF`, Basalt `#2B2A27`, Sage `#9AAE7E`, Shrub `#4E6B3A`, Myrtle `#2F4429`), plus a few derived neutrals and status colours needed for WCAG AA in both themes. Every text and control pairing is contrast-tested in `packages/tokens/src/tokens.test.ts`.
- **Type:** Outfit (from the canvas) with a system-font fallback. Self-hosting the font is a Phase 1 task. It isn't loaded yet, so the system font renders today.

## Swapping the logo

If another direction is chosen (for example Greek Key with a Josefin Sans or Cinzel wordmark), only `packages/brand` changes: replace the `wordmark` paths, or add a font-based wordmark, then run `pnpm brand:icons`.
