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
| Last reviewed | 2026-12-20 |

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
this project's control. The optional map is supplementary and its projection is
known to be faulty; see [issue #5](https://github.com/mgifford/timezone-helper/issues/5).

## Known gaps

The current implementation has known accessibility barriers. They are tracked
principally in [issue #17](https://github.com/mgifford/timezone-helper/issues/17)
and the other issues linked from the [roadmap](https://github.com/mgifford/timezone-helper/issues/11).
Notable gaps include:

- dark-mode native date/time icons and the light-mode input border do not meet
  non-text contrast;
- explicit theme preference states, forced colors, reduced motion, and
  contrast preferences still need review in issue #17;
- some error messages and the reference-timezone selector still need review
  in the broader error-association and form pass in issue #17; and
- screen-reader row/column navigation of the comparison table has native
  header associations but has not yet been verified with an actual screen
  reader.

These are current limitations, not accepted exceptions. See
[docs/KNOWN_DEFECTS.md](docs/KNOWN_DEFECTS.md) and the linked issues for
reproductions.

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
| Meeting state and links | `npm run test:state` | Link round-trips across browser timezones, legacy defaults, zero counts, storage precedence and errors, copy status, focus, and history |
| Meeting scoring | `npm run test:scoring` | Full-day candidate coverage, DST slots, burden/affected-count explanations, disadvantaged-city text, and proposed-time deduplication |
| Time-zone rules and meeting dates | `npm run test:timezone` | Pinned 2026f fixtures, stale-`Intl` isolation, range errors, missing rules, gap/fold resolution, reference-zone dates, and local-date/offset output |
| Accessibility scans | `npm run test:accessibility` | Axe with WCAG 2.0/2.1/2.2 A/AA tags on initial, populated, light, dark, and mobile states |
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
