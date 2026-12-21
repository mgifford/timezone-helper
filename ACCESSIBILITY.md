# Accessibility Commitment

Timezone Helper is an informational meeting-coordination aid, not an
authoritative timekeeping or accessibility-certification source. This document
records the project's accessibility target, current evidence, and gaps. It is
not a conformance claim or an Accessibility Conformance Report.

| Field | Project value |
|---|---|
| Project | Global Meeting Time Helper |
| Repository | <https://github.com/mgifford/timezone-helper> |
| Accessibility owner | Repository maintainers |
| Public contact | [GitHub issues](https://github.com/mgifford/timezone-helper/issues) |
| Private reporting channel | None currently documented |
| Target standard | WCAG 2.2 Level AA |
| Conformance status | Target only; no conformance claim |
| Last reviewed | 2026-12-21 |

## Commitment and scope

Accessibility is a core project requirement. We aim to use native HTML and
browser behavior, make every task keyboard operable, provide perceivable status
messages and clear error recovery, support zoom and narrow viewports, and
respect user display and motion preferences. Automated checks support this
work but cannot establish conformance.

This commitment applies to the static application at
<https://mgifford.github.io/timezone-helper/>, including its HTML, CSS,
JavaScript, city data, generated meeting results, Markdown export, and project
documentation. GitHub, Bluesky, and other linked third-party sites are outside
this project's control. The optional map is a land-outline illustration with a
text city list and the participant table as its structured equivalent; it does
not replace meeting planning or authoritative location data.

## Known gaps and verification limits

The interaction, status, contrast, theme, reduced-motion, and forced-colors
work addresses the automated issues found in the review. No automated WCAG
A/AA violation is currently known in the tested states, but this is not a
conformance claim. These review limits remain:

- actual screen-reader testing has not been performed; the comparison table
  has native captions, row/column headers, and `headers` associations, but
  NVDA/VoiceOver row-and-column navigation still needs human verification;
- real browser zoom, text-spacing overrides, operating-system high-contrast
  mode, and reduced-motion/mobile-device checks beyond browser emulation
  remain manual checks;
- browser, operating-system, and assistive-technology combinations not listed
  in the automated coverage below remain untested.

See [docs/KNOWN_DEFECTS.md](docs/KNOWN_DEFECTS.md) and the linked issues for
open fixes and reproductions.

## Audited contrast tokens

The light/dark token pairs used for text and interactive boundaries were
checked against their adjacent backgrounds. Key ratios:

| Pair | Light | Dark |
|---|---:|---:|
| Primary text on page background | 17.74:1 | 16.30:1 |
| Secondary text on secondary background | 9.86:1 | 11.87:1 |
| Input/control border on page background | 4.83:1 | 3.75:1 |
| Input/control border on secondary background | 4.63:1 | 3.07:1 |
| Link text on page background | 6.70:1 | 9.90:1 |

The automated contrast assertion in the accessibility suite reads the computed
border and background colors in light and dark themes. `prefers-contrast: more`
or `custom` selects stronger token values; `less` has no override that lowers
the baseline contrast.

## Automated coverage

The committed checks are a regression baseline, not a compliance score:

| Check | Command | Coverage and current limit |
|---|---|---|
| HTML validation | `npm run validate:html` | Static HTML syntax and configured WCAG-related HTML rules |
| Unit tests | `npm run test:unit` | Helper functions, pinned-rule fixtures, wall-time/date edge cases, and interval-scoring fixtures; not a complete scheduling test |
| Data tests | `npm run test:data` | Dataset metadata, fields, coordinates, aliases, labels/slugs, and defect inventory |
| Browser smoke | `npm run test:e2e` | Initial state, explicit city entry, populated results, Markdown, and local assets at `/` and `/timezone-helper/` |
| Participant entry | `npm run test:participants` | Meeting-first DOM order, explicit add and keyboard flow, ambiguous/invalid names, 320px reflow, and removal focus |
| Comparison table | `npm run test:comparison` | Native header scope/caption, UTC and local dates/offsets, cross-date and DST cells, zero-count rows, Markdown agreement, 320px/200% text, and forced-colors labels |
| Optional participant map | `npm run test:map` | Shared equirectangular projection, generated land outline, marker positions/counts, lazy disclosure loading, invalid coordinates, failure fallbacks, 320px/200% text, and text city list |
| Meeting state and links | `npm run test:state` | Link round-trips across browser timezones, legacy defaults, zero counts, storage precedence and errors, copy status, focus, and history |
| Meeting scoring | `npm run test:scoring` | Full-day candidate coverage, DST slots, burden/affected-count explanations, disadvantaged-city text, and proposed-time deduplication |
| Time-zone rules and meeting dates | `npm run test:timezone` | Pinned current fixtures, stale-`Intl` isolation, range errors, missing rules, gap/fold resolution, reference-zone dates, and local-date/offset output |
| Accessibility scans and preferences | `npm run test:accessibility` | Axe with WCAG 2.0/2.1/2.2 A/AA tags on initial, populated light/dark, mobile, ambiguous/invalid city, one-city, gap/fold, missing city data, clipboard failure, contrast-more, and forced-colors states; explicit theme selection/system changes, reduced-motion, contrast-token, and keyboard/tab-order checks |
| Documentation links | `npm run check:docs` | Local Markdown link targets |
| Security checks | `npm run security:check` | Secret patterns, tracking domains, unsafe JavaScript warnings, external-resource warnings |

Playwright runs Chromium, Firefox, desktop WebKit, Pixel 5, and iPhone 12
profiles. The default test clock is fixed to `2026-07-15T20:00:00Z` with browser
timezone `America/Toronto`; the pinned-rule suite also uses 2025–2027 fixture
instants. Axe artifacts record rule IDs, targets, impact, incomplete
results, and browser/dependency versions. The attached axe JSON is embedded in
`test-results.json` and the Playwright HTML report; failures may also add
screenshots, videos, and traces under `test-results/`. A passing scan only
means those rules did not detect a violation in those states.

## Required manual checks

Automated tests cover only part of WCAG. Before a user-facing change is
considered done, contributors should perform the checks relevant to the change:

- complete the main task with keyboard only, including add, adjust, remove,
  compare, copy, and reload;
- check focus visibility, focus order, focus after deletion, and no keyboard
  trap;
- test at 200% zoom and at 320 CSS pixels, including populated results;
- test light, dark, forced-colors, reduced-motion, and increased-contrast
  preferences where supported;
- test with NVDA + Firefox/Chrome and VoiceOver + Safari where available;
- use screen-reader table navigation to move through the comparison table's
  column headers and city row headers, and confirm the spoken dates, offsets,
  people counts, classifications, and option summary values;
- test different time zones and dates, including both sides of DST
  transitions; and
- check touch target spacing and mobile viewport behavior on a real device
  where available.

Do not claim a screen reader, device, or disabled-participant test that was not
actually performed. Record what was tested, what was not, and the relevant
browser/OS/assistive-technology versions.

### Verification record (2026-12-21)

| Check | Result |
|---|---|
| Automated axe scans | Passed in Chromium, Firefox, desktop WebKit, mobile Chrome, and mobile Safari for the states listed above |
| Automated keyboard checks | Keyboard-driven full journey, focus retention, explicit Add, deletion focus, and logical Tab order pass in the automated browser environments |
| 320px and 200% text | Automated 320px and 200% text-size checks pass; real browser zoom/text-spacing settings were not manually exercised |
| Theme preferences | System/Light/Dark selection, persisted explicit choices, and system-color changes pass automated checks |
| Reduced motion, contrast-more, forced colors | CSS media emulation checks pass; OS-level settings and Windows High Contrast were not manually tested |
| NVDA + Firefox/Chrome | **Not tested** — requires human verification |
| VoiceOver + Safari/macOS or iOS | **Not tested** — requires human verification |
| Physical mobile device | **Not tested** — Playwright mobile profiles only |

### Deployed-site verification (2026-12-21)

The GitHub Pages deployment for
[`6a5a262`](https://github.com/mgifford/timezone-helper/commit/6a5a2623c624963b258110df1bac54ad4985d78b)
at <https://mgifford.github.io/timezone-helper/> was exercised directly with
the committed Playwright suites on Node 22.23.5 and Playwright 1.66.1:

```sh
BASE_URL=https://mgifford.github.io/timezone-helper \
  npx playwright test tests/smoke.spec.js
# 15 passed, 5 root-mount skips (the Pages deployment is subpath-only)

BASE_URL=https://mgifford.github.io/timezone-helper \
  npm run test:accessibility
# 107 passed, 8 skips (5 root-mount skips plus 3 existing Tab-order skips)
```

The smoke run confirmed the deployed city data, local assets, city entry,
populated options, and Markdown export under the Pages subpath. The
accessibility run confirmed the same automated scans, keyboard journeys,
preference emulation, contrast, reflow, and forced-colors checks passed
against the deployed build. The Pages deployment's latest status for this
commit is `success`.

These are deployed automated checks only. They do not add screen-reader,
operating-system, real-zoom, or physical-device evidence, and the manual
verification rows above remain **not tested**. Closing the roadmap still
requires that human evidence or an explicit review accepting the listed
limitations.

### Manual test record template

Copy this table into the pull request or linked evidence:

| Field | Result |
|---|---|
| Date and tester | |
| Browser, OS, and input method | |
| Assistive technology/version, if used | |
| Viewport, zoom, text size, theme, forced colors, reduced motion | |
| User task and starting state | |
| Steps and observed result | |
| Expected result | |
| Issues found or follow-up links | |
| Not tested / limitations | |

## Reporting a barrier

Report barriers through [GitHub issues](https://github.com/mgifford/timezone-helper/issues).
Describe the task, location/state, what happened, what you expected, and any
relevant browser or assistive-technology details. Do not include passwords,
tokens, or other sensitive data. There is no documented private reporting
channel.

## Data and maintenance

The app does not include analytics or send meeting data to a server. It
keeps the theme preference in browser `localStorage`. Meeting setup is saved
only after the user checks **Remember this setup in this browser**, and the
disclosure explains that it stays on this device. A separate **Clear saved
settings** control removes it. Corrupt or denied storage is handled with
visible feedback and optional persistence never blocks meeting tools.

Review this document when accessibility-relevant UI, tests, or preferences
change, or at least when the roadmap is re-planned. No formal conformance
review date is scheduled. Repository maintainers own updates; corrections and
evidence are welcome through issues and pull requests.
