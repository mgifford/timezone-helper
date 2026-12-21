# IANA tzdb release monitoring

[`.github/workflows/tzdb-release-check.yml`](../.github/workflows/tzdb-release-check.yml)
checks the official IANA time-zone release sources for a newer tzdb release.
When one is found and validated, it prepares one reviewable pull request. It
does not change the supported date range, calculation policy, city geography,
or map data, and it never merges or deploys a change.

## Schedule and manual runs

- **Weekly:** Monday at **06:17 UTC** (`cron: "17 6 * * 1"`).
- **Manual:** Actions → **Check IANA time-zone releases** → **Run workflow**.
  Manual and scheduled runs must be on `main`; other branches are skipped.
- **Concurrency:** one `tzdb-release-check` group with
  `cancel-in-progress: false`, so two checks cannot publish the same release
  branch at once.
- **Timeouts:** 45 minutes for detection, candidate build and validation; 10
  minutes for publication.
- **Retries:** HTTP requests retry up to three times for network errors, 429,
  or 5xx responses, with request timeouts. No arbitrary retry loop wraps the
  build or publication steps.

An unchanged or older release makes no commit, branch, PR, or issue. The job
still writes a neutral workflow summary.

The monitor reads IANA's web and version endpoints, not the `tz-announce`
mailing list. This avoids another credential and another duplicate-report
channel; scheduled failures are reported through the workflow run and its
summary.

## Source and trust checks

The read-only preparation job compares all three authoritative version views:

- <https://www.iana.org/time-zones> — the **Latest version** link
- <https://www.iana.org/time-zones/releases> — the dated release index
- <https://data.iana.org/time-zones/tzdb/version> — the tzdb version file

All three must name the same release. Versions are validated as four digits plus
one lowercase letter before being used. The archive URLs are constructed from
that validated version at `https://data.iana.org/time-zones/releases/`; URLs
are never taken from page text. Requests refuse redirects.

Both `tzdata<release>.tar.gz` and `tzcode<release>.tar.gz`, plus their `.asc`
signatures, are downloaded. The workflow verifies both OpenPGP signatures in an
isolated temporary GnuPG home against the bundled public key
[data/iana-tzdb-signing-key.asc](../data/iana-tzdb-signing-key.asc), whose
fingerprint is:

`7E3792A9D8ACF7D633BC1588ED97E90E62AA7E34`

The key belongs to the IANA tzdb maintainer, Paul Eggert. After signature
verification, the SHA-512 digest and byte size of each archive are recorded.
The upstream commit is taken from the peeled `refs/tags/<release>` result of
`git ls-remote` against <https://github.com/eggert/tz.git>; it is recorded for
provenance, while the signed IANA archives remain the source of the compiled
rules.

No downloaded content is evaluated as shell code. The check script passes
values as an argument array, reads release notes with `tar -xOf`, and the
trusted generator uses `execFileSync` argv while compiling the signed
`tzcode` with `make`, `zic`, and `zdump`.

## Candidate update

[`scripts/update-tzdb-release.mjs`](../scripts/update-tzdb-release.mjs) performs
the following steps in the read-only job:

1. Download, verify, and checksum the sources. The downloaded archives are
   written under `.cache/tzdb-<release>/` after verification.
2. Update [data/tzdb-release.json](../data/tzdb-release.json), the single
   manifest read by [scripts/build-timezone-rules.mjs](../scripts/build-timezone-rules.mjs).
3. Run the deterministic pinned generator to rebuild
   [src/timezone-rules-data.js](../src/timezone-rules-data.js).
4. Update the release identity, source checksums, generated date, and counts in
   [data/metadata.json](../data/metadata.json).
5. Regenerate the independent expectation matrix in
   [tests/fixtures/timezone-rules.json](../tests/fixtures/timezone-rules.json)
   with [scripts/build-tzdb-fixtures.py](../scripts/build-tzdb-fixtures.py).
   This uses Python's `zoneinfo` against the newly compiled TZif tree, not the
   JavaScript implementation under test. It refreshes the existing instants,
   transitions, no-transition and rollback cases for the new release.
6. Produce a PR body with the IANA `NEWS` excerpt, source checksums and
   signatures, release/zone/timeline/transition counts, before/after raw,
   gzip and Brotli sizes, changed/added/removed zone IDs, affected city
   entries, and an explicit alias-review reminder.

The city geography file (`data/timezones-complete.json`), the map source and
generated map geometry are never edited by a rule-only update. No generated
runtime rule is changed by hand.

The preparation job then runs:

```sh
npm run test:unit
npm run test:data
npm run tz:verify
```

It also checks that only these four files changed before uploading the patch:

```text
data/tzdb-release.json
data/metadata.json
src/timezone-rules-data.js
tests/fixtures/timezone-rules.json
```

The candidate patch and report are uploaded as a seven-day workflow artifact
only after those checks pass.

The maintained fixture continues to cover Canada's 2026 provincial offset
changes, Morocco's Ramadan adjustments, Cuba, Australia/Lord Howe, historical
Monrovia offsets, aliases, and supported-range boundaries. Regenerating it
keeps those independent checks relevant to a new release.

The script deliberately leaves version-specific narrative snapshots (the
Current data table in [docs/TIMEZONE_RULES.md](TIMEZONE_RULES.md) and example
release links in the README and meeting-state docs) for reviewed editorial
updates. The PR body calls this out and includes the exact new values. The
machine-readable manifest, generated rules, metadata, and independent fixture
do update atomically.

## Permissions, publication, and deduplication

The workflow default permission is `contents: read`.

- **prepare** has `contents: read` only. Its checkout has
  `persist-credentials: false`; no GitHub token is exported to the compiler or
  to downloaded release content.
- **publish** has `contents: write` and `pull-requests: write`. It receives
  only the already-validated patch, applies it to `main`, and does not run
  downloaded code.

Publication uses the repository's `GITHUB_TOKEN`. It needs the repository
setting **Settings → Actions → General → Workflow permissions → Allow GitHub
Actions to create and approve pull requests**. No personal access token or
long-lived secret is required. If the token cannot write, the job fails, no PR
is opened, and the final workflow summary includes the exact setting to check.

The stable branch name is `automation/tzdb-<release>` and the PR title is
`Update IANA time zone rules to <release>`. Before writing, the workflow checks
for an open PR with that head branch. If one exists, it leaves it unchanged. If
the branch exists without an open PR, it refuses to create a duplicate and
explains how to reconcile it in the workflow summary. Commits use the
`github-actions[bot]` identity.

Publishing the PR is the last action. The workflow never auto-merges and never
deploys GitHub Pages. A maintainer reviews the changed data, release notes,
zone and city impacts, and test results, then merges normally. Pages
deployment remains the repository's reviewed deployment path.

### GitHub token limitation

GitHub does not start normal `push` or `pull_request` workflows for events
caused by the repository `GITHUB_TOKEN`. The automated PR may therefore arrive
without its normal Quality Checks run. The release workflow has already run
`test:unit`, `test:data`, and `tz:verify`, and records those outcomes in the PR
body. A maintainer should also run the Quality Checks workflow with
`workflow_dispatch` for the release branch before merging:

```sh
gh workflow run quality-checks.yml --ref automation/tzdb-<release>
```

This is a GitHub Actions constraint, not a missing credential; using a
personal token is not required to open or update the PR.

## Failure handling

Validation failures stop before upload or publication. Publication permission
failures stop the write job. A normally failing scheduled workflow notifies
its watchers, and the always-running **Record release-check outcome** job adds
a clearly labelled summary with the failed job names, pinned status, prepared
release, branch, and next action. It deliberately does not open a separate
GitHub issue each run, avoiding repeated issue spam. Re-running the same
release after a failure is safe; the branch and open-PR checks prevent a second
PR for the same release.

A maintainer can pause a problematic candidate by closing its PR while leaving
its branch in place; later weekly checks will detect the branch and refrain
from creating a duplicate. Delete the branch and re-run `workflow_dispatch` to
retry.

## Commands for maintainers

Check the live official release state without changing files:

```sh
npm run tz:check
```

Exercise the new-release, unchanged, and malformed-source paths without network
or repository writes:

```sh
node scripts/check-tzdb-release.mjs --dry-run \
  --fixture tests/fixtures/tzdb-release/mock-new.json
```

To prepare an update locally, read the release and date reported by the check,
then run:

```sh
node scripts/update-tzdb-release.mjs \
  --release 2027a \
  --release-date 2027-01-05
npm run test:unit
npm run test:data
npm run tz:verify
npm run quality:all
```

`npm run tz:build` rebuilds from the current manifest only. `npm run tz:verify`
does the same and fails if the committed generated file would change. If the
independent fixture needs explicit regeneration after a local build, the
update script above does it; do not derive expected values from
`src/timezone-rules.js`.

## Rollback

- **Before merge:** close or abandon the PR. Do not hand-edit generated data.
  Leave the branch if you want the weekly check to pause; delete it when ready
  to re-run.
- **After merge:** revert the release commit (or its merge commit if that is
  what introduced the change) through a normal reviewed PR. That restores the
  manifest, generated rules, city metadata, and independent fixture together.
  Then rerun `npm run tz:verify`, `npm run test:unit`, and `npm run test:data`.
- **Corrupt local checkout:** restore the four generated/contract files from
  the last good commit and rebuild, for example:

  ```sh
  git restore data/tzdb-release.json data/metadata.json \
    src/timezone-rules-data.js tests/fixtures/timezone-rules.json
  npm run tz:verify
  ```

The old release remains recoverable from git history. Archives use immutable
release URLs; never repoint a pinned URL at a different archive.

## Supported dates and browser lag

The supported instant interval remains **1970-01-01 00:00 UTC inclusive through
2101-01-01 00:00 UTC exclusive**. A release update does not silently extend or
shrink it. Dates outside it keep showing the existing explicit range error.

The app uses its bundled transitions rather than the browser's `Intl` offset
data, so an older browser time-zone database cannot change a displayed offset.
After a deployment, a page or cached asset loaded before the update continues
to show its bundled rules release until the user loads the new page; the rules
version is shown in the UI. The app's bundled data is updated only through this
reviewed PR process and the normal Pages deployment, never by a live fetch.

## Tests for the automation itself

[`tests/unit/tzdb-release.test.mjs`](../tests/unit/tzdb-release.test.mjs) covers:

version validation and ordering; official index/main-page parsing; branch
naming; source URL construction; annotated and lightweight tag parsing;
release-note extraction; consistency of the manifest and generated metadata;
the mock-new dry run (including changed GitHub outputs with no repository
writes); the unchanged and malformed-source paths; and independent Python
`zoneinfo` regeneration when the pinned build cache is present.

No unit test makes real external changes. The live check is exercised with
`npm run tz:check`; the scheduled workflow itself is read-only until the
separate publication job receives an already validated patch.
