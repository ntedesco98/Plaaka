import type { Env } from '../../config.js';
import { NoFootprints, NominatimGeocoder, OverpassFootprints, StaticGeocoder, type FootprintProvider, type Geocoder } from './providers.js';

/** Geocoder and footprint provider from configuration (ADR 0006). */
export function buildGeo(env: Env): { geocoder: Geocoder; footprints: FootprintProvider } {
  const geocoder = env.GEOCODER_URL ? new NominatimGeocoder(env.GEOCODER_URL) : new StaticGeocoder({});
  const footprints = env.OVERPASS_URL ? new OverpassFootprints(env.OVERPASS_URL) : new NoFootprints();
  return { geocoder, footprints };
}
