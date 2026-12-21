# Quality and Accessibility Checks

The repository has a deterministic local test harness and GitHub Actions
workflows for HTML validation, unit/data tests, browser smoke tests,
accessibility-focused axe scans, documentation links, and security checks.
These checks are regression signals, not a claim of WCAG conformance.

## Workflows

[quality-checks.yml](workflows/quality-checks.yml) runs on pushes to `main`,
ordinary pull requests targeting `main`, and manual dispatch:

- **Static, unit and data checks:** `npm ci`, a fresh pinned time-zone rule
  build checked for drift, HTML validation, local Markdown link check, Node
  unit tests, and city-data checks.
- **Browser and accessibility tests:** `npm ci`, Playwright browser
  installation, smoke tests, participant-entry tests, comparison-table tests,
  meeting-state/link tests, scoring tests, pinned time-zone rule tests, and axe
  scans. The job uploads the HTML report, JSON results, traces, screenshots,
  videos, and attached axe artifacts for 14 days even when a test fails.
- **Security checks:** tracked source checks for secret patterns, unsafe
  JavaScript warnings, tracking domains, external-link attributes, and
  mixed-content warnings.
- **Quality report summary:** a compact summary of the three job results.

Workflow action references are pinned to full commit SHAs. The workflow declares
read-only repository permissions and uses `persist-credentials: false`.

[a11y-scan.yml](workflows/a11y-scan.yml) is a separate **manual-only** GitHub
accessibility scanner. It uses a maintainer-provided `GH_TOKEN` because the
default Actions token cannot perform its issue/PR operations. Do not add a
push, pull-request, or schedule trigger without reviewing the action and its
permissions again.

[tzdb-release-check.yml](workflows/tzdb-release-check.yml) runs every Monday at
06:17 UTC and on manual dispatch. Its read-only preparation job verifies the
official IANA sources, signed archives, generated rule data, and independent
fixtures. A separate write job applies the validated patch to a per-release
branch and opens at most one PR; it never merges or deploys. Failure guidance is
written to the workflow summary. See
[docs/TZDB_RELEASE_AUTOMATION.md](../docs/TZDB_RELEASE_AUTOMATION.md).

## Local setup and commands

Use the Node.js version in [.nvmrc](../.nvmrc). The package supports Node.js
22.22 or newer. Install exactly the versions in
[package-lock.json](../package-lock.json):

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run quality:all
```

Individual commands:

| Command | What it checks |
|---|---|
| `npm run validate:html` | All root HTML files using [.htmlvalidate.json](../.htmlvalidate.json) |
| `npm run check:docs` | Relative Markdown links resolve; external URLs are not requested |
| `npm run test:unit` | Pure helper behavior via Node's test runner |
| `npm run test:data` | Dataset counts, fields, coordinates, identifiers, stable labels/slugs, and known-defect inventory |
| `npm run test:e2e` | Initial state, explicit city entry, populated suggestions and Markdown, and local assets |
| `npm run test:participants` | Meeting-first DOM order, explicit add and keyboard flow, ambiguous/invalid city names, 320px reflow, and removal focus |
| `npm run test:comparison` | One comparison table with native headers, 2–3 option cases, cross-date/DST/zero-count rows, Markdown agreement, 320px/200% text, forced-colors labels, and keyboard horizontal scroll |
| `npm run test:map` | Natural Earth shared projection, lazy local land path, marker positions/counts, zero counts, invalid coordinates, map-load fallbacks, 320px/200% text, and map alternatives |
| `npm run test:state` | Versioned link round-trips across browser timezones, legacy defaults, zero counts, state precedence, optional/corrupt/denied storage, copy status, focus, and history navigation |
| `npm run test:scoring` | Full-day quarter-hour candidate coverage, DST handling, burden explanations, disadvantaged-city text, and proposed-time deduplication |
| `npm run test:timezone` | Pinned current fixtures in each browser, stale-`Intl` isolation, range errors, gap/fold resolution, reference-zone dates, and local date/offset output |
| `npm run test:accessibility` | Axe scans in initial, populated light/dark, mobile, city-error, empty, gap/fold, missing-data, clipboard-failure, contrast-more, and forced-colors states; theme preference, reduced-motion, contrast-token, keyboard-journey, and Tab-order checks |
| `npm run tz:verify` | Rebuilds the manifest-pinned rules with the pinned `zic` and fails if the committed generated file differs |
| `npm run tz:check` | Compares the three official IANA release sources with the pinned manifest; no repository writes |
| `npm run map:build` | Rebuilds the generated world land path from the pinned Natural Earth GeoJSON |
| `npm run security:check` | Python tracking/resource checks plus the Node source security scan |
| `npm run quality:all` | All non-security-script failures plus `security:check`; excludes the CI-only reporting wrapper |

Playwright starts [tests/server.mjs](../tests/server.mjs) automatically on
`127.0.0.1:4173`. The server exposes the repository at both `/` and
`/timezone-helper/` so the deployment subpath is exercised. It requires no
separate terminal or background process. To point tests at another server, set
`BASE_URL`; Playwright then does not start its own server.
In that mode the root-mount smoke test is skipped, because an arbitrary server
is only guaranteed to expose the configured app URL, not the origin root.

The test clock is fixed to `2026-07-15T20:00:00Z`, the browser timezone to
`America/Toronto`, and the locale to `en-CA`. Each test gets a fresh browser
context. `npm test` still runs every Playwright test; the numbered commands let
CI and contributors run focused suites.

## Accessibility scan contract

- Scopes: initial page, populated results with date/time/length, light theme,
  dark theme, and the 375×667 mobile baseline.
- Projects: Chromium, Firefox, desktop WebKit, Pixel 5, and iPhone 12 profiles.
- Axe tags: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa`.
- Any returned violation fails the test regardless of axe's impact label.
  There are no blanket rule exclusions.
- Each scan attaches JSON with the URL, project, browser and dependency
  versions, tags, violations, incomplete results, passing rule IDs/counts, and
  inapplicable rules. Selectors, HTML snippets, impact, help links, and tags
  are retained for each violation or incomplete result.
- `incomplete` means axe could not decide; it remains in artifacts for human
  review and is not reported as a pass.
- Scan tests do not treat `passes` as conformance, and a clean scan is not
  evidence that manual barriers are absent.

The automated suite does not cover every state or criterion. See
[ACCESSIBILITY.md](../ACCESSIBILITY.md) for required manual keyboard, screen
reader, zoom, forced-colors, reduced-motion, and preference testing.

## Known limitations and baseline

The suite is a starting baseline, not a finished audit:

- The accessibility scans use one browser engine at a time and do not simulate
  assistive technology speech. Automated keyboard checks do not replace manual
  keyboard and screen-reader testing.
- The mobile axe baseline covers the initial page at 375×667; the participant
  and comparison suites add 320px and 200% text-size reflow checks. Real
  browser zoom and assistive-technology coverage remain manual.
- Axe checks a subset of WCAG and does not decide every requirement.
- Wall-time, date resolution, full-day search, and interval scoring are covered
  by the meeting-time and scoring tests. Work-hour policy configuration and
  recurring-call rotation remain future enhancements.
- The time-zone rule fixtures cover the documented 1970–2100 interval; an
  out-of-range or missing rule source is an error until new data is generated.
- City entry is covered by the explicit-add participant suite.
- Comparison-table semantics and reflow are covered by the comparison suite;
  real screen-reader row/column navigation remains a required manual check.

[docs/KNOWN_DEFECTS.md](../docs/KNOWN_DEFECTS.md) lists the known failures by
tracking issue. [tests/fixtures/known-defects.json](../tests/fixtures/known-defects.json)
contains their reproducible descriptions. Expected-failure assertions and
permanently skipped tests are intentionally not part of the baseline.

## Changing the checks

- Update the relevant fixture and test when changing data or helper behavior.
- Keep time-dependent tests on fixed clocks and zones; do not depend on the
  runner's wall clock, locale, or stored browser state.
- Do not lower axe tag coverage, ignore a rule, or turn a violation into a
  warning to make a pull request pass. Record an exception with scope, evidence,
  owner, and review date instead.
- Do not commit generated reports (`playwright-report/`, `test-results/`, or
  `test-results.json`).
- Re-run `npm run quality:all` before requesting review, then add the
  environment, commands, results, and any manual checks to the pull request.
