# Meeting state and share links

[src/meeting-state.js](../src/meeting-state.js) is the pure schema, validation,
serialization, and parsing layer for meeting state. The app builds the same
state from its inputs, uses it for calculations, and writes it to share links
and optional local storage.

## Version 2 link format

The current link format is a versioned URL fragment:

```text
#/v2/?zone=America%2FToronto&date=2026-07-15&minutes=90&time=19%3A00&fold=earlier&scoring=minute-burden-v1&cities=paris_fr%3A1%2Cottawa_ca%3A0&rules=2026f
```

`URLSearchParams` serializes the query deterministically. The fields are:

| Field | Meaning |
|---|---|
| `zone` | Required IANA identifier from the bundled rules, including aliases. |
| `date` | Required `YYYY-MM-DD` calendar date in the reference zone. |
| `minutes` | Required meeting length: 30, 45, 60, 90, or 120. |
| `time` | Optional proposed local wall time in `HH:MM` form, interpreted in `zone`. |
| `fold` | Optional `earlier` or `later`; it is valid only when `time` is a repeated (ambiguous) local time. |
| `scoring` | Scoring policy version, currently `minute-burden-v1`. Current links include it. Older v2 links without it still load with a visible notice and use the current policy. |
| `cities` | Required comma-separated `slug:count` entries, including for count 1 and count 0. Counts are integers from 0 to 999. |
| `rules` | Required IANA rules release used to create the link, for example `2026f`. |

The city order is the app's east-to-west order. Unknown query parameters,
duplicate keys, invalid values, duplicate cities, and unknown city identifiers
reject the link as a whole with a visible explanation. A rejection does not
fall back to unrelated locally saved settings.

Zero is an explicit participant count. Zero-count cities remain in the
participant table and in links, but they contribute no scoring weight and are
not drawn or weighted by the map. If no city has a positive count, the results
area says so instead of presenting misleading suggestions.

When the link's `rules` release differs from the bundled release, the state is
loaded but results are recalculated with the bundled rules. A visible status
message names both releases and asks the reader to review changed dates or
offsets. The Markdown export states the rule version it was generated with.

The `scoring` policy is compared in the same way. A different or unrecorded
policy produces a visible notice; results always use the documented policy in
[SCORING_MODEL.md](SCORING_MODEL.md). New links and saved states record
`minute-burden-v1`.

## Defaults and precedence

The order is:

1. A valid shared link in `window.location.hash`.
2. Otherwise, a valid meeting state explicitly saved by the user.
3. Otherwise, safe defaults: detected browser timezone where available (rather
   than a guessed city), today's date in that timezone, 60 minutes, no proposed
   time, and no participants.

An invalid shared link uses the defaults and shows an error; it does not let
local data override it. A shared link is loaded from its complete state, so
opening it in a clean context with a different browser timezone reproduces the
same options. No organizer city or proposed time is invented.

## Legacy city-only links

Older links such as
`#/utc/auckland_nz/tokyo_jp:7/paris_fr/calgary_ca:2/ottawa_ca` are still
decoded. The old `/utc/` prefix was never an actual reference-zone setting, so
it is not reused as one.

Legacy links never contained the reference timezone choice, date, meeting
length, proposed time, fold occurrence, rules version, or scoring policy
version. They load with these explicit defaults:

- the currently detected browser timezone (editable; UTC if unsupported),
- today's date in that timezone,
- 60 minutes,
- no proposed time, and
- the bundled rules version and scoring policy version, with a visible warning
  that the state was recalculated.

The app says which settings were missing and which values were applied. Bad
legacy counts, duplicate cities, and unknown city IDs are skipped with a
visible message. Changing the setup or copying a link writes the new v2
format; old links are not required to identify their original creation date.

## Saving in this browser

Meeting persistence is opt-in. The `Remember this setup in this browser`
checkbox must be on before any meeting state is written to localStorage. The
stored key is `global-meeting-helper-v2` and contains the same normalized state
object as the link (including `version`, `ruleVersion`, and
`scoringPolicy`). Older
`global-meeting-helper-v1` auto-saved data is not restored without that
permission; an explicit notice explains that saving is now opt-in.

The checkbox and the `Clear saved settings` button remove the saved state.
Denied storage, corrupt JSON, invalid saved state, and unknown/duplicate city
entries are handled without breaking the page and produce visible feedback.
Theme preference remains separately stored in the same browser. The stored
value is `system`, `light`, or `dark`; `system` follows the operating-system
color scheme, and older stored `light`/`dark` choices remain explicit.

## Updates and navigation

Parameter edits, participant counts, and fold choices use
`history.replaceState` so internal changes do not fire `hashchange` loops or
add a history entry for every edit. Count changes update the count and results
in place without rebuilding the participant rows, preserving focus. Changes to
the date, time, or reference zone refresh the table's time-dependent labels.
Hash navigation, links, and browser back/forward are read through
`hashchange`, which fully reapplies the state.

Count buttons keep focus on the button that was used. Removing a row moves
focus to the next (or previous) row's Remove button, or to the city field when
the last row is removed. `Copy meeting link` copies the current absolute URL
and reports success or failure; `Copy Markdown` reports its own status. Neither
requires clipboard permission: a manual fallback is described when automatic
copying fails.

## Public state, not personal data

The state contains no names, email addresses, or other personal data. It holds
only the visible meeting settings, public city identifiers, integer counts,
and the rules release. All processing stays in the browser; there is no
backend or analytics request.
