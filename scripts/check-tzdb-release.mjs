#!/usr/bin/env node

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import {
  compareReleaseVersions,
  fetchText,
  latestReleaseFromIndex,
  latestReleaseFromMainPage,
  releaseBranchName,
} from "./lib/tzdb-release.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_FILE = path.join(ROOT, "data/tzdb-release.json");
const MAIN_PAGE_URL = "https://www.iana.org/time-zones";
const RELEASES_URL = "https://www.iana.org/time-zones/releases";
const VERSION_URL = "https://data.iana.org/time-zones/tzdb/version";

const { values: options } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    fixture: { type: "string" },
    "github-output": { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (options.help) {
  console.log(
    "Usage: node scripts/check-tzdb-release.mjs [--dry-run] [--fixture FILE] [--github-output FILE]",
  );
  process.exit(0);
}

if (options.fixture && !options["dry-run"]) {
  console.error("--fixture is only allowed with --dry-run.");
  process.exit(2);
}

async function officialState() {
  const [mainPage, releasesPage, versionText] = await Promise.all([
    fetchText(MAIN_PAGE_URL),
    fetchText(RELEASES_URL),
    fetchText(VERSION_URL, { maxBytes: 100 }),
  ]);
  const latest = latestReleaseFromIndex(releasesPage);
  const fromMain = latestReleaseFromMainPage(mainPage);
  const fromVersion = versionText.trim();

  if (latest.release !== fromMain || latest.release !== fromVersion) {
    throw new Error(
      `IANA sources disagree: releases=${latest.release}, main=${fromMain}, version=${fromVersion}`,
    );
  }
  return latest;
}

function fixtureState(file) {
  const fixture = JSON.parse(readFileSync(file, "utf8"));
  const latest = latestReleaseFromIndex(fixture.releasesHtml);
  const fromMain = latestReleaseFromMainPage(fixture.mainPageHtml);
  const fromVersion = String(fixture.versionText).trim();
  if (latest.release !== fromMain || latest.release !== fromVersion) {
    throw new Error(
      `Fixture IANA sources disagree: releases=${latest.release}, main=${fromMain}, version=${fromVersion}`,
    );
  }
  return latest;
}

function writeOutputs(values) {
  if (!options["github-output"]) return;
  const lines = Object.entries(values).map(
    ([key, value]) => `${key}=${String(value).replace(/\r?\n/g, " ")}\n`,
  );
  appendFileSync(options["github-output"], lines.join(""));
}

const current = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
let latest;
try {
  latest = options.fixture ? fixtureState(options.fixture) : await officialState();
} catch (error) {
  console.error(`IANA tzdb release check failed: ${error.message}`);
  process.exit(1);
}

const isNewer = compareReleaseVersions(latest.release, current.release) > 0;
const status = isNewer ? "available" : "current";
const branch = isNewer ? releaseBranchName(latest.release) : "";

writeOutputs({
  status,
  release: latest.release,
  releaseDate: latest.releaseDate,
  branch,
});

console.log(
  JSON.stringify(
    {
      status,
      release: latest.release,
      releaseDate: latest.releaseDate,
      current: current.release,
      branch,
      dryRun: options["dry-run"],
    },
    null,
    2,
  ),
);
