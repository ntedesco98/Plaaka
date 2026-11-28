# ADR 0006: Card-show data, geocoding and venue zones

- **Status:** Pipeline accepted and built. **Data sources: owner decision needed.** No public listing site we checked allows automated import.
- **Date:** 2026-11-28

## What was built (Phase 3)

```
sources (config/show-sources.json) ─▶ PoliteFetcher: robots.txt (RFC 9309 matching), ≥2 s per host or Crawl-delay, HTTPS only, identified User-Agent
  ├─ IcsFeedSource       organizers' iCalendar feeds (local dates/hours in the event's TZID, STATUS:CANCELLED)
  ├─ JsonLdEventSource   organizers' pages with schema.org Event markup (eventStatus, Place, geo, image)
  └─ CsvSource           curated file (staff, or partners who send a spreadsheet)
        ▼
ShowImporter: normalise (US states / CA provinces; drop other countries and past shows) → geocode → time zone (offline)
  → de-duplicate: overlapping dates AND (venue within 500 m OR same city/region) AND similar name (lower bar if same venue)
  → merge field by field: highest-priority source wins; field_sources records who supplied what; hours borrowed from another source with the same dates
  → footprint (OSM building) → zone = ST_Buffer(footprint, 0.25 mi), else a 0.25 mi circle  (PostGIS geometry)
  → logo (fetched under the same robots.txt rules, resized to 256 px) or a generated initials placeholder
  → change detection (dates, hours, venue, cancellation/postponement) → in-app notification + email to registered users
Scheduler: in-process, Redis-locked so only one instance runs it, every 24 h (config). CLI: pnpm --filter @plaaka/api import:shows
```

Every threshold is in `config/business.json`: dedupe radius, name similarity, major-show rule (≥2 days or ≥100 vendors), zone buffer, logo size and recommendation radius.

## Public listing sites checked (November 28, 2026)

| Site | robots.txt | Terms | Usable? |
|---|---|---|---|
| tcdb.com (Card Shows) | Cloudflare bot challenge (403) instead of robots.txt | Not reachable | **No.** We don't work around bot protection. |
| cardbiz.ca (North American show list) | `User-agent: * Disallow: /` (only named search engines allowed) | — | **No.** |
| pregradecards.com (2026 show calendar) | Blog pages allowed | "You agree NOT to … Use automated scripts or bots to access the Service without authorization" | **No, without written permission.** |
| prismguardpro.com (show calendar) | Pages allowed (Shopify store) | "All content … may not be copied, reproduced, distributed, or used without written permission" | **No, without written permission.** |

Show facts (name, date, place) generally aren't copyrightable, but these sites' terms forbid automated collection, and the build prompt says to respect robots.txt and terms. So **no scraper was written for any of them**. The pipeline is ready for sources we're allowed to use:

1. **Organizer feeds.** Ask organizers (or national promoters) for an iCal feed or schema.org Event markup on their own site. Most show-management tools can publish one. Add the URL to `config/show-sources.json`, with a note of the permission.
2. **Partnerships or licences** with the listing sites above (PregradeCards and PrismGuard both invite contact). A per-site adapter is about 50 lines once allowed.
3. **Curated CSV** maintained by Plaaka staff from organizers' public announcements, entered manually and verified.
4. **Later:** an organizer portal (out of scope for now, per the build prompt).

For development, `config/show-sources.dev.json` imports **fictional "DEMO" shows** (`config/shows/demo.csv`). It must never be deployed.

## Geocoding and footprints: policies, and why they're pluggable

**Nominatim (OpenStreetMap geocoding).** The public `nominatim.openstreetmap.org` policy (https://operations.osmfoundation.org/policies/nominatim/) says:

- at most **1 request/second**, and scripts run at regular intervals are limited to **4 requests/minute**;
- send an identifying User-Agent, cache results, and display attribution (ODbL);
- bulk and periodic geocoding is discouraged;
- the public API "must not be built into … no-code, low-code, or vibe-coding platforms as a generic geocoding … service"; it may be used only where a developer made a deliberate, informed decision.

**Decision:** Plaaka does **not** use the public Nominatim service. `NominatimGeocoder` refuses that host. The geocoder is an interface: use a **self-hosted Nominatim** (`GEOCODER_URL`) or a licensed commercial geocoder. Shows from feeds that include coordinates (JSON-LD `geo`, iCal `GEO`, or CSV lat/lng) need no geocoding at all.

**Overpass (building footprints).** The main public instance asks regular users to keep under about 100 queries/day and 10 MB/day, and commercial users to self-host or pay (https://wiki.openstreetmap.org/wiki/Overpass_API). **Decision:** the endpoint is configuration (`OVERPASS_URL`). Each venue is queried once and the footprint stored on the show. Production should self-host Overpass or query a North America OSM extract. Without it, zones are 0.25-mile circles, which is still correct per §8. One live test query from this environment failed at the network proxy, so **footprint parsing is tested against a hand-built response in Overpass's format, not live data.**

**User locations.** ZIP and postal codes map to a centroid through the `postal_centroids` table, loaded from GeoNames postal data (CC BY 4.0, attribution required) with `pnpm --filter @plaaka/api postal:load`. No geocoding call is needed. Canadian codes use the forward sortation area (first three characters), which is plenty for "shows within 100 miles".

**Venue map.** The OpenStreetMap embed loads only when the user presses "Show map", so there is no third-party request by default. "Open in Apple Maps / Google Maps / OpenStreetMap" links are always available. For production traffic, consider a commercial tile provider.

**Time zones** come from `@photostructure/tz-lookup` (offline, CC0).

## Decisions needed from the owner
1. **Show data sources:** which organizers or sites to approach for feeds or permission. I can draft the outreach email.
2. **Geocoder:** a licensed provider (e.g. Geocodio, Mapbox, Google; US and Canada coverage matters) or a self-hosted Nominatim.
3. **Footprints:** self-host Overpass or an OSM North America extract (recommended), or launch with 0.25-mile circles only.
4. **GeoNames postal data:** OK to load it (CC BY 4.0, with "GeoNames" credited in the app)? This needs `download.geonames.org` allowed, or the files supplied.
