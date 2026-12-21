#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";
import {
  assertReleaseVersion,
  compareRuleData,
  compareReleaseVersions,
  extractReleaseNotes,
  fetchBytes,
  parseGitTagCommit,
  releaseBranchName,
  releaseSourceUrls,
} from "./lib/tzdb-release.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_FILE = path.join(ROOT, "data/tzdb-release.json");
const CITY_METADATA_FILE = path.join(ROOT, "data/metadata.json");
const CITY_DATA_FILE = path.join(ROOT, "data/timezones-complete.json");
const RULES_FILE = path.join(ROOT, "src/timezone-rules-data.js");
const FIXTURE_FILE = path.join(ROOT, "tests/fixtures/timezone-rules.json");
const BUILDER = path.join(ROOT, "scripts/build-timezone-rules.mjs");
const FIXTURE_BUILDER = path.join(ROOT, "scripts/build-tzdb-fixtures.py");
const SIGNING_KEY = path.join(ROOT, "data/iana-tzdb-signing-key.asc");
const SIGNER_FINGERPRINT = "7E3792A9D8ACF7D633BC1588ED97E90E62AA7E34";

const { values: options } = parseArgs({
  options: {
    release: { type: "string" },
    "release-date": { type: "string" },
    "report-dir": { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (options.help) {
  console.log(
    "Usage: node scripts/update-tzdb-release.mjs --release 2026g --release-date 2027-01-01 [--report-dir DIR]",
  );
  process.exit(0);
}

if (!options.release || !options["release-date"]) {
  console.error("--release and --release-date are required. Run check-tzdb-release.mjs first.");
  process.exit(2);
}

const release = assertReleaseVersion(options.release);
const releaseDate = options["release-date"];
if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
  throw new Error(`Invalid release date: ${releaseDate}`);
}

const manifest = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
if (compareReleaseVersions(release, manifest.release) <= 0) {
  console.log(`IANA tzdb ${release} is not newer than the pinned ${manifest.release}; nothing changed.`);
  process.exit(0);
}
const previousRelease = manifest.release;

function sha512(bytes) {
  return createHash("sha512").update(bytes).digest("hex");
}

function compressedSizes(bytes) {
  return {
    raw: bytes.length,
    gzip: gzipSync(bytes).length,
    brotli: brotliCompressSync(bytes).length,
  };
}

function runGpg(args) {
  const result = spawnSync("gpg", args, {
    encoding: "utf8",
    maxBuffer: 2_000_000,
  });
  if (result.error) throw result.error;
  return result;
}

function verifyOpenPgpSignature(archivePath, signaturePath) {
  const home = mkdtempSync(path.join(os.tmpdir(), "tzdb-gpg-"));
  chmodSync(home, 0o700);
  try {
    const imported = runGpg([
      "--homedir",
      home,
      "--batch",
      "--no-tty",
      "--quiet",
      "--import",
      SIGNING_KEY,
    ]);
    if (imported.status !== 0) {
      throw new Error(`Could not import the pinned IANA signing key: ${imported.stderr}`);
    }

    const verified = runGpg([
      "--homedir",
      home,
      "--batch",
      "--no-tty",
      "--status-fd=1",
      "--verify",
      signaturePath,
      archivePath,
    ]);
    const valid = verified.stdout
      .split(/\r?\n/)
      .find(line => line.startsWith("[GNUPG:] VALIDSIG "));
    const fingerprint = valid?.trim().split(/\s+/)[2] || "";
    if (verified.status !== 0 || fingerprint !== SIGNER_FINGERPRINT) {
      throw new Error(
        `OpenPGP verification failed for ${path.basename(archivePath)} (fingerprint ${fingerprint || "missing"}).`,
      );
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

async function downloadVerifiedSources(targetRelease) {
  const urls = releaseSourceUrls(targetRelease);
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "tzdb-release-"));
  chmodSync(tempDir, 0o700);
  const cacheDir = path.join(ROOT, ".cache", `tzdb-${targetRelease}`);
  mkdirSync(cacheDir, { recursive: true });
  const verified = {};

  try {
    for (const key of ["tzdata", "tzcode"]) {
      const archiveUrl = urls[key];
      const archiveName = new URL(archiveUrl).pathname.split("/").at(-1);
      const archive = await fetchBytes(archiveUrl, { maxBytes: 10_000_000 });
      const signature = await fetchBytes(`${archiveUrl}.asc`, { maxBytes: 100_000 });
      const archivePath = path.join(tempDir, archiveName);
      const signaturePath = path.join(tempDir, `${archiveName}.asc`);
      writeFileSync(archivePath, archive);
      writeFileSync(signaturePath, signature);
      verifyOpenPgpSignature(archivePath, signaturePath);
      const digest = sha512(archive);
      writeFileSync(path.join(cacheDir, archiveName), archive);
      verified[key] = { url: archiveUrl, sha512: digest };
      console.log(`Verified ${archiveName} (${archive.length} bytes, OpenPGP + SHA-512)`);
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  return verified;
}

function fetchReleaseCommit(targetRelease) {
  const result = spawnSync(
    "git",
    [
      "ls-remote",
      "--tags",
      "https://github.com/eggert/tz.git",
      targetRelease,
      `${targetRelease}^{}`,
    ],
    {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Could not resolve the IANA tzdb tag for ${targetRelease}.`);
  }
  return parseGitTagCommit(result.stdout, targetRelease);
}

function listText(items, limit = 80) {
  if (!items.length) return "none";
  const shown = items.slice(0, limit).join(", ");
  return items.length > limit ? `${shown} … (${items.length} total)` : shown;
}

async function readRulesModule(file, tag) {
  return import(`${pathToFileURL(file).href}?${tag}=${Date.now()}`);
}

async function main() {
  const oldRulesSource = readFileSync(RULES_FILE);
  const oldRules = await readRulesModule(RULES_FILE, "before");
  const oldRulesData = oldRules.TIMEZONE_RULES_DATA;
  const oldRuleMetadata = oldRules.RULE_METADATA;
  const oldSizes = compressedSizes(oldRulesSource);

  console.log(`Downloading and verifying IANA tzdb ${release}...`);
  const sources = await downloadVerifiedSources(release);
  const releaseCommit = fetchReleaseCommit(release);
  const archivePath = path.join(
    ROOT,
    ".cache",
    `tzdb-${release}`,
    new URL(sources.tzdata.url).pathname.split("/").at(-1),
  );
  const notes = extractReleaseNotes(
    execFileSync("tar", ["-xOf", archivePath, "NEWS"], {
      encoding: "utf8",
      maxBuffer: 2_000_000,
    }),
    release,
  );

  manifest.release = release;
  manifest.releaseDate = releaseDate;
  manifest.releaseCommit = releaseCommit;
  manifest.sources = sources;
  writeFileSync(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`Building deterministic rules for ${release}...`);
  const build = spawnSync(process.execPath, [BUILDER], { cwd: ROOT, stdio: "inherit" });
  if (build.status !== 0) {
    throw new Error(`build-timezone-rules.mjs failed for ${release}.`);
  }

  const newRulesSource = readFileSync(RULES_FILE);
  const newRules = await readRulesModule(RULES_FILE, "after");
  const newRulesData = newRules.TIMEZONE_RULES_DATA;
  const newRuleMetadata = newRules.RULE_METADATA;
  const newSizes = compressedSizes(newRulesSource);

  const cityMetadata = JSON.parse(readFileSync(CITY_METADATA_FILE, "utf8"));
  cityMetadata.tzdbVersion = release;
  cityMetadata.tzdbReleaseDate = releaseDate;
  cityMetadata.tzdbReleaseCommit = releaseCommit;
  cityMetadata.rulesSourceUrls = Object.values(sources).map(source => source.url);
  cityMetadata.rulesSourceSha512 = {
    tzdata: sources.tzdata.sha512,
    tzcode: sources.tzcode.sha512,
  };
  cityMetadata.rulesGeneratedAt = new Date().toISOString().slice(0, 10);
  cityMetadata.notes = cityMetadata.notes.replace(
    /IANA \d{4}[a-z] release/,
    `IANA ${release} release`,
  );
  writeFileSync(CITY_METADATA_FILE, `${JSON.stringify(cityMetadata, null, 2)}\n`);

  console.log(`Regenerating independent fixtures for ${release}...`);
  const fixtureBuild = spawnSync(
    "python3",
    [
      FIXTURE_BUILDER,
      "--zoneinfo-dir",
      path.join(ROOT, ".cache", `tzdb-${release}`, "zoneinfo"),
      "--fixture",
      FIXTURE_FILE,
      "--release",
      release,
      "--release-date",
      releaseDate,
      "--release-commit",
      releaseCommit,
      "--write",
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (fixtureBuild.status !== 0) {
    throw new Error("Independent zoneinfo fixture generation failed.");
  }

  const ruleChanges = compareRuleData(oldRulesData, newRulesData);
  const changedSet = new Set([
    ...ruleChanges.changed,
    ...ruleChanges.added,
    ...ruleChanges.removed,
  ]);
  const cityData = JSON.parse(readFileSync(CITY_DATA_FILE, "utf8"));
  const affectedCities = cityData
    .filter(city => city.identifiers.some(identifier => changedSet.has(identifier)))
    .map(city => `${city.city}, ${city.countryCode}`);

  const reportDir = options["report-dir"]
    ? path.resolve(options["report-dir"])
    : path.join(ROOT, ".cache");
  mkdirSync(reportDir, { recursive: true });

  const report = {
    release,
    releaseDate,
    releaseCommit,
    previousRelease,
    branch: releaseBranchName(release),
    sources,
    zoneCount: newRuleMetadata.zoneCount,
    timelineCount: newRuleMetadata.timelineCount,
    transitionCount: newRuleMetadata.transitionCount,
    changedZones: ruleChanges.changed,
    addedZones: ruleChanges.added,
    removedZones: ruleChanges.removed,
    affectedCities,
    sizes: { before: oldSizes, after: newSizes },
  };
  writeFileSync(
    path.join(reportDir, "tzdb-release-report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

  const changedLines = [
    "## Rule-data change summary",
    "",
    `- IANA release: **${release}** (${releaseDate})`,
    `- Source commit: \`${releaseCommit}\``,
    `- Zone identifiers: ${oldRuleMetadata.zoneCount} → ${newRuleMetadata.zoneCount}`,
    `- Distinct timelines: ${oldRuleMetadata.timelineCount} → ${newRuleMetadata.timelineCount}`,
    `- Transitions: ${oldRuleMetadata.transitionCount} → ${newRuleMetadata.transitionCount}`,
    `- Generated bundle (raw/gzip/Brotli): ${oldSizes.raw}/${oldSizes.gzip}/${oldSizes.brotli} → ${newSizes.raw}/${newSizes.gzip}/${newSizes.brotli} bytes`,
    `- Changed zone IDs: ${listText(ruleChanges.changed)}`,
    `- Added zone IDs: ${listText(ruleChanges.added)}`,
    `- Removed zone IDs: ${listText(ruleChanges.removed)}`,
    `- Affected city entries: ${listText(affectedCities, 60)}`,
    "",
    "Alias consideration: review added/removed zone IDs and any alias links in the release notes before merging. The existing alias-equivalence fixture remains in place.",
    "",
    "## Source verification",
    "",
    `- OpenPGP signatures verified for both source archives against the pinned IANA signer fingerprint \`${SIGNER_FINGERPRINT}\`.`,
    `- \`tzdata\`: \`${sources.tzdata.sha512}\``,
    `- \`tzcode\`: \`${sources.tzcode.sha512}\``,
    `- Source URLs: <${sources.tzdata.url}> and <${sources.tzcode.url}>`,
    "",
    "## Release notes summary",
    "",
    ...notes.split(/\r?\n/).map(line => `> ${line}`),
    "",
    "## Verification",
    "",
    "The release workflow runs `npm run test:unit`, `npm run test:data`, and `npm run tz:verify` before this PR is opened or updated. The normal PR quality checks cover the browser suites as well.",
    "",
    "## Review note",
    "",
    "The machine-readable manifest, generated rules, city metadata, and independent fixture are updated atomically. Version-specific prose snapshots such as the Current data table in `docs/TIMEZONE_RULES.md` (and example release links in README/MEETING_STATE docs) are not rewritten by this script; update them during review before merging.",
    ""
  ];
  writeFileSync(
    path.join(reportDir, "tzdb-release-pr.md"),
    changedLines.join("\n"),
  );

  console.log(`Prepared IANA tzdb ${release} update: ${ruleChanges.changed.length} changed zone timelines, ${affectedCities.length} affected city entries.`);
}

main().catch(error => {
  console.error(`IANA tzdb release update failed: ${error.stack || error.message}`);
  process.exit(1);
});
