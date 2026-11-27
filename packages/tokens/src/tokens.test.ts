import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, buildCssVariables, resolveTheme, type ThemeName } from './index.js';

const themes: ThemeName[] = ['light', 'dark'];

describe('WCAG 2.2 AA contrast', () => {
  for (const t of themes) {
    const c = colors[t];
    describe(t, () => {
      const textPairs: Array<[string, string, string]> = [
        ['text/background', c.text, c.background],
        ['text/surface', c.text, c.surface],
        ['text/surfaceAlt', c.text, c.surfaceAlt],
        ['textMuted/background', c.textMuted, c.background],
        ['textMuted/surface', c.textMuted, c.surface],
        ['textMuted/surfaceAlt', c.textMuted, c.surfaceAlt],
        ['onPrimary/primary', c.onPrimary, c.primary],
        ['onPrimary/primaryPressed', c.onPrimary, c.primaryPressed],
        ['link/background', c.link, c.background],
        ['link/surface', c.link, c.surface],
        ['primary/background (text-buttons)', c.primary, c.background],
        ['danger/background', c.danger, c.background],
        ['warning/background', c.warning, c.background],
        ['success/background', c.success, c.background],
        ['info/background', c.info, c.background],
      ];
      for (const [name, fg, bg] of textPairs) {
        it(`${name} ≥ 4.5:1`, () => expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5));
      }
      const uiPairs: Array<[string, string, string]> = [
        ['border/background', c.border, c.background],
        ['border/surface', c.border, c.surface],
        ['focusRing/background', c.focusRing, c.background],
        ['focusRing/surface', c.focusRing, c.surface],
        ['brandMark/background', c.brandMark, c.background],
      ];
      for (const [name, fg, bg] of uiPairs) {
        it(`${name} ≥ 3:1 (non-text)`, () => expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(3));
      }
    });
  }
});

describe('contrastRatio', () => {
  it('black on white is 21:1', () => expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5));
  it('is symmetric', () => expect(contrastRatio('#4E6B3A', '#F6F3EC')).toBe(contrastRatio('#F6F3EC', '#4E6B3A')));
});

describe('theme resolution', () => {
  it('system follows OS', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
  it('explicit preference wins', () => expect(resolveTheme('light', true)).toBe('light'));
});

describe('css variables', () => {
  it('emits light, dark (media) and forced-dark blocks', () => {
    const css = buildCssVariables();
    expect(css).toContain('--color-background: #F6F3EC');
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain(":root[data-theme='dark']");
  });
});
