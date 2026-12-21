# Timezone Data – Provenance & Maintenance

## What is `timezones-complete.json`?

A curated, pre-processed list of ~2 460 cities with their IANA timezone identifier,
country, approximate coordinates, and a DST-observance flag.  It is consumed
directly by the browser at runtime (no build step needed) and is designed to be
kept under source control so the app remains fully self-contained.

The DST flag in this city file is retained as source metadata but is not used
to decide offsets or DST state at runtime. Those decisions come from the
separately generated, pinned IANA rule file described in
[docs/TIMEZONE_RULES.md](../docs/TIMEZONE_RULES.md).

---

## Canonical sources

| Source | Used for | URL |
|--------|----------|-----|
| **IANA Time Zone Database** (tzdb) | Authoritative timezone identifiers | https://www.iana.org/time-zones |
| **Unicode CLDR** | Locale-aware timezone names, country–timezone mapping | https://cldr.unicode.org/ |
| **GeoNames** (cities500 / cities1000) | City names, country codes, lat/lon | https://www.geonames.org/export/ |
| **`@vvo/tzdata`** / `countries-and-timezones` npm packages | Pre-joined city-to-IANA mapping | https://github.com/vvo/tzdata |
| **Natural Earth 1:110m Land** | Optional world land outlines (not time-zone boundaries) | https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/ |

> **Do not use ad-hoc gists as a source of truth.**  Any gist-derived data should
> be traced back to one of the canonical sources above before merging.

The Natural Earth land source is pinned to commit
`ca96624a56bd078437bca8184e78163e5039ad19` and kept at
[data/natural-earth-110m/ne_110m_land.geojson](natural-earth-110m/ne_110m_land.geojson).
It is public domain under the
[Natural Earth Terms of Use](https://www.naturalearthdata.com/about/terms-of-use/).
See [docs/WORLD_MAP.md](../docs/WORLD_MAP.md) for its checksum, projection,
generator, and size record. It contains land outlines only: it has no
time-zone or political boundaries.

---

## Why we keep a local copy

- **Performance**: one static JSON fetch; no third-party API call at runtime.
- **Privacy**: no user city/location data is sent to external services.
- **Offline / GitHub Pages**: the tool works from a local clone without internet.
- **Auditability**: the committed file is the single source of truth; diffs are
  visible in pull requests.

---

## When to update

The IANA tzdb releases roughly 3–5 times per year (more often when governments
announce rule changes).  The most common triggers for a required update are:

- A country changes its UTC offset or DST rules.
- A new timezone identifier is added or an existing one is deprecated/merged.
- A significant set of new cities needs to be included.

Check for new tzdb releases at: https://www.iana.org/time-zones  
The current release series is announced on the `tz-announce` mailing list.

---

## How to regenerate the data file

A suggested pipeline using freely available tools:

```sh
# 1. Install dependencies (Node.js ≥ 18)
npm install --save-dev @vvo/tzdata geonames-country-timezone

# 2. Run the generation script (to be added at data/generate.mjs)
node data/generate.mjs

# 3. Validate output
python3 -c "import json; d=json.load(open('data/timezones-complete.json')); print(len(d), 'entries')"

# 4. Update metadata.json (geography date and entry count)
node -e "
  const meta = require('./data/metadata.json');
  meta.geographyGeneratedAt = new Date().toISOString();
  meta.entryCount = JSON.parse(require('fs').readFileSync('data/timezones-complete.json','utf8')).length;
  require('fs').writeFileSync('data/metadata.json', JSON.stringify(meta, null, 2) + '\n');
"

# 5. Commit both files together
git add data/timezones-complete.json data/metadata.json
git commit -m "data: update city geography and metadata"
```

---

## Validation checklist (before merging a data update)

- [ ] `timezones-complete.json` is a valid JSON array.
- [ ] Every entry has `city`, `tz`, `countryCode`, `lat`, `lon`, `observesDst`.
- [ ] Every `tz` value and alias has a matching pinned rule identifier; run
      `npm run test:unit`.
- [ ] `data/metadata.json` geography fields have been updated and the pinned
      rule metadata still matches it.
- [ ] No duplicate slugs or display labels exist; run `npm run test:data`.
- [ ] The app loads correctly in a local browser test.

---

## `metadata.json` fields

| Field | Description |
|-------|-------------|
| `geographyGeneratedAt` | City-geography generation date; currently unknown |
| `tzdbVersion` | Pinned IANA release used for the compiled runtime rules (`2026f`) |
| `tzdbReleaseDate` / `tzdbReleaseCommit` | IANA release date and upstream commit |
| `rulesDataFile` / `rulesGenerator` | Generated runtime rule file and its build script |
| `rulesSupportedFrom` / `rulesSupportedTo` | Inclusive/exclusive UTC support bounds |
| `rulesSourceUrls` / `rulesSourceSha512` | Pinned source archives and checksums |
| `sourceUrls` | Array of canonical URLs the data was derived from |
| `entryCount` | Number of entries in `timezones-complete.json` |
| `notes` | Free-text notes about the data generation |

---

## Time-zone rule data

The runtime offset and DST transitions live in
[src/timezone-rules-data.js](../src/timezone-rules-data.js), generated by
[scripts/build-timezone-rules.mjs](../scripts/build-timezone-rules.mjs) from
the pinned IANA 2026f `tzdata` and `tzcode` archives named in
[data/tzdb-release.json](tzdb-release.json). The build verifies the
SHA-512 checksums, compiles with the matching pinned `zic`, records transitions
for 1970 through 2100 UTC, and includes backward-compatible aliases. See
[docs/TIMEZONE_RULES.md](../docs/TIMEZONE_RULES.md) for the checksums, API,
size, provenance, update steps, and validation commands, and
[docs/TZDB_RELEASE_AUTOMATION.md](../docs/TZDB_RELEASE_AUTOMATION.md) for the
weekly/manual release check and rollback.

---

## Long-term roadmap for data tooling

1. Add `data/generate.mjs` – a reproducible Node.js script that fetches from
   GeoNames and `@vvo/tzdata`, merges them, and writes the JSON + metadata.
2. Add `data/validate.mjs` – checks IANA validity, slug uniqueness, and field
   completeness.
3. Consider shipping both a full (~2 500-city) file and a "lite" (~400-city
   capitals-only) file for environments where bundle size matters.

The weekly IANA tzdb check is implemented in
[.github/workflows/tzdb-release-check.yml](../.github/workflows/tzdb-release-check.yml);
geography and map refresh automation remain separate future work.
