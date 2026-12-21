# Meeting search and burden model

The default policy is implemented in
[src/meeting-scoring.js](../src/meeting-scoring.js). It is a stated,
informational default for this tool, not a universal norm.

## Local clock bands

Each minute of the meeting interval is classified from the participant
city's local clock:

| Local time | Category | Burden points per minute |
|---|---|---:|
| 09:00–17:00 | good | 0 |
| 07:00–09:00 or 17:00–21:00 | ok | 1 |
| 05:00–07:00 or 21:00–23:00 | poor | 3 |
| 23:00–05:00 | terrible | 6 |

The same `classifyHour`/category table drives both the numeric score and the
readable labels and breakdown. A meeting is not scored by its start and end
hours alone. The elapsed interval is split at local clock-hour boundaries and
at actual IANA offset transitions, then the minutes in each band are summed.
This handles half- and quarter-hour offsets, midnight, and DST gaps/folds
without inventing skipped or repeated wall times.

Examples:

- 16:00–17:00 is 60 good minutes and has burden 0.
- 16:00–17:30 is 60 good + 30 ok minutes, has burden 30, and is labelled
  “30 min outside 09:00–17:00”.
- 23:30–00:30 is 60 terrible minutes (both the 23:xx and 00:xx portions), with
  burden 360.

The UI and Markdown show the per-city label, minute breakdown, burden per
person, participant count, and weighted contribution.

## Aggregation

For a city with `people > 0`:

- **Individual burden** = sum(minutes × band weight) for one person.
- **Weighted burden** = individual burden × `people`.
- **Total weighted burden** = sum of weighted burden for all active cities.
- **Worst individual burden** = largest individual burden among active cities.
- **Participants affected** = sum of participant counts in cities with any
  minute outside 09:00–17:00.

Counts of zero are excluded from scoring, affected counts, and the map. They
remain visible in the participant table, the comparison table (marked
“not scored”), and links; their zero weight does not change totals.

Every option names the cities with outside-working-hours time, sorted by
individual burden, and the tied cities at the worst individual burden. The
text is sufficient to understand the recommendation; badge colors are only
supplementary.

## Candidate search and ranking

The search enumerates the **entire reference-zone calendar date** at local
00:00, 00:15, … 23:45 (96 grid positions). For each position it resolves the
local wall time through the pinned timezone rules:

- a valid start contributes one UTC instant;
- an ambiguous (repeated) local time contributes both UTC instants;
- a nonexistent (gap) local time contributes none;
- candidates whose meeting would end outside the supported rule range are
  excluded.

Candidates are deduplicated by UTC instant, so repeated local labels are never
counted twice. Automatic candidates do not depend on the proposed time's
minute.

Candidates are ranked by:

1. lowest total weighted burden;
2. lowest worst individual burden;
3. earliest UTC start.

The first two become Option A and Option B. A valid proposed time is appended
as the organizer option unless its UTC instant already is one of those two; in
that case the existing option is marked as the organizer's chosen time and no
duplicate is added.

The policy is versioned as `minute-burden-v1`. New v2 links and saved states
record `scoring=minute-burden-v1`; links from before this policy was recorded
still load with a visible warning and are recalculated with the current
policy. The `rules` release is reported separately.

The former heuristic searched only 06:00–21:00 local, scored only the start and
end hours, and summed categories rather than elapsed minutes. It therefore
missed many full-day possibilities and could mislabel partial-hour meetings.
For example, for Paris (2 people), Toronto (2), and Vancouver (1) on
2026-07-15 at 60 minutes, the old endpoint heuristic tied 13:00Z and 14:00Z
and listed 13:00Z first. The complete-interval model ranks 14:00Z first
(60 weighted burden, only Vancouver affected), because at 13:00Z Vancouver's
06:00–07:00 hour is entirely in the less-convenient band.

## Explicit limitations

- The work-hour policy is fixed. Per-region working hours and rotating
  recurring calls are future work.
- Candidate starts use the 15-minute grid; arbitrary minute starts are not
  searched. A proposed time may be off-grid and is retained separately.
- A meeting near the end of the supported 1970–2100 range is excluded when it
  would finish outside the range.
- This is an informational scheduling aid, not an authority on individual
  work arrangements. Review the per-city breakdown before sending a poll.

The deterministic unit cases are in
[tests/unit/meeting-scoring.test.mjs](../tests/unit/meeting-scoring.test.mjs);
browser coverage of candidate coverage, labels, and proposed-time deduplication
is in [tests/scoring.spec.js](../tests/scoring.spec.js) and
[tests/meeting-time.spec.js](../tests/meeting-time.spec.js).
