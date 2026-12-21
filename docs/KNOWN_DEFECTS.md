# Known defects

This baseline records known failures so follow-up work can reproduce them.
They are not accepted accessibility exceptions or permission to ship
incorrect results. The machine-readable reproductions and linked issues are in
[tests/fixtures/known-defects.json](../tests/fixtures/known-defects.json).

The roadmap is [issue #11](https://github.com/mgifford/timezone-helper/issues/11).
Remove an entry here when its issue is fixed and replace it with an ordinary
regression test.

| Area | Known behavior | Tracking |
|---|---|---|
| Time-zone rules | Browser `Intl` data varies by runtime and the committed dataset has an unknown tzdb version; recent jurisdiction changes may be wrong | [#13](https://github.com/mgifford/timezone-helper/issues/13) |
| Wall-clock conversion | Valid, nonexistent, and repeated times can shift or lose their identity around transitions; date meaning and offsets can disagree | [#14](https://github.com/mgifford/timezone-helper/issues/14) |
| State and links | Date, time, and length are not in shared links or restored with a city hash; zero participants is treated as one; malformed links are silently rewritten | [#15](https://github.com/mgifford/timezone-helper/issues/15) |
| Scoring | Only the start and end hours are checked and the search is limited to 06:00–21:00 UTC | [#16](https://github.com/mgifford/timezone-helper/issues/16) |
| City entry | Valid adds can show a false error; invalid input is cleared; ambiguous bare names silently pick one city | [#4](https://github.com/mgifford/timezone-helper/issues/4) |
| Accessibility | Error association, focus retention, live-region scope, narrow reflow, table semantics, landmarks, and preference handling have known gaps | [#17](https://github.com/mgifford/timezone-helper/issues/17) |
| Comparison | Current results are separate tables and Markdown loses city identity and participant counts | [#1](https://github.com/mgifford/timezone-helper/issues/1) |
| Map | The image and marker overlay use different geometry and may place markers incorrectly | [#5](https://github.com/mgifford/timezone-helper/issues/5) |
| Maintenance | No deterministic tzdb generator or validation pipeline is present; declared data metadata is unknown | [#12](https://github.com/mgifford/timezone-helper/issues/12), [#18](https://github.com/mgifford/timezone-helper/issues/18) |

## Baseline verification

Recorded on 2026-12-20 from `main` at
`537d4e3ca67f456bc86fd84aba270a34a633b9f5` (the then-current GitHub Pages
deployment). The baseline checks pass where expected, and these defects are
intentionally left for their respective issues.
