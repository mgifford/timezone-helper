import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertReleaseVersion,
  compareRuleData,
  compareReleaseVersions,
  extractReleaseNotes,
  latestReleaseFromIndex,
  latestReleaseFromMainPage,
  parseGitTagCommit,
  releaseBranchName,
  releaseSourceUrls,
  validateReleaseManifest,
} from "../../scripts/lib/tzdb-release.mjs";
import { RULE_METADATA } from "../../src/timezone-rules-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = relativePath =>
  JSON.parse(readFileSync(path.join(ROOT, relativePath), "utf8"));
const mockNew = readJson("tests/fixtures/tzdb-release/mock-new.json");
const manifest = readJson("data/tzdb-release.json");

test("release versions are validated and compared by year and letter only", () => {
  assert.equal(compareReleaseVersions("2026f", "2026e"), 1);
  assert.equal(compareReleaseVersions("2027a", "2026z"), 1);
  assert.equal(compareReleaseVersions("2026f", "2026f"), 0);
  assert.equal(compareReleaseVersions("2026e", "2026f"), -1);
  for (const invalid of ["", "2026", "2026F", "26f", "2026f\n", "../2026f", "20266a"]) {
    assert.throws(() => assertReleaseVersion(invalid));
  }
});

test("official release markup yields a new candidate with a stable dedupe branch", () => {
  const latest = latestReleaseFromIndex(mockNew.releasesHtml);
  assert.deepEqual(latest, { release: "2027a", releaseDate: "2027-01-05" });
  assert.equal(latestReleaseFromMainPage(mockNew.mainPageHtml), "2027a");
  assert.equal(
    latestReleaseFromMainPage(
      '<h2>Latest version</h2>\n<a href="/time-zones/releases/2027a">',
    ),
    "2027a",
  );
  assert.equal(releaseBranchName("2027a"), "automation/tzdb-2027a");
  assert.deepEqual(releaseSourceUrls("2027a"), {
    tzdata: "https://data.iana.org/time-zones/releases/tzdata2027a.tar.gz",
    tzcode: "https://data.iana.org/time-zones/releases/tzcode2027a.tar.gz",
  });
  assert.throws(() => releaseSourceUrls("../../2027a"));
  assert.throws(() => latestReleaseFromIndex("<html>no rows</html>"));
});

test("tag and release-note parsing prefer the dereferenced commit and keep one release section", () => {
  const tagOutput = [
    "d8acf4bc22aec7774ad64466f20304ab62610563\trefs/tags/2026f",
    "a6cb1a1cebcc96269a02b25323c1a9424e3349a8\trefs/tags/2026f^{}",
  ].join("\n");
  assert.equal(
    parseGitTagCommit(tagOutput, "2026f"),
    "a6cb1a1cebcc96269a02b25323c1a9424e3349a8",
  );
  assert.equal(
    parseGitTagCommit("1111111111111111111111111111111111111111\trefs/tags/2027a", "2027a"),
    "1111111111111111111111111111111111111111",
  );
  assert.throws(() => parseGitTagCommit("", "2027a"));

  const news = [
    "News for the tz database",
    "",
    "Release 2027a - 2027-01-05 10:00:00 -0800",
    "",
    "  Briefly:",
    "    Example new offset.",
    "",
    "Release 2026f - 2026-10-27 23:16:49 -0700",
    "",
    "  Briefly:",
    "    Older release.",
  ].join("\n");
  const notes = extractReleaseNotes(news, "2027a");
  assert.match(notes, /Release 2027a/);
  assert.match(notes, /Example new offset/);
  assert.doesNotMatch(notes, /Release 2026f/);
  assert.throws(() => extractReleaseNotes(news, "2027b"));
});

test("the checked-in manifest is the checked-in generator metadata", () => {
  assert.equal(RULE_METADATA.release, manifest.release);
  assert.equal(RULE_METADATA.releaseDate, manifest.releaseDate);
  assert.equal(RULE_METADATA.releaseCommit, manifest.releaseCommit);
  assert.deepEqual(RULE_METADATA.sources, manifest.sources);
  assert.equal(validateReleaseManifest(manifest), manifest);
  const badUrl = structuredClone(manifest);
  badUrl.sources.tzdata.url = "https://example.com/tzdata.tar.gz";
  assert.throws(() => validateReleaseManifest(badUrl), /Unexpected tzdata URL/);
  const badDate = structuredClone(manifest);
  badDate.releaseDate = "2026-02-30";
  assert.throws(() => validateReleaseManifest(badDate), /Invalid IANA release date/);
});

test("rule-data comparison identifies changed timelines and added or removed zone IDs", () => {
  const oldData = {
    zones: { "A/Old": 0, "A/Changed": 1, "A/Removed": 2 },
    timelines: [
      [-3600, 0, []],
      [0, 0, [[100, 3600, 0]]],
      [0, 0, []],
    ],
  };
  const newData = {
    zones: { "A/Old": 0, "A/Changed": 1, "A/Added": 2 },
    timelines: [
      [-3600, 0, []],
      [0, 0, [[200, 3600, 0]]],
      [0, 0, []],
    ],
  };
  assert.deepEqual(compareRuleData(oldData, newData), {
    changed: ["A/Changed"],
    added: ["A/Added"],
    removed: ["A/Removed"],
  });
});

test("the mock release check is new and writes no repository files", () => {
  const before = spawnSync("git", ["status", "--porcelain"], {
    cwd: ROOT,
    encoding: "utf8",
  }).stdout;
  const temporaryOutput = path.join(
    mkdtempSync(path.join(os.tmpdir(), "tzdb-check-")),
    "github-output.txt",
  );
  const result = spawnSync(
    process.execPath,
    [
      "scripts/check-tzdb-release.mjs",
      "--dry-run",
      "--fixture",
      "tests/fixtures/tzdb-release/mock-new.json",
      "--github-output",
      temporaryOutput,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  const after = spawnSync("git", ["status", "--porcelain"], {
    cwd: ROOT,
    encoding: "utf8",
  }).stdout;
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.status, "available");
  assert.equal(plan.release, "2027a");
  assert.equal(plan.branch, "automation/tzdb-2027a");
  assert.match(
    readFileSync(temporaryOutput, "utf8"),
    /status=available\n.*release=2027a\n.*branch=automation\/tzdb-2027a/s,
  );
  assert.equal(after, before, "dry-run must not modify repository files");
  rmSync(path.dirname(temporaryOutput), { recursive: true, force: true });
});

test("mock release check reports current and malformed fixtures as errors without mutations", () => {
  const temporaryDir = mkdtempSync(path.join(os.tmpdir(), "tzdb-check-"));
  try {
    const currentFixture = structuredClone(mockNew);
    for (const key of ["versionText", "mainPageHtml", "releasesHtml"]) {
      currentFixture[key] = currentFixture[key].replaceAll("2027a", manifest.release);
    }
    const currentPath = path.join(temporaryDir, "current.json");
    writeFileSync(currentPath, JSON.stringify(currentFixture));
    const current = spawnSync(
      process.execPath,
      ["scripts/check-tzdb-release.mjs", "--dry-run", "--fixture", currentPath],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.equal(current.status, 0, current.stderr);
    assert.equal(JSON.parse(current.stdout).status, "current");

    const mismatch = structuredClone(mockNew);
    mismatch.versionText = "2027b\n";
    const mismatchPath = path.join(temporaryDir, "mismatch.json");
    writeFileSync(mismatchPath, JSON.stringify(mismatch));
    const error = spawnSync(
      process.execPath,
      ["scripts/check-tzdb-release.mjs", "--dry-run", "--fixture", mismatchPath],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.notEqual(error.status, 0);
    assert.match(error.stderr, /sources disagree/);

    const writesWithoutDryRun = spawnSync(
      process.execPath,
      ["scripts/check-tzdb-release.mjs", "--fixture", mismatchPath],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.equal(writesWithoutDryRun.status, 2);
    assert.match(writesWithoutDryRun.stderr, /only allowed with --dry-run/);
  } finally {
    rmSync(temporaryDir, { recursive: true, force: true });
  }
});

test("the independent zoneinfo fixture generator reproduces the current fixture when its build cache exists", () => {
  const zoneinfoDir = path.join(ROOT, ".cache", `tzdb-${manifest.release}`, "zoneinfo");
  if (!existsSync(zoneinfoDir)) return;
  const result = spawnSync(
    "python3",
    [
      "scripts/build-tzdb-fixtures.py",
      "--zoneinfo-dir",
      zoneinfoDir,
      "--fixture",
      "tests/fixtures/timezone-rules.json",
      "--release",
      manifest.release,
      "--release-date",
      manifest.releaseDate,
      "--release-commit",
      manifest.releaseCommit,
    ],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 5_000_000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const regenerated = JSON.parse(result.stdout);
  const current = readJson("tests/fixtures/timezone-rules.json");
  assert.deepEqual(regenerated.instantCases, current.instantCases);
  assert.deepEqual(regenerated.rollbackChecks, current.rollbackChecks);
  assert.deepEqual(regenerated.aliases, current.aliases);
  const byKey = (left, right) =>
    left.zone.localeCompare(right.zone) || left.at.localeCompare(right.at);
  assert.deepEqual(
    [...regenerated.transitionCases].sort(byKey),
    [...current.transitionCases].sort(byKey),
  );
});
