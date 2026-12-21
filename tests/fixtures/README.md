# Test fixtures

Fixtures here are deterministic inputs or documented reproductions. They must
not depend on the user's clock, timezone, locale, network, or stored browser
state.

- `known-defects.json` inventories failures that belong to follow-up issues.
  Each entry names its GitHub issue and gives steps, expected behavior, and the
  observed behavior. This file is not a waiver: when an issue is fixed, move
  the case into an ordinary regression test and remove it from the inventory.
- `tzdb-release/mock-new.json` is an offline, synthetic newer-release input for
  the `check-tzdb-release.mjs --dry-run` tests. It is not an IANA release.

For time-zone cases, record the IANA release and an independent source for
every expected offset or wall time. Do not generate the expected values with
the implementation being tested. The pinned matrix is in
`timezone-rules.json`; its provenance is documented in
`docs/TIMEZONE_RULES.md`. Its values are regenerated from the compiled TZif
tree with Python `zoneinfo` by `scripts/build-tzdb-fixtures.py`; they are never
derived from `src/timezone-rules.js`.
