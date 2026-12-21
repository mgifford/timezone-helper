# Global Meeting Time Helper

A static, single-page tool to help schedule meetings across multiple time zones and generate GitHub-friendly poll text.

You can host it directly on GitHub Pages. There is no backend: everything runs in the browser.

---

## What it does

- Lets you pick cities from a precomputed list (`data/timezones-complete.json`) via autocomplete.
- Groups people by time zone (multiple cities can share a zone).
- Lets you assign a **weight** (number of people) to each time zone.
- Suggests **meeting times** that minimise pain across participants, taking into account:
  - Typical “working hours” vs early/late/night hours.
  - The number of people in each time zone.
- Suggests an optional **organizer’s chosen time** in the selected reference timezone.
- Generates **Markdown** suitable for a GitHub issue comment:
  - Two automatically chosen options.
  - An optional user-proposed local time as a third option.
  - Both **24-hour** and **12-hour** formats for each city.
  - Explicit **Daylight Savings** information and warnings.

---

## Data model

### Cities / time zones

Runtime data is loaded from:

- `data/timezones-complete.json`

Each entry looks like:

```json
{
  "city": "Ottawa",
  "tz": "America/Toronto",
  "country": "Canada",
  "countryCode": "CA",
  "lat": 45.4215,
  "lon": -75.6972,
  "observesDst": true
}
```

The app normalises this to an internal structure:

- `slug`: URL slug (e.g. `ottawa_ca`)
- `name`: city name (`"Ottawa"`)
- `country`: country code or name (`"CA"`)
- `tz`: IANA time zone (`"America/Toronto"`)
- `identifiers`: IANA aliases that resolve to this primary zone
- `lat`, `lon`: approximate coordinates
- `people`: integer, default 1

The source file's `observesDst` field is retained as metadata but is not used
to decide runtime offsets or DST state.

Cities with the same `tz` show the same local clock but remain separate participant rows. Scoring uses each selected city's own participant count; it doesn't merge same-zone rows or claim they are one unique time zone.

### Data provenance and freshness

See [`data/PROVENANCE.md`](data/PROVENANCE.md) for:

- Canonical sources (IANA tzdb, GeoNames, CLDR).
- When and how to update the data.
- Validation checklist before merging a data update.

Machine-readable metadata is in [`data/metadata.json`](data/metadata.json).  
Always update both files together when regenerating the city list.

---

## URL format

State is encoded in the URL hash so you can paste links into GitHub issues or chats.

Example:

```text
#/v2/?zone=America%2FToronto&date=2026-07-15&minutes=90&time=19%3A00&scoring=minute-burden-v1&cities=paris_fr%3A1%2Cottawa_ca%3A0&rules=2026f
```

The `#/v2/?` link carries the reference IANA timezone, reference date, meeting
length, optional proposed local time and fold occurrence, participant city
identifiers with explicit counts (including zero), the scoring policy version,
and the rules release.
Participant identifiers are public city slugs, never names or other personal
data. A link from a different rules release loads with a visible warning and
is recalculated with the bundled rules.

Invalid v2 links are rejected as a whole with an explanation. The full schema,
validation rules, legacy defaults, and storage precedence are documented in
[docs/MEETING_STATE.md](docs/MEETING_STATE.md). Old `#/utc/...` city-only links
still load, but clearly identify the settings they never contained rather than
pretending those settings were encoded.

Use **Copy meeting link** for the current absolute URL. As you edit the
meeting, the address bar is updated with `history.replaceState` so sharing
does not require a clipboard API.

---

## UI and behaviour

The four main sections follow the meeting workflow in DOM order: meeting
details, participants, suggested times, and share options.

### 1. Meeting details

- **Reference timezone**
  - A visible IANA timezone selector, defaulting to the detected browser zone
    when the bundled rules know it.
  - The meeting date and any proposed local time are interpreted in this zone,
    never as an implicit UTC date.

- **Meeting date**
  - A required calendar date in the reference timezone, prefilled with today’s
    date in that zone.
  - Clearing it shows a clear validation message instead of silently choosing
    an illustrative date.

- **Add a proposed time**
  - Unchecked by default, with no time prefilled and no participant auto-added.
  - When checked, enter a local time in the reference timezone. A valid time
    becomes the optional proposed (organizer) option.
  - A nonexistent time (a clock-forward gap) is retained and explained; the
    automatic options still appear.
  - A repeated time (a clock-back fold) shows the earlier and later occurrences
    with their UTC instants and offsets. You must choose one before a proposed
    option is generated.

- **Length (minutes)**  
  - Simple select or number input.
  - Used to compute end times and scoring.

The app uses locally bundled IANA 2026f transitions for offsets and DST state;
it does not trust the browser's time-zone offset data. Date/time resolution is
pure and deterministic in [src/meeting-time.js](src/meeting-time.js).

### 2. Participants

- Search the datalist and choose **Add city** or press Enter to add an exact
  city. Typing, leaving the field, or selecting a suggestion does not add it.
- A unique bare city name such as `Paris` works; an ambiguous name such as
  `Barcelona` stays in the field and lists the matches with their country code
  and IANA zone. Use a specific value such as `Barcelona, ES` or
  `Hamilton, New Zealand`. Unknown and duplicate entries stay editable with a
  visible explanation.
- On a fresh visit the app does **not** add a participant. It uses the browser
  timezone only as the visible reference-zone default and never infers a city.
- Rows are selected cities, not unique time zones; cities that share a time
  zone remain separate rows with their own counts.
- Each row shows the IANA timezone and date-specific offset, city, country,
  DST at the reference time, and participant count. Zero counts remain in the
  link and table but are excluded from scoring and the map.
- Count buttons keep focus on the active button. Removing a row moves focus to
  the next/previous Remove button, or to the city field when the list becomes
  empty.
- The participant table has a keyboard-focusable scroll region. Its empty
  state is the “No time zones added yet” row.

### 3. Suggested meeting times

When at least two participant cities have a positive count, the suggested
options appear in this section. Empty, all-zero, invalid-date, and error states
remain visible in place.

- The tool searches the **entire reference-zone calendar date** on a 15-minute
  grid (00:00–23:45 local). A repeated local time contributes both UTC
  instants; a nonexistent one is skipped. Candidates that would finish outside
  the supported rule range are excluded.
- Every minute of the elapsed meeting interval is classified in the
  participant's local clock band:
  - **good** — 09:00–17:00, 0 points per minute
  - **ok** — 07:00–09:00 or 17:00–21:00, 1 point
  - **poor** — 05:00–07:00 or 21:00–23:00, 3 points
  - **terrible** — 23:00–05:00, 6 points
- The exact minutes in each band are summed, including minutes split by
  midnight, fractional offsets, or DST transitions. Each city's burden is
  multiplied by its participant count. Zero counts contribute no score.
- Automatic candidates are ranked by lowest total weighted burden, then lowest
  worst individual burden, then earliest UTC start. Automatic candidates do
  not depend on the proposed time's minute.

The full policy, arithmetic, labels, limitations, and changed ranking
examples are documented in [docs/SCORING_MODEL.md](docs/SCORING_MODEL.md).

The UI then shows **one comparison table**:

- **Option A**, **Option B**: the two best-scoring automatic slots, labelled
  as the recommended automatic option and the automatic alternative.
- **Option C (organizer's chosen time)**: if “Add a proposed time” is checked
  and the local time resolves to a valid instant (or a fold occurrence was
  chosen). If that UTC instant is already one of the two automatic options, it
  is marked there instead of adding a duplicate. The organizer column is
  labelled separately from the automatic options.
- Each option is a column. Its header gives the option letter, its role, the
  UTC start and end, and the duration in minutes.
- Each selected city is a row (including cities with a zero count, marked
  explicitly as not scored). Its row header gives the city and country, IANA
  zone, UTC offset(s), and participant count. Cities sharing a time zone remain
  separate rows.
- Each cell gives the local start and end with a date, explicit UTC offset,
  a text working-hours classification, and the per-person weighted burden
  calculation. A date boundary shows both dates; a DST offset change shows
  both offsets. Classification never relies on colour alone.
- A labelled **Option summaries** list gives each option's total weighted
  burden, worst individual burden, participants affected, and affected cities.
  It is the readable text equivalent of the table and matches the Markdown
  export. Markdown keeps the same option labels, local dates and offsets,
  classifications, counts, burden arithmetic, and vote instructions.
- The table has a caption, `<th scope="col">` option headers, `<th scope="row">`
  city headers, and explicit `headers` associations. A narrow viewport keeps
  the table in a labelled, keyboard-focusable horizontal scroll region; Left
  and Right arrow keys scroll it while focused. A brief `role="status"`
  message announces the comparison result instead of making the whole table a
  live region.

### 4. Share options

- **Copy meeting link** writes the complete current state into the URL and
  reports success or failure.
- **Copy Markdown** copies the vote-ready issue comment and reports its own
  status. Pasted options include the scoring explanation and per-city burden.
- **Remember this setup in this browser** is opt-in. When on, the same state
  is stored in `localStorage` on this device. It is never sent anywhere.
  Checking it off or choosing **Clear saved settings** removes that saved
  state.
- A shared link is authoritative. Local storage is used only when the page has
  no shared link; a corrupt or denied storage area does not block the meeting
  tools.
- The Markdown output appears here when the setup has enough active
  participants. The **Participants map** is an optional, closed disclosure.
  Opening it shows a shared-projection land-outline map and count-sized city
  markers; the participant table and a city list give the same locations,
  zones, and counts as text. The local land path is loaded only when the
  disclosure is opened, and map failures do not affect scheduling. See
  [docs/WORLD_MAP.md](docs/WORLD_MAP.md) for the Natural Earth source,
  licence, projection, and generation command.

The page is structured with a `header` banner and `main` landmark. The
normal-flow **Color theme** selector offers **System**, **Light**, and **Dark**;
System is the default and follows the operating-system preference, while an
explicit choice is remembered separately in this browser. Theme switching
uses `color-scheme`, and the stylesheet honors reduced-motion,
increased-contrast, and forced-colors preferences. Wide result tables and the
participant table have local keyboard-focusable scroll regions at narrow
viewports.

Short polite status messages announce participant actions (added, removed, or
count changed), the updated comparison state, share/copy results, and saved
state feedback. The comparison tables themselves are not live regions.
Accessibility details, automated coverage, and the required manual checks,
including real screen-reader verification, are in
[ACCESSIBILITY.md](ACCESSIBILITY.md).

---

## Time-zone rules and daylight saving

Offsets and DST states come from transitions compiled from the pinned IANA
2026f release and shipped with the static app. The rules cover 1970–2100 UTC
and include IANA aliases. Each city row shows its offset and DST state from
those rules; the Markdown export and suggestion table use actual transition
instants for clock-change labels.

The rules, checksums, supported interval, generator, and size are documented in
[docs/TIMEZONE_RULES.md](docs/TIMEZONE_RULES.md). The app shows the rule
version on the page, and an unavailable or out-of-range rule source produces an
error instead of falling back to unverified browser data.

The weekly and manually runnable IANA release check is documented in
[docs/TZDB_RELEASE_AUTOMATION.md](docs/TZDB_RELEASE_AUTOMATION.md). It validates
the official signed sources, regenerates the rules and independent fixture, and
opens one review PR per release; it never auto-merges or deploys.

These outputs are informational. Invalid, nonexistent, and repeated local
times are reported explicitly rather than silently shifted or guessed.

---

## GitHub issue Markdown

Click “Copy Markdown” and paste into a GitHub issue comment. You will get something like:

```markdown
We are trying to schedule a call. Here are the proposed options:

Meeting date: 2026-07-15 in America/Toronto. Time zone rules: IANA 2026f.

Scoring: Burden points per minute of local time: 0 within 09:00–17:00, 1 for 07:00–09:00 or 17:00–21:00, 3 for 05:00–07:00 or 21:00–23:00, and 6 for 23:00–05:00. Each participant's burden is multiplied by their city count. Rank by total weighted burden, then worst individual burden, then earlier UTC start.

1. **Option A**: 2026-07-15 13:00 UTC (90 minutes). Total weighted burden: 0 points across 2 participants. Worst individual burden: 0 points. 0 of 2 participants have some time outside 09:00–17:00. All participants are within 09:00–17:00.
   - Paris: 2026-07-15 15:00-16:30 (3:00pm-4:30pm) (UTC+02:00) - Clock changes: 2026-03-29 & 2026-10-25 — all 90 min within 09:00–17:00; 0 burden points per person × 1 = 0 weighted.
   - Ottawa: 2026-07-15 09:00-10:30 (9:00am-10:30am) (UTC−04:00) - Clock changes: 2026-03-08 & 2026-11-01 — all 90 min within 09:00–17:00; 0 burden points per person × 1 = 0 weighted.

2. **Option B**: ...

_Generated by a static GitHub Pages tool. Meeting details stay in this browser._
```

All cities get both 24-hour and 12-hour representations, with DST reminders where applicable.

---

## Accessibility

The project targets **WCAG 2.2 Level AA** and does not claim conformance. See
[ACCESSIBILITY.md](ACCESSIBILITY.md) for the current scope, automated coverage,
manual testing requirements, known gaps, and how to report a barrier.

Automated checks use Playwright and axe-core on initial and populated states.
They do not cover all WCAG requirements and cannot replace keyboard, screen
reader, zoom, contrast, forced-colors, or cross-browser testing.

---

## Running locally

The application has no build step or backend. Use a local HTTP server rather
than opening the file directly:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000/`. The same relative URLs work when the
repository is hosted under `https://<user>.github.io/timezone-helper/`.

For development and automated tests:

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run quality:all
```

The test tooling declares Node.js 22.22 or newer and CI uses the current LTS
from [.nvmrc](.nvmrc). Playwright starts [tests/server.mjs](tests/server.mjs)
automatically and serves the repository at both `/` and `/timezone-helper/`.

Individual commands:

```sh
npm run validate:html
npm run security:check
npm run check:docs
npm run test:unit
npm run test:data
npm run test:e2e
npm run test:participants
npm run test:comparison
npm run test:map
npm run test:state
npm run test:scoring
npm run test:timezone
npm run test:accessibility
```

The smoke suite covers initialization, explicit city entry, populated options,
Markdown output, and local asset responses. The time-zone rule suite checks the
independent 2026f fixture matrix, a simulated stale-`Intl` environment, an
out-of-range date, and missing rule data. The meeting-time suite covers
clock-forward gaps, clock-back occurrence choices, reference-zone dates,
rollover, and local dates/offsets in the UI and Markdown. The meeting-state
suite covers versioned link round-trips across browser timezones, legacy links,
zero counts, opt-in storage, corrupt/denied storage, copy status, focus, and
back/forward navigation. The scoring suite covers full-day candidate coverage,
DST slots, burden and affected-count explanations, and proposed-time
deduplication. The participant suite covers the meeting-first DOM order,
explicit add and keyboard flow, ambiguous/invalid names, narrow reflow, and
removal focus. The comparison suite covers the one-table layout, row/column
header semantics, UTC/local date and offset display, cross-date and DST
cells, zero counts, Markdown agreement, and narrow/text/forced-colors
reflow checks. The map suite covers the pinned land geometry, shared
projection, optional lazy loading, marker counts and positions, invalid
coordinates, load-failure fallbacks, 320px/large-text reflow, and the city
list text equivalent. The accessibility suite records axe results and
browser/dependency versions and scans initial, populated light/dark, mobile,
city-error, one-city, gap/fold, missing-data, clipboard-failure,
contrast-more, and forced-colors states. It also exercises theme preference
and system changes, reduced motion, contrast tokens, a keyboard-driven
journey, and Tab order. See
[.github/QUALITY_CHECKS.md](.github/QUALITY_CHECKS.md) and
[docs/KNOWN_DEFECTS.md](docs/KNOWN_DEFECTS.md) for scope and current gaps;
[docs/BASELINE.md](docs/BASELINE.md) records the Phase 0 environment,
commands, and results.

---

## Social sharing metadata

The page includes Open Graph and Twitter title, description, URL, and locale
metadata plus a canonical URL. There is currently no social preview image
asset, so the page does not claim one. See [img/README.md](img/README.md) for
the specifications to use before adding a verified image.

---

## Deploying to GitHub Pages

1. Push the project to GitHub.
2. In the repository settings, enable **GitHub Pages**:
   - Source: `main` (or your chosen branch).
   - Folder: `/` (root) if you keep `index.html` at the top level.
3. After Pages builds, your app will be available at:

   ```text
   https://<your-username>.github.io/<your-repo>/
   ```

The versioned link records the reference zone, date, duration, optional
proposed time/fold choice, participant counts, and rules release. Optional
local saving is disclosed in the page and cleared by an explicit button.

---

## Future work

The tracked roadmap is [issue #11](https://github.com/mgifford/timezone-helper/issues/11).
The remaining open child issue covers broader accessibility testing; the
weekly time-zone release check is documented in
[docs/TZDB_RELEASE_AUTOMATION.md](docs/TZDB_RELEASE_AUTOMATION.md).

Earlier ideas retained for context:
- Optional integration with the **GitHub API** to:
  - Comment directly on issues.
  - Update polls when participants change.
- More explicit configuration of “acceptable” work hours per region.
- Add `data/generate.mjs` for reproducible data pipeline from IANA tzdb + GeoNames.
- Add `data/validate.mjs` to check IANA validity, slug uniqueness, and field completeness.
- Phased adoption of the [Temporal API](https://tc39.es/proposal-temporal/) once it
  reaches broad browser support, replacing custom date-math helpers.

## Maintenance checklist

The weekly workflow checks IANA and opens one PR for a validated new release.
To check manually, run `npm run tz:check` and follow
[docs/TZDB_RELEASE_AUTOMATION.md](docs/TZDB_RELEASE_AUTOMATION.md) for the
update, verification, and rollback commands. The check does not change the
supported date range or city geography. See
[data/PROVENANCE.md](data/PROVENANCE.md) before changing the city file.

For every release review, verify loaded rules, transition labels, and the
unavailable/out-of-range error paths in a browser, then run
`npm run quality:all` to confirm no regressions.

## License

The project is licensed under the GNU Affero General Public License,
version 3 only. See [LICENSE](LICENSE). The `package.json` licence field now
matches the repository licence; this corrects metadata and does not relicense
any contribution.

## AI Disclosure

Yes. AI was used in creating this tool. There be dragons! 

## Open Source

Contributions and suggestions are welcome.
