import { palette as p } from './palette.js';

export type ThemeName = 'light' | 'dark';
export type ThemePreference = 'system' | ThemeName;

export interface ColorTokens {
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  /** Borders of interactive controls (inputs, toggles). Must be ≥3:1 against background. */
  border: string;
  /** Decorative dividers only — never the only boundary of a control. */
  divider: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  link: string;
  focusRing: string;
  danger: string;
  warning: string;
  success: string;
  info: string;
  brandMark: string;
}

export const colors: Record<ThemeName, ColorTokens> = {
  light: {
    background: p.parchment,
    surface: p.linen,
    surfaceAlt: p.limestone,
    text: p.basalt,
    textMuted: p.slate,
    border: p.stone,
    divider: p.line,
    primary: p.shrub,
    primaryPressed: p.myrtle,
    onPrimary: p.white,
    link: p.myrtle,
    focusRing: p.myrtle,
    danger: p.red700,
    warning: p.amber800,
    success: p.green800,
    info: p.blue700,
    brandMark: p.myrtle,
  },
  dark: {
    background: p.night,
    surface: p.basalt,
    surfaceAlt: p.basaltRaised,
    text: p.limestone,
    textMuted: p.paver,
    border: p.basaltBorder,
    divider: p.basaltRaised,
    primary: p.sage,
    primaryPressed: p.sageLight,
    onPrimary: p.night,
    link: p.sageLight,
    focusRing: p.sageLight,
    danger: p.red300,
    warning: p.amber300,
    success: p.sage,
    info: p.blue300,
    brandMark: p.limestone,
  },
};

export const spacing = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64 } as const;
export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const;

/** WCAG 2.5.8 is 24px; we hold ourselves to Apple/Material's 44pt everywhere. */
export const minTouchTarget = 44;

export const typography = {
  fontFamily: {
    sans: "'Outfit', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  },
  /** rem-based on web; scaled by the OS font size on mobile (Dynamic Type). */
  size: { xs: 13, sm: 15, md: 17, lg: 20, xl: 24, xxl: 32, display: 44 },
  weight: { regular: '400', medium: '500', semibold: '600', bold: '700' },
  lineHeight: 1.45,
} as const;

export const motion = {
  /** Durations collapse to 0 when the user prefers reduced motion. */
  duration: { fast: 120, normal: 200, slow: 320 },
} as const;

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean): ThemeName {
  if (pref === 'system') return systemPrefersDark ? 'dark' : 'light';
  return pref;
}
