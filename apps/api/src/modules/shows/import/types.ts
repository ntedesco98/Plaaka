/** One show as described by one source, before normalisation and merging. */
export interface RawShowDay {
  /** YYYY-MM-DD, local to the venue. */
  date: string;
  /** HH:MM local; null when the source doesn't say. */
  opens?: string | null;
  closes?: string | null;
}

export interface RawShow {
  source: string;
  /** Stable id within the source (UID, URL, row key…). */
  sourceKey: string;
  name: string;
  days: RawShowDay[];
  timezone?: string | null;
  venueName: string;
  address?: string | null;
  city: string;
  region: string;
  postalCode?: string | null;
  country?: 'US' | 'CA' | null;
  lat?: number | null;
  lng?: number | null;
  website?: string | null;
  logoUrl?: string | null;
  status?: 'scheduled' | 'postponed' | 'cancelled';
  vendorCount?: number | null;
}

export interface ShowSource {
  readonly name: string;
  /** Higher wins when sources disagree on a field. */
  readonly priority: number;
  fetch(): Promise<RawShow[]>;
}

// --- Region codes ---------------------------------------------------------------------------

export const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico',
};

export const CA_PROVINCES: Record<string, string> = {
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia',
  NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
};

const byName = new Map<string, { code: string; country: 'US' | 'CA' }>([
  ...Object.entries(US_STATES).map(([code, n]) => [n.toLowerCase(), { code, country: 'US' as const }] as const),
  ...Object.entries(CA_PROVINCES).map(([code, n]) => [n.toLowerCase(), { code, country: 'CA' as const }] as const),
  ['québec', { code: 'QC', country: 'CA' }],
]);

/** "Texas" | "TX" | "tx" → { code: 'TX', country: 'US' }. Returns null outside the USA/Canada. */
export function normaliseRegion(region: string, countryHint?: string | null): { code: string; country: 'US' | 'CA' } | null {
  const r = region.trim();
  const up = r.toUpperCase();
  const hint = countryHint?.toUpperCase().replace(/^(USA|UNITED STATES.*)$/, 'US').replace(/^CANADA$/, 'CA');
  if (hint !== 'CA' && US_STATES[up]) return { code: up, country: 'US' };
  if (hint !== 'US' && CA_PROVINCES[up]) return { code: up, country: 'CA' };
  return byName.get(r.toLowerCase()) ?? null;
}
