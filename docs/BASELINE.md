# Reproducible baseline (issue #12)

Captured on 2026-12-20 for the Phase 0 work in
[issue #12](https://github.com/mgifford/timezone-helper/issues/12). The
application-code baseline was `main` at
`537d4e3ca67f456bc86fd84aba270a34a633b9f5`; GitHub Pages was serving that same
commit. This document records the test/tooling baseline, not a claim that the
application's time conversion is correct. It is a point-in-time record from
before issues #13 and #14 changed the app and test counts.

## Environment

- macOS 27.3, arm64 (local verification environment)
- Node.js v22.23.5 and npm 10.9.9 (local)
- Python 3.14.5
- Playwright 1.66.1 / Chromium 161.0.8219.4 / Firefox 162.0.1 / WebKit 27.2
- axe-core 4.14.1 and @axe-core/playwright 4.14.1
- html-validate 11.30.0
- CI Node.js version: the current LTS from `.nvmrc` (26 at the time of review;
  the Node.js release index listed v26.15.1 as the latest LTS)

The local verification environment blocked Firefox's OS content sandbox
(`sandbox_init() failed: Operation not permitted`). The local Firefox runs
therefore used `MOZ_DISABLE_CONTENT_SANDBOX=1`; this is an environment
workaround only and is not configured in the repository or CI.

## Before the baseline work

At `537d4e3`, the existing installed dependency ranges resolved the same
Playwright/axe versions above and html-validate 8.29.1. `npm run quality:all`
ran HTML validation, the Python security check, and the Playwright suite:
30 tests passed. The suite exercised one page in three browser projects and
did not populate meeting results, so it did not protect the main workflow.

Existing repository metadata/configuration at that commit:

- `package.json` declared MIT while the root `LICENSE` is GNU AGPL v3.
- There was no lockfile and CI used `npm install --save-dev` with floating
  ranges.
- Tests covered Chromium and mobile emulation, not desktop Firefox or WebKit.
- The local HTTP server was started manually; Playwright's `webServer` was
  disabled.
- `.DS_Store` was tracked.
- An Open Graph/Twitter image URL pointed to a file that did not exist.
- Documentation referred to `data/timezones-filtered.json`, which is not the
  runtime data file, and described an older hard-coded DST policy.

## After the baseline work

The local verification command was:

```sh
npm ci
MOZ_DISABLE_CONTENT_SANDBOX=1 npm run quality:all
```

Result: HTML validation passed; the Python and Node security checks passed
with 7 warnings for existing `innerHTML` assignments and external-anchor `rel`
attributes; **38 local Markdown links checked, 0 broken**; **4 unit tests
passed**; **4 data tests passed**; **20 smoke tests passed** across five
browser projects; **50 accessibility tests passed** across five browser
projects. `npm audit` reported **0 vulnerabilities**.

The new checks use a fixed clock (`2026-07-15T20:00:00Z`), timezone
`America/Toronto`, and locale `en-CA`. Each scan writes an axe JSON artifact
with browser/dependency versions, rule IDs, selectors, impact, `incomplete`
results, and pass/inapplicable summaries. The report, traces, screenshots, and
attachments are uploaded by the browser CI job.

## Known limitations recorded, not fixed here

Issue #12 is a baseline change and intentionally does not correct scheduling
logic, participant state, or the accessibility redesign. Reproducible entries
are in [tests/fixtures/known-defects.json](../tests/fixtures/known-defects.json);
their owners and next steps are listed in [KNOWN_DEFECTS.md](KNOWN_DEFECTS.md)
and the roadmap at [issue #11](https://github.com/mgifford/timezone-helper/issues/11).

Follow-up work should add a failing regression test to the relevant issue's
PR, then remove that entry from the known-defect inventory. No expected-failure
assertions or skipped tests were added to make the baseline green.
