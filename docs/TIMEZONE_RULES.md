# Bundled time-zone rules

The app does not use the browser's `Intl` offset or formatting data for
time-zone calculations. It bundles transitions compiled from a pinned IANA
release so that a browser with older time-zone data cannot silently change a
meeting time.

## Current data

| Field | Value |
|---|---|
| IANA release | 2026f (released 2026-10-27) |
| Source commit | `a6cb1a1cebcc96269a02b25323c1a9424e3349a8` |
| Supported instants | 1970-01-01 00:00 UTC inclusive through 2101-01-01 00:00 UTC exclusive |
| Zone identifiers | 599, including aliases and `backzone` historical zones |
| Distinct timelines | 346 |
| Transitions | 31,602 |
| Generated file | [src/timezone-rules-data.js](../src/timezone-rules-data.js) |
| Size | 676,013 bytes raw; 95,140 bytes gzip; 31,055 bytes Brotli (Node zlib defaults) |
| Runtime module | [src/timezone-rules.js](../src/timezone-rules.js) |

The city list remains separate: `data/timezones-complete.json` supplies
geography and city labels, while the generated rules supply dated offsets and
DST state. Its legacy `observesDst` field is not used at runtime.

## Provenance and checksums

The machine-readable pin is [data/tzdb-release.json](../data/tzdb-release.json).
It records the release, date, source commit, archive URLs and checksums; the
generator reads it instead of carrying release constants in code. The table
above is the reviewed snapshot for that pin. The generator downloads the
official IANA files and verifies these SHA-512 digests before use:

- `tzdata2026f.tar.gz`: `26189803c8b3e903dcc467404e2feefb7d190cb1870249a23577ce31e9dcbf187e4704e0b45c8d1366d1c501bb5b53a2e80f8e2828b2163be15e532f6acab52d`
- `tzcode2026f.tar.gz`: `eefcea60c37857214e1eba768d1bbd096de2a8f5afc9a776555552922cc174b32892d7442097b699b77efcba4d85649ed7d13e752ffdbcaad1050749c6c7b5aa`

The values match the IANA `tz-announce` release message for 2026f. The tzdata
release is public domain; tzcode is public domain except for a few
BSD-3-Clause-derived formatting files identified in its `LICENSE`. The releases
are build-time inputs only: no network request for rules is made by the app.
Downloaded archives and the compiled TZif tree live under `.cache/tzdb-2026f/`
and are not committed. Only the generated transition data is shipped.

The generator builds the pinned `zic`/`zdump` tools from `tzcode2026f`, runs
`zic -b slim` over the 2026f data files (including `backward` aliases and the
`backzone` zones such as `Asia/Hanoi`), and
reads each distinct compiled timeline with `zdump -i -c 1970,2101` by absolute
TZif path (not via the host's time-zone database). The generated file records
the release, release date, source commit and checksums as exported
`RULE_METADATA`.

## Regenerate and validate

Regeneration needs Node.js 22.22+, `tar`, `make`, and a C compiler. The
automated release update also needs `git`, `gpg`, and Python 3 for the
independent fixture regeneration:

```sh
npm run tz:build
npm run test:unit
npm run test:timezone
npm run test:data
```

`tz:build` fails on a download/checksum mismatch, a compiler-version mismatch,
a malformed interval, or a transition outside the supported range. The output
is deterministic for the pinned inputs and compiler release. Do not edit
generated rules, release constants, or fixture expectations by hand. The
weekly/manual release workflow or `scripts/update-tzdb-release.mjs` updates the
manifest, regenerates the rules and independent fixture, and updates
[data/metadata.json](../data/metadata.json) together. See
[TZDB_RELEASE_AUTOMATION.md](TZDB_RELEASE_AUTOMATION.md) for the schedule,
verification, permissions, commands, and rollback.

Expected values for the fixtures are not produced by the JavaScript engine
under test. They are independently recorded from the pinned build with Python
`zoneinfo` in
[tests/fixtures/timezone-rules.json](../tests/fixtures/timezone-rules.json).
The unit tests cover all listed fixture instants and transitions, aliases,
non-minute offsets, no-rollback checks, boundary errors and metadata counts.
Playwright runs the fixture matrix in Chromium, Firefox, WebKit, and the two
mobile profiles, and checks that simulating broken native `Intl` formatting
does not change the displayed results.
The CI static job runs `npm run tz:verify`, which rebuilds from the checksummed
archives and fails if the committed generated file would change.

## Runtime API

[src/timezone-rules.js](../src/timezone-rules.js) exports:

- `offsetAt(instantMs, zoneId)` — UTC offset in **seconds** (positive east of
  UTC).
- `localPartsAt(instantMs, zoneId)` — local calendar fields, offset seconds and
  DST state.
- `transitionsBetween(zoneId, startMs, endMs)` — transitions in the half-open
  interval `[startMs, endMs)`, with the offset and DST state after each one.
- `isDstAt(instantMs, zoneId)`, `hasZone(zoneId)`, `getRuleMetadata()` and
  `SUPPORTED_FROM_MS` / `SUPPORTED_TO_MS`.

Instants outside the supported interval, unknown zone IDs, and invalid range
bounds throw a `TimezoneRuleError` with a stable `code`. The app catches that
error in suggestion rendering, shows it through the existing alert region,
clears stale results, and does not silently substitute browser rules.

`isDst` follows the IANA tzdb `isdst` state. This includes negative-DST
regions (for example Ireland's winter and Morocco's Ramadan windows), where the
DST flag can be true while the numeric offset is lower; the displayed UTC offset
and IANA identifier remain the primary source of truth.

The app uses the same rules for displayed offsets and DST state, wall-time
conversion helpers, candidate scoring, transition warnings, and Markdown.
`Intl.DateTimeFormat().resolvedOptions().timeZone` remains only for the
visible, overrideable initial timezone suggestion. A browser's formatting
data is not used to calculate an offset.

## City mapping coverage

The 476 distinct primary/alias identifiers referenced by the 2,460 city
records all exist in the 599 compiled identifiers (327 distinct primary city
zone IDs). Alias lookup uses the city file's `identifiers` list, so a browser
returning `Asia/Calcutta` or `Asia/Katmandu` still finds its representative
city and does not add a duplicate when the optional time is toggled.

No city records were added in this rules PR: the proposed Inuvik, Rainy River,
and eastern-BC examples need independently verified coordinates as well as
zone mapping, and all current city mappings were kept unchanged. The compiled
rules already cover their IANA identifiers, so adding verified city records is
an independent data follow-up.

## Update limits

The supported interval is deliberately bounded to a documented modern
meeting-planning range. A future date outside it must prompt an update rather
than fall back to the browser. A new IANA release requires regeneration,
independent fixture updates, a data review, and the checks in this repository.
The weekly and manual release check runs the reviewed update process and opens
one PR per release for maintainer review; it does not auto-merge or deploy.

## Meeting date and wall-time resolution

[src/meeting-time.js](../src/meeting-time.js) turns a local date/time in the
visible reference IANA zone into UTC instants. It does not guess an offset from
one approximate UTC timestamp. Instead it collects the possible offsets around
that wall time from the dated transitions and accepts only instants whose
local calendar fields round-trip exactly.

The result is one of:

- `valid` — one matching UTC instant and offset;
- `ambiguous` — both repeated-clock occurrences, sorted earlier first;
- `nonexistent` — a clock-forward gap (or a skipped local calendar date); or
- `out-of-range` — outside the pinned rule range.

The app retains a nonexistent input and explains the gap. For an ambiguous
time it shows both UTC instants and offsets as radio choices and generates no
proposed option until one is chosen. Automatic candidates still render in
both cases. Invalid dates and times are reported rather than coerced.

The meeting date is a local calendar date in the reference zone, defaulted to
today there and always visible. The app does not auto-add an organizer city
and does not enable or prefill a proposed time. The optional proposal is
explicit opt-in. Local display details contain the full start/end date and
time plus each offset; UI and Markdown consume the same normalized option
model. Start/end dates cross midnight explicitly instead of using
`(different day)`, and a meeting that crosses a transition shows both offsets.

The meeting search uses these rules for a full-reference-date 15-minute
grid, including both sides of repeated times and exact elapsed-interval
scoring. See [SCORING_MODEL.md](SCORING_MODEL.md).
