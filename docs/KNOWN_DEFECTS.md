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
| Map | The image and marker overlay use different geometry and may place markers incorrectly | [#5](https://github.com/mgifford/timezone-helper/issues/5) |
| Maintenance | Weekly IANA release monitoring and automated update PRs are not implemented | [#18](https://github.com/mgifford/timezone-helper/issues/18) |

The automated accessibility review for issue #17 is covered by the regression
suite, but real screen-reader, zoom, operating-system preference, and mobile
device verification is still required. The explicit untested matrix is
recorded in [ACCESSIBILITY.md](../ACCESSIBILITY.md).

## Baseline verification

Recorded on 2026-12-20 from `main` at
`537d4e3ca67f456bc86fd84aba270a34a633b9f5` (the then-current GitHub Pages
deployment). The baseline checks pass where expected, and these defects are
intentionally left for their respective issues.
