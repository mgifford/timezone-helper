# Timezone Data – Provenance & Maintenance

## What is `timezones-complete.json`?

A curated, pre-processed list of ~2 460 cities with their IANA timezone identifier,
country, approximate coordinates, and a DST-observance flag.  It is consumed
directly by the browser at runtime (no build step needed) and is designed to be
kept under source control so the app remains fully self-contained.

---

## Canonical sources

| Source | Used for | URL |
|--------|----------|-----|
| **IANA Time Zone Database** (tzdb) | Authoritative timezone identifiers | https://www.iana.org/time-zones |
| **Unicode CLDR** | Locale-aware timezone names, country–timezone mapping | https://cldr.unicode.org/ |
| **GeoNames** (cities500 / cities1000) | City names, country codes, lat/lon | https://www.geonames.org/export/ |
| **`@vvo/tzdata`** / `countries-and-timezones` npm packages | Pre-joined city-to-IANA mapping | https://github.com/vvo/tzdata |

> **Do not use ad-hoc gists as a source of truth.**  Any gist-derived data should
> be traced back to one of the canonical sources above before merging.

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

# 4. Update metadata.json (version, date, entry count)
node -e "
  const meta = require('./data/metadata.json');
  meta.generatedAt = new Date().toISOString();
  meta.entryCount = JSON.parse(require('fs').readFileSync('data/timezones-complete.json','utf8')).length;
  require('fs').writeFileSync('data/metadata.json', JSON.stringify(meta, null, 2) + '\n');
"

# 5. Commit both files together
git add data/timezones-complete.json data/metadata.json
git commit -m "data: update timezones-complete.json to tzdb <version>"
```

---

## Validation checklist (before merging a data update)

- [ ] `timezones-complete.json` is a valid JSON array.
- [ ] Every entry has `city`, `tz`, `countryCode`, `lat`, `lon`, `observesDst`.
- [ ] Every `tz` value is a valid IANA identifier (test with
      `Intl.DateTimeFormat` in a browser console or Node.js).
- [ ] `data/metadata.json` `tzdbVersion` and `generatedAt` have been updated.
- [ ] No duplicate slugs exist (run `node data/validate.mjs` once that script
      is added).
- [ ] The app loads correctly in a local browser test.

---

## `metadata.json` fields

| Field | Description |
|-------|-------------|
| `tzdbVersion` | The IANA tzdb release this data was compiled against (e.g. `"2025b"`) |
| `generatedAt` | ISO 8601 timestamp of when the file was last generated |
| `sourceUrls` | Array of canonical URLs the data was derived from |
| `entryCount` | Number of entries in `timezones-complete.json` |
| `notes` | Free-text notes about the data generation |

---

## Long-term roadmap for data tooling

1. Add `data/generate.mjs` – a reproducible Node.js script that fetches from
   GeoNames and `@vvo/tzdata`, merges them, and writes the JSON + metadata.
2. Add `data/validate.mjs` – checks IANA validity, slug uniqueness, and field
   completeness.
3. Add a GitHub Actions workflow (e.g. `data-freshness-check.yml`) that runs
   weekly, checks for new tzdb releases, and opens a PR automatically.
4. Consider shipping both a full (~2 500-city) file and a "lite" (~400-city
   capitals-only) file for environments where bundle size matters.
