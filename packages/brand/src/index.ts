/**
 * Plaaka logo geometry — "Greek Key" (meander) direction from the
 * "Plaaka Logo" design canvas. Pure path data with no font dependency,
 * so the same marks render identically on web (inline SVG), mobile
 * (react-native-svg) and in generated app icons.
 */
export interface StrokeLogo {
  viewBox: string;
  width: number;
  height: number;
  strokeWidth: number;
  linecap: 'square' | 'round';
  linejoin: 'miter' | 'round';
  paths: readonly string[];
}

/** The meander "P" — app icon, favicon, avatar fallback. */
export const mark: StrokeLogo = {
  viewBox: '0 0 200 200',
  width: 200,
  height: 200,
  strokeWidth: 16,
  linecap: 'square',
  linejoin: 'miter',
  paths: ['M54 172 V28 H146 V116 H86 V60 H114 V84'],
};

/** Full "PLAAKA" meander wordmark. */
export const wordmark: StrokeLogo = {
  viewBox: '0 0 740 200',
  width: 740,
  height: 200,
  strokeWidth: 16,
  linecap: 'square',
  linejoin: 'miter',
  paths: [
    'M24 172 V28 H116 V116 H56 V60 H84 V84',
    'M156 28 V172 H228',
    'M268 172 V28 H348 V172 M268 104 H348',
    'M388 172 V28 H468 V172 M388 104 H468',
    'M508 28 V172 M580 28 L516 100 L580 172',
    'M620 172 V28 H700 V172 M620 104 H700',
  ],
};

export const BRAND_NAME = 'Plaaka';
export const TAGLINE = 'See every card at the show.';

export interface SvgOptions {
  color: string;
  background?: string;
  /** Extra padding around the mark, in viewBox units. */
  padding?: number;
  /** Accessible name. Omit for decorative usage (aria-hidden). */
  title?: string;
}

/** Serialises a logo to a standalone SVG string (icons, emails, OG images). */
export function toSvg(logo: StrokeLogo, opts: SvgOptions): string {
  const pad = opts.padding ?? 0;
  const [x, y, w, h] = logo.viewBox.split(' ').map(Number) as [number, number, number, number];
  const vb = `${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`;
  const a11y = opts.title ? `role="img" aria-label="${escapeXml(opts.title)}"` : 'aria-hidden="true"';
  const bg = opts.background
    ? `<rect x="${x - pad}" y="${y - pad}" width="${w + pad * 2}" height="${h + pad * 2}" fill="${opts.background}"/>`
    : '';
  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : '';
  const paths = logo.paths.map((d) => `<path d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" ${a11y}>${title}${bg}<g fill="none" stroke="${opts.color}" stroke-width="${logo.strokeWidth}" stroke-linecap="${logo.linecap}" stroke-linejoin="${logo.linejoin}">${paths}</g></svg>`;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}
