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

Cities with the same `tz` are effectively part of the same time-zone “bucket”. The UI still shows a city name, but the scoring is per time zone.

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
#/v2/?zone=America%2FToronto&date=2026-07-15&minutes=90&time=19%3A00&cities=paris_fr%3A1%2Cottawa_ca%3A0&rules=2026f
```

The `#/v2/?` link carries the reference IANA timezone, reference date, meeting
length, optional proposed local time and fold occurrence, participant city
identifiers with explicit counts (including zero), and the rules release.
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

### 1. Add cities

- Start typing in the **city input**.
- The autocomplete datalist is populated from `timezones-complete.json`.
- When you select an exact city name, it is **auto-added**; you do not need to click “Add city”.
- On a fresh visit the app does **not** add a participant. It detects the
  browser’s IANA timezone for the visible, editable reference-timezone field;
  it never infers a city.

The current entry flow also auto-commits on blur and can lose an invalid value.
That behavior is being replaced by an explicit add action in
[issue #4](https://github.com/mgifford/timezone-helper/issues/4).

### 2. Time zones & participants table

Once at least one city is added, the **“Time zones and participants”** section appears.

For each row:

- **Timezone** (e.g. `America/Toronto`)
- **Example city** (e.g. `Ottawa`)
- **Country**
- **DST at reference time**: “Yes” or “No”, derived from the bundled rules
- **People**:
  - `−` / `+` buttons to decrease/increase.
- The weight is reflected in the v2 link (`cities=slug:7` for a city with 7 people).
- **Remove** button

If all participants share the same timezone, the suggestion logic still runs, but you will generally see perfectly “good” hours for that zone and clearly “bad” hours when you push it into the night.

### 3. Meeting parameters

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

- **Share or save this setup**
  - **Copy meeting link** writes the complete current state into the URL and
    reports success or failure.
  - **Remember this setup in this browser** is opt-in. When on, the same state
    is stored in `localStorage` on this device. It is never sent anywhere.
    Checking it off or choosing **Clear saved settings** removes that saved
    state.
  - A shared link is authoritative. Local storage is used only when the page
    has no shared link; a corrupt or denied storage area does not block the
    meeting tools.

The app uses locally bundled IANA 2026f transitions for offsets and DST state;
it does not trust the browser's time-zone offset data. Date/time resolution is
pure and deterministic in [src/meeting-time.js](src/meeting-time.js).

### 4. Suggested meeting times

When at least two time zones are added, the **“Suggested meeting times”** section appears.

- The tool scans hourly candidate start times at 06:00–21:00 in the reference
  timezone. Expanding to the full day remains tracked in
  [issue #16](https://github.com/mgifford/timezone-helper/issues/16).
- For each candidate, it:
  - Converts to local time for each city.
  - Evaluates each city as:
    - **good** (09:00–17:00)
    - **ok** (07:00–09:00 or 17:00–21:00)
    - **poor** (05:00–07:00 or 21:00–23:00)
    - **terrible** (everything else)
  - Scores **per city** based on that classification and multiplies by the `people` count.
  - Sums the score across cities.

The UI then shows:

- **Option A**, **Option B**: two best-scoring automatic slots.
- **Option C (organizer's chosen time)**: if “Add a proposed time” is checked
  and the local time resolves to a valid instant (or a fold occurrence was
  chosen).
- Every option shows `Start: YYYY-MM-DD HH:MM UTC; length N minutes.` and the
  reference zone for the meeting date.

Per city, you see:

- Local start/end dates and times with explicit UTC offsets. A date boundary
  shows both dates; a DST offset change shows both offsets.
- Number of people.
- A badge:
  - “within 09:00-17:00”
  - “early/late but reasonable”
  - “quite painful”
  - “night hours”
- DST warnings when appropriate (see below).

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

These outputs are informational. Invalid, nonexistent, and repeated local
times are reported explicitly rather than silently shifted or guessed.

---

## GitHub issue Markdown

Click “Copy Markdown” and paste into a GitHub issue comment. You will get something like:

```markdown
We are trying to schedule a call. Here are the proposed options:

Meeting date: 2026-07-15 in America/Toronto. Time zone rules: IANA 2026f.

1. **Option A**: 2026-07-15 14:00 UTC (60 minutes)
   - Paris: 2026-07-15 16:00-17:00 (4:00pm-5:00pm) (UTC+02:00) - Clock changes: 2026-03-29 & 2026-10-25
   - Ottawa: 2026-07-15 10:00-11:00 (10:00am-11:00am) (UTC−04:00) - Clock changes: 2026-03-08 & 2026-11-01

2. **Option B (organizer's chosen time)**: 2026-07-15 20:00 UTC (60 minutes)
   - ...

Please vote by reacting to this comment:
- ❤️ for Option A
- 🚀 for Option B
- 👀 for Option C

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
npm run test:state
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
back/forward navigation. The accessibility suite records axe results and
browser/dependency versions and scans initial, populated, light, dark, and
mobile-viewport states. See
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
Its child issues include conversion correctness, reproducible meeting links,
fairer full-day scoring, participant management, an accessible comparison
table, accessibility testing, map projection, and time-zone rule maintenance.

Earlier ideas retained for context:
- Optional integration with the **GitHub API** to:
  - Comment directly on issues.
  - Update polls when participants change.
- More explicit configuration of “acceptable” work hours per region.
- Better visualisation (e.g. a light/dark world map) tied to the selected times.
- Add `data/generate.mjs` for reproducible data pipeline from IANA tzdb + GeoNames.
- Add `data/validate.mjs` to check IANA validity, slug uniqueness, and field completeness.
- Automated weekly check for new tzdb releases (GitHub Actions).
- Phased adoption of the [Temporal API](https://tc39.es/proposal-temporal/) once it
  reaches broad browser support, replacing custom date-math helpers.

## Maintenance checklist

Run these steps periodically (suggested: every 6 months or after major DST news):

1. Check https://www.iana.org/time-zones for a new tzdb release.
2. Update the pinned release/checksums and run `npm run tz:build` as described
   in [docs/TIMEZONE_RULES.md](docs/TIMEZONE_RULES.md), then refresh its
   independent fixtures.
3. Update `data/metadata.json` and the generated metadata; see
   [data/PROVENANCE.md](data/PROVENANCE.md) before changing the city file.
4. Verify loaded rules, transition labels, and the unavailable/out-of-range
   error paths in a browser.
5. Run `npm run quality:all` to confirm no regressions.

## License

The project is licensed under the GNU Affero General Public License,
version 3 only. See [LICENSE](LICENSE). The `package.json` licence field now
matches the repository licence; this corrects metadata and does not relicense
any contribution.

## AI Disclosure

Yes. AI was used in creating this tool. There be dragons! 

## Open Source

Contributions and suggestions are welcome.
