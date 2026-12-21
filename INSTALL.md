# Installation and Local Setup

This document describes how to run Global Meeting Time Helper locally and
deploy it as a static site on GitHub Pages.

## Requirements

- A current browser with `Intl.DateTimeFormat` time-zone support.
- Node.js 22.22 or newer for the test tooling. CI uses the current Node.js LTS
  from [.nvmrc](.nvmrc).
- Python 3 for the local security check and, optionally, a simple HTTP server.

The automated baseline covers the Playwright Chromium, Firefox, and WebKit
engines at desktop sizes and Pixel 5/iPhone 12 emulation. That matrix is
regression coverage, not a promise of support for every browser.

## Project layout

- [index.html](index.html) – the single-page interface.
- [styles.css](styles.css) – styling.
- [app.js](app.js) – application logic.
- [src/timezone-rules.js](src/timezone-rules.js) – pinned offset/DST-rule API.
- [src/meeting-time.js](src/meeting-time.js) – wall-time resolution,
  reference-date sampling, and normalized meeting display details.
- [src/meeting-scoring.js](src/meeting-scoring.js) – elapsed-interval burden
  scoring, readable labels, aggregation, and ranking tie-breaks.
- [src/meeting-state.js](src/meeting-state.js) – versioned link schema,
  validation, legacy decoding, and optional stored-state normalization.
- [data/timezones-complete.json](data/timezones-complete.json) – city/time-zone
  data with `city`, `tz`, `country`, `countryCode`, `lat`, `lon`,
  `observesDst`, and alias identifiers.
- [data/metadata.json](data/metadata.json) – dataset counts and provenance.
- [tests](tests/) – unit, data, smoke, meeting-state, timezone/meeting-time, and accessibility checks.
- [ACCESSIBILITY.md](ACCESSIBILITY.md) – accessibility target, limitations,
  and manual-test record template.
- [docs/KNOWN_DEFECTS.md](docs/KNOWN_DEFECTS.md) – defects intentionally left
  for their linked follow-up issues.

## Running the app locally

1. Clone the repository and move into it.
2. Start an HTTP server from the repository root. Opening the HTML with
   `file://` will not load the city data.

   ```sh
   python3 -m http.server 8000
   ```

3. Open <http://localhost:8000/>.

The application uses relative URLs and also works at a repository subpath such
as `https://<user>.github.io/timezone-helper/`. The test server serves both
mounts so the Pages path is exercised on every run.

## Running the quality checks

Install the locked toolchain and browser builds:

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run quality:all
```

Individual commands:

```sh
npm run validate:html
npm run security:check
npm run check:docs
npm run test:unit
npm run test:data
npm run test:e2e
npm run test:participants
npm run test:comparison
npm run test:map
npm run test:state
npm run test:scoring
npm run test:timezone
npm run test:accessibility
```

Playwright starts [tests/server.mjs](tests/server.mjs) automatically. It does
not require a separate server process. The smoke suite checks the initial
state, explicit city entry, populated suggestions and Markdown, and local
assets under the subpath. The meeting-state suite checks versioned link
round-trips, legacy defaults, zero counts, storage precedence, denied/corrupt
storage, copy status, focus, and history navigation. The participant suite
checks the meeting-first order, explicit add, ambiguous names, and narrow
reflow. The comparison suite checks the one-table comparison, row/column
header associations, Markdown agreement, and narrow/text reflow. The map
suite covers the map projection, markers, optional load, and fallbacks. The
scoring suite checks
full-day candidate coverage, exact-interval labels, and proposed-time
deduplication. The time-zone suite checks the pinned 2026f fixture matrix,
stale-`Intl` isolation, range errors, and missing-rule data. The
accessibility suite records axe results, browser/dependency versions, and
screenshots/traces in `test-results.json` and `playwright-report/`; failures
may add screenshots, videos, and traces under `test-results/`.

## Updating the data

Offsets and DST state come from pinned, generated IANA rules, not from the city
file's `observesDst` field or the browser's `Intl` data. To regenerate the
rules (requires network, `tar`, `make`, and a C compiler), use
`npm run tz:build` and follow
[docs/TIMEZONE_RULES.md](docs/TIMEZONE_RULES.md). That document records the
release, checksums, bounds, size, API, and update procedure.

City geography is separate. Follow
[data/PROVENANCE.md](data/PROVENANCE.md) and update
[data/metadata.json](data/metadata.json) whenever city entries change. Run
`npm run test:data` after a data change; it checks metadata counts, required
fields, bounded coordinates, aliases, and unique stable city labels/slugs.

## Known limitations

The current timezone/date conversion has known correctness failures around
transition dates and reproducibility. These are tracked in
[issue #11](https://github.com/mgifford/timezone-helper/issues/11). The app is
an informational aid, not an authoritative timekeeping source; verify critical
dates with an official source and read the accessibility limitations in
[ACCESSIBILITY.md](ACCESSIBILITY.md).

## Troubleshooting

- **City autocomplete is empty:** check the browser console and confirm
  `data/timezones-complete.json` is reachable from the page.
- **A proposed time is rejected or repeated:** choose a valid local time in
  the visible reference timezone. Clock-forward gaps are explained without
  changing your input; clock-back folds show both occurrences and require a
  choice.
- **GitHub Pages shows a 404:** confirm Pages is configured to deploy the
  repository root from the default branch.
