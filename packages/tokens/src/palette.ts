/**
 * Plaaka brand palette, taken from the "Plaaka Logo" design canvas
 * (Limestone, Paver, Basalt, Sage, Shrub, Myrtle) plus a few derived
 * shades needed to hit WCAG 2.2 AA contrast in both themes.
 */
export const palette = {
  // Brand swatches (from the logo canvas)
  limestone: '#EEE9DF',
  paver: '#C9C1AF',
  basalt: '#2B2A27',
  sage: '#9AAE7E',
  shrub: '#4E6B3A',
  myrtle: '#2F4429',

  // Supporting neutrals
  parchment: '#F6F3EC',
  linen: '#FBF9F4',
  line: '#D9D2C3',
  slate: '#5F5A50',
  stone: '#7D766A',
  night: '#1A1917',
  basaltRaised: '#353330',
  basaltBorder: '#8A8378',
  sageLight: '#B8C9A0',

  // Status colours (always paired with icon/text, never colour alone)
  red700: '#A3321C',
  red300: '#F59A86',
  amber800: '#7A5200',
  amber300: '#E8BC5C',
  green800: '#2F5E2A',
  blue700: '#2B5C8A',
  blue300: '#9CC3E8',
  white: '#FFFFFF',
} as const;

export type PaletteName = keyof typeof palette;
