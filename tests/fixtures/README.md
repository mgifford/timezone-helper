# Test fixtures

Fixtures here are deterministic inputs or documented reproductions. They must
not depend on the user's clock, timezone, locale, network, or stored browser
state.

- `known-defects.json` inventories failures that belong to follow-up issues.
  Each entry names its GitHub issue and gives steps, expected behavior, and the
  observed behavior. This file is not a waiver: when an issue is fixed, move
  the case into an ordinary regression test and remove it from the inventory.

For time-zone cases, record the IANA release and an independent source for
every expected offset or wall time. Do not generate the expected values with
the implementation being tested. The pinned matrix is in
`timezone-rules-2026f.json`; its provenance is documented in
`docs/TIMEZONE_RULES.md`.
