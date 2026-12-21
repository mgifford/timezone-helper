# AGENTS.md

## Project Purpose
Timezone Helper is a small, public-facing web utility that helps users compare, convert, and reason about time zones across regions.

The goal is to reduce confusion, missed meetings, and coordination errors by making time differences explicit and understandable.

This is an assistive informational tool. It must not be treated as a source of legal, contractual, or operational authority for timekeeping.

## Audience and Responsibility
This project is intended for general users coordinating across time zones, including remote teams and international collaborators.

Outputs are informational. Users remain responsible for verifying critical dates and times, especially where legal, contractual, or safety implications exist.

The tool must not present itself as an authoritative time standard (e.g., replacing official sources such as IANA or national time authorities).

## Scope
The project consists of:
- Static HTML, CSS, and JavaScript
- Client-side logic for time zone conversion and comparison
- Optional use of browser APIs (e.g., Intl, system time)

No server-side processing is assumed unless explicitly documented.

## UI Contract
The UI must be clear, predictable, and honest.

Rules:
- Display the source time zone and target time zone explicitly at all times.
- Clearly indicate the date as well as the time (to avoid off-by-one-day errors).
- Do not silently adjust or infer user intent.
- Any automatic detection (e.g., local time zone) must be visible and overrideable.

The UI must not imply certainty where ambiguity exists (e.g., during daylight saving transitions).

## Accessibility Position
Accessibility is a core requirement for this project.

The project aims to follow WCAG 2.2 AA patterns where feasible, but does not claim formal conformance.
See [ACCESSIBILITY.md](ACCESSIBILITY.md) for the current target, testing
limitations, manual checks, and reporting process.

Accessibility work focuses on:
- Keyboard access
- Clear labeling and instructions
- Perceivable changes when times or zones are updated

## Accessibility Expectations (Minimum Bar)

### Keyboard and Focus
- All controls are reachable and operable by keyboard.
- Tab order follows a logical progression through inputs and results.
- Focus indicators remain visible.
- No keyboard traps.

### Structure and Semantics
- Use semantic HTML and native form controls.
- Inputs are grouped logically (e.g., source time, source zone, target zone).
- Headings and landmarks are used appropriately.

### Labels, Instructions, and Errors
- Every input has a programmatic label.
- Instructions and helper text are associated with the relevant input.
- Invalid or ambiguous input is reported in clear text.

### Dynamic Updates
- When conversion results change, updates are perceivable.
- Important changes (e.g., date rollover) must be clearly indicated and not rely on color alone.

### Touch and Pointer Use
- Controls are sized and spaced to avoid accidental activation.
- No interaction relies solely on hover or fine pointer movement.

## Error Handling and Edge Cases
- Clearly handle and explain daylight saving transitions.
- Surface ambiguous or invalid times explicitly.
- Do not fail silently on unsupported or unexpected inputs.
- If browser APIs are unavailable, provide a clear fallback message.

## Data Handling and Privacy
- Do not collect or transmit personal data.
- Any use of localStorage or similar must be documented and optional.
- Do not include analytics or tracking by default.

## Dependencies
- Prefer built-in browser APIs (e.g., Intl) over external libraries.
- Avoid external scripts with unclear provenance.
- Document any third-party libraries used, including purpose and limitations.
- Do not commit secrets or API keys.

## Testing Expectations

### Automated Quality Checks (Required)
The project includes automated quality checks via GitHub Actions that run on all pushes and pull requests:

**HTML Validation:**
- Validates HTML syntax and structure using html-validate
- Checks WCAG-related HTML requirements
- Build fails on syntax errors or invalid markup

**Unit and Data Tests:**
- Uses Node's built-in test runner for pure helper tests and city-data invariants
- Validates metadata counts, required fields, coordinates, aliases, and unique stable labels

**Browser Smoke Tests:**
- Uses Playwright with pinned dependencies and a managed local server serving `/` and `/timezone-helper/`
- Exercises initialization, explicit city entry, populated suggestions, Markdown, and local assets
- Covers Chromium, Firefox, desktop WebKit, and mobile Chrome/Safari profiles

**Time-zone Rule Tests:**
- Uses bundled transitions compiled from a pinned IANA release rather than browser offset data
- Checks independent fixtures, aliases, no-rollback cases, range errors, stale-`Intl` isolation, and missing-rule errors
- Source checksums, supported bounds, size, and regeneration steps are in `docs/TIMEZONE_RULES.md`
- `npm run tz:check` checks the official IANA release sources against the pinned manifest without writing files
- The weekly/manual signed-source update workflow and rollback process are documented in `docs/TZDB_RELEASE_AUTOMATION.md`

**Accessibility Testing:**
- Runs automated WCAG 2.2 A/AA-targeted checks using Playwright + axe-core
- Scans initial, populated, light, dark, and mobile states with a fixed clock/timezone
- Fails on any detected violation for the configured tags, regardless of axe impact label
- Records rule IDs, targets, impact, incomplete results, browser versions, and dependency versions as artifacts
- Does not establish WCAG conformance; manual testing remains required

**Security Checks:**
- Scans for hardcoded secrets, API keys, or credentials
- Detects third-party tracking scripts (violations of privacy policy)
- Checks for unsafe JavaScript patterns
- Verifies external resources use HTTPS and have proper security attributes
- Build fails on secrets or tracking scripts; warns on other issues

See [.github/QUALITY_CHECKS.md](.github/QUALITY_CHECKS.md) for full documentation.

**Running checks locally:**
```bash
npm ci                       # Install the committed lockfile
npx playwright install --with-deps chromium firefox webkit
npm run quality:all          # Run all checks; Playwright manages its own server
npm run validate:html        # HTML only
npm run test:unit            # Helper unit tests only
npm run test:data            # City-data invariants and known-defect inventory
npm run test:e2e             # Browser smoke tests only
npm run test:participants    # Explicit city entry, DOM order, ambiguity, and narrow layout
npm run test:comparison      # Semantic comparison table, options, rows, Markdown agreement, and reflow
npm run test:map             # Shared world-map projection, optional map, markers, and fallbacks
npm run map:build            # Rebuild the pinned Natural Earth land path
npm run test:state           # Meeting-state links, storage, history, and zero counts
npm run test:scoring         # Full-day search, interval scoring, and tradeoff labels
npm run test:timezone        # Pinned rules, wall-time gaps/folds, and local meeting dates
npm run tz:check            # Official IANA release check only; no writes
npm run test:accessibility   # Accessibility and preference-state scans only
npm run security:check       # Security only
npm run check:docs           # Local Markdown link check
```

### Manual Testing (Still Required)
Automated tests do not replace manual verification. Manual testing is required for:
- Keyboard-only walkthrough of complete user flows
- Verification of focus visibility and tab order
- Testing around daylight saving transitions
- Testing with different locales and time zones
- Zoom testing up to 200%
- Screen reader testing with actual assistive technology
- Cross-browser verification (Chrome, Firefox, Safari, Edge)
- Mobile device testing (touch targets, viewport behavior)

Manual testing catches context-specific issues that automated tools cannot detect.

## Contribution Standards
Pull requests should include:
- A description of the change and its intent
- Notes on any UI or accessibility impact
- Documentation of known limitations or edge cases introduced
- Confirmation that automated quality checks pass locally (run `npm run quality:all`)
- Evidence of manual testing where applicable

All pull requests must pass automated quality checks before merge:
- HTML validation must pass with no errors
- Unit, data, and browser smoke tests must pass
- Accessibility tests must report no detected WCAG 2.2 A/AA-targeted axe violations in the tested states
- Security checks must pass with no secrets or tracking scripts detected

The automated workflow provides detailed reports on failures. Review the Actions tab for specifics.

## Definition of Done
A change is complete only when:
- Time conversions are correct and clearly explained
- UI updates are perceivable and understandable
- Keyboard and accessibility behavior has not regressed
- Edge cases are handled or explicitly documented
- No hidden assumptions are introduced
- All automated quality checks pass (HTML validation, unit/data, browser smoke, accessibility, docs, security)
- Manual testing has been performed for user-facing changes

## GitHub Pages constraints (required)

All pages must work when hosted under the repository subpath:
- `https://<user>.github.io/<repo>/`

Rules:
- Use relative URLs that respect the repo base path.
  - Prefer `./assets/...` or `assets/...` from the current page.
  - Avoid absolute root paths like `/assets/...` unless you explicitly set and use a base path.
- Navigation links must work from every page (no assumptions about being at site root).
- Do not rely on server-side routing. Every page must be reachable as a real file.
- Avoid build steps unless documented and reproducible. Prefer “works from static files”.
- If using Jekyll:
  - Treat Jekyll processing as optional unless `_config.yml` and layouts are part of the repo.
  - If you use `{{ site.baseurl }}`, use it consistently for links and assets.
- Provide a failure-safe: pages should render a readable error if required data files are missing.

Static asset rules:
- Pin external CDN dependencies (exact versions) and document why each exists.
- Prefer vendoring critical JS/CSS locally to reduce breakage.
- Don’t depend on blocked resources (mixed content, HTTP, or fragile third-party endpoints).

Caching/versioning:
- If you fetch JSON/data files, include a lightweight cache-busting strategy (e.g., query param using a version string) OR document that users must hard refresh after updates.


## Local preview (required before publish)

Test pages via a local HTTP server (not `file://`) to match GitHub Pages behavior.

Examples:
- `python3 -m http.server 8003`
- `npx serve`

Verify:
- links resolve under a subpath
- fetch requests succeed
- no console errors on load

This project values clarity, correctness, and accessibility over cleverness.
