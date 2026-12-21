#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = path.join(ROOT, ".cache", "tzdb-2026f");
const BUILD_DIR = path.join(CACHE_DIR, "build");
const ZONEINFO_DIR = path.join(CACHE_DIR, "zoneinfo");
const OUTPUT_FILE = path.join(ROOT, "src", "timezone-rules-data.js");

const RELEASE = "2026f";
const RELEASE_DATE = "2026-10-27";
const RELEASE_COMMIT = "a6cb1a1cebcc96269a02b25323c1a9424e3349a8";
const SUPPORTED_FROM = "1970-01-01T00:00:00.000Z";
const SUPPORTED_TO = "2101-01-01T00:00:00.000Z";
const SUPPORTED_FROM_SECONDS = Date.parse(SUPPORTED_FROM) / 1000;
const SUPPORTED_TO_SECONDS = Date.parse(SUPPORTED_TO) / 1000;

const SOURCES = [
  {
    key: "tzdata",
    file: "tzdata2026f.tar.gz",
    url: "https://data.iana.org/time-zones/releases/tzdata2026f.tar.gz",
    sha512:
      "26189803c8b3e903dcc467404e2feefb7d190cb1870249a23577ce31e9dcbf187e4704e0b45c8d1366d1c501bb5b53a2e80f8e2828b2163be15e532f6acab52d",
  },
  {
    key: "tzcode",
    file: "tzcode2026f.tar.gz",
    url: "https://data.iana.org/time-zones/releases/tzcode2026f.tar.gz",
    sha512:
      "eefcea60c37857214e1eba768d1bbd096de2a8f5afc9a776555552922cc174b32892d7442097b699b77efcba4d85649ed7d13e752ffdbcaad1050749c6c7b5aa",
  },
];

const ZONE_SOURCE_FILES = [
  "africa",
  "antarctica",
  "asia",
  "australasia",
  "europe",
  "northamerica",
  "southamerica",
  "etcetera",
  "backward",
  "backzone",
  "factory",
];

function fail(message) {
  console.error(`Timezone rule build failed: ${message}`);
  process.exit(1);
}

function sha512(buffer) {
  return createHash("sha512").update(buffer).digest("hex");
}

async function ensureSource(source) {
  const localPath = path.join(CACHE_DIR, source.file);

  if (existsSync(localPath)) {
    if (sha512(readFileSync(localPath)) === source.sha512) {
      console.log(`Using verified cached ${source.file}`);
      return localPath;
    }
    console.warn(`Cached ${source.file} failed its checksum; downloading again.`);
    rmSync(localPath);
  }

  console.log(`Downloading ${source.url}`);
  let response;
  try {
    response = await fetch(source.url, {
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    fail(`Could not download ${source.url}: ${error.message}`);
  }

  if (!response.ok) fail(`${source.url} returned HTTP ${response.status}`);

  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha512(bytes);
  if (actual !== source.sha512) {
    fail(
      `${source.file} checksum mismatch. Expected ${source.sha512}; got ${actual}`,
    );
  }

  writeFileSync(localPath, bytes);
  console.log(`Verified ${source.file} (${bytes.length} bytes)`);
  return localPath;
}

function walkFiles(directory) {
  const results = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }

  return results;
}

function parseOffsetSeconds(text) {
  const match = /^([+-])(\d{2})(?::?(\d{2}))?(?::?(\d{2}))?$/.exec(text);
  if (!match) throw new Error(`Unrecognized UTC offset from zdump: ${text}`);

  const seconds =
    Number(match[2]) * 3600 + Number(match[3] || 0) * 60 + Number(match[4] || 0);
  return match[1] === "-" ? -seconds : seconds;
}

function parseDst(zoneName, fields) {
  if (fields.length < 4) return 0;

  const candidate = fields.at(-1)?.trim();
  if (!candidate || !/^-?\d+$/.test(candidate)) return 0;

  const value = Number(candidate);
  if (value === 0) return 0;
  if (value > 0) return 1;
  throw new Error(
    `Negative/unknown isdst value from zdump for ${zoneName}: ${fields.join(" | ")}`,
  );
}

function parseLocalEpochSeconds(dateText, timeText) {
  const [year, month, day] = dateText.split("-").map(Number);
  const [hour, minute = 0, second = 0] = timeText.split(":").map(Number);
  const epochMs = Date.UTC(year, month - 1, day, hour, minute, second);

  if (Number.isNaN(epochMs)) {
    throw new Error(`Unrecognized local timestamp from zdump: ${dateText} ${timeText}`);
  }

  return epochMs / 1000;
}

function parseZone(zdumpPath, zoneName) {
  // Pass the compiled file by absolute path. TZDIR is a tzcode build-time
  // setting; pointing zdump at the host database here would defeat the pin.
  const output = execFileSync(
    zdumpPath,
    ["-i", "-c", "1970,2101", path.join(ZONEINFO_DIR, zoneName)],
    {
      encoding: "utf8",
    },
  );
  const lines = output
    .split(/\r?\n/)
    .filter((line) => line.length > 0 && !line.startsWith('TZ="'));

  if (lines.length === 0) throw new Error(`zdump returned no intervals for ${zoneName}`);

  const initialFields = lines.shift().split("\t");
  if (initialFields[0] !== "-" || initialFields[1] !== "-") {
    throw new Error(`Missing initial interval for ${zoneName}: ${initialFields.join("\t")}`);
  }

  const initialOffset = parseOffsetSeconds(initialFields[2]);
  const initialDst = parseDst(zoneName, initialFields);
  const transitions = [];

  for (const line of lines) {
    const fields = line.split("\t");
    if (fields.length < 3) throw new Error(`Malformed zdump line for ${zoneName}: ${line}`);

    const localSeconds = parseLocalEpochSeconds(fields[0], fields[1]);
    const offset = parseOffsetSeconds(fields[2]);
    const dst = parseDst(zoneName, fields);
    const instantSeconds = localSeconds - offset;

    if (
      instantSeconds < SUPPORTED_FROM_SECONDS ||
      instantSeconds >= SUPPORTED_TO_SECONDS
    ) {
      throw new Error(
        `Transition outside supported range for ${zoneName}: ${new Date(instantSeconds * 1000).toISOString()}`,
      );
    }

    if (
      transitions.length > 0 &&
      instantSeconds <= transitions.at(-1)[0]
    ) {
      throw new Error(`Non-increasing transition order for ${zoneName}`);
    }

    transitions.push([instantSeconds, offset, dst]);
  }

  return [initialOffset, initialDst, transitions];
}

function buildData(zdumpPath) {
  const compiledFiles = walkFiles(ZONEINFO_DIR);
  const groups = new Map();

  for (const file of compiledFiles) {
    const relative = path.relative(ZONEINFO_DIR, file).split(path.sep).join("/");
    const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
    if (!groups.has(digest)) groups.set(digest, []);
    groups.get(digest).push(relative);
  }

  const sortedGroups = [...groups.values()]
    .map((names) => names.sort())
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const zones = {};
  const timelines = [];
  let transitionCount = 0;

  for (const names of sortedGroups) {
    const timeline = parseZone(zdumpPath, names[0]);
    const index = timelines.length;
    timelines.push(timeline);
    transitionCount += timeline[2].length;
    for (const name of names) zones[name] = index;
  }

  const sortedZones = Object.fromEntries(
    Object.entries(zones).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

  return {
    metadata: {
      release: RELEASE,
      releaseDate: RELEASE_DATE,
      releaseCommit: RELEASE_COMMIT,
      supportedFrom: SUPPORTED_FROM,
      supportedTo: SUPPORTED_TO,
      sources: Object.fromEntries(
        SOURCES.map((source) => [
          source.key,
          { url: source.url, sha512: source.sha512 },
        ]),
      ),
      license:
        "Public-domain IANA tzdb data; build-time tzcode also contains BSD-3-Clause-derived files (see its LICENSE)",
      generator: "scripts/build-timezone-rules.mjs",
      compiler: `zic/zdump (tzcode) ${RELEASE}`,
      zoneCount: Object.keys(sortedZones).length,
      timelineCount: timelines.length,
      transitionCount,
    },
    data: { zones: sortedZones, timelines },
  };
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true });

  const archives = [];
  for (const source of SOURCES) archives.push(await ensureSource(source));

  rmSync(BUILD_DIR, { recursive: true, force: true });
  mkdirSync(BUILD_DIR, { recursive: true });
  for (const archive of archives) {
    execFileSync("tar", ["-xzf", archive, "-C", BUILD_DIR], { stdio: "inherit" });
  }

  console.log("Building pinned zic and zdump tools...");
  execFileSync("make", ["-C", BUILD_DIR, "-j2", "zic", "zdump"], {
    stdio: "inherit",
  });

  const zicPath = path.join(BUILD_DIR, "zic");
  const zdumpPath = path.join(BUILD_DIR, "zdump");
  const builtVersion = execFileSync(zdumpPath, ["--version"], {
    encoding: "utf8",
  }).trim();
  if (!builtVersion.endsWith(RELEASE)) {
    fail(`Unexpected zdump version: ${builtVersion}`);
  }

  rmSync(ZONEINFO_DIR, { recursive: true, force: true });
  mkdirSync(ZONEINFO_DIR, { recursive: true });
  console.log("Compiling pinned TZif data...");
  execFileSync(
    zicPath,
    ["-b", "slim", "-d", ZONEINFO_DIR, ...ZONE_SOURCE_FILES],
    { cwd: BUILD_DIR, stdio: "inherit" },
  );

  const { metadata, data } = buildData(zdumpPath);
  const generated = [
    "// Generated by scripts/build-timezone-rules.mjs. Do not edit by hand.",
    "// Source: IANA tzdb " + RELEASE + " (" + RELEASE_DATE + ").",
    "",
    "export const RULE_METADATA = " + JSON.stringify(metadata, null, 2) + ";",
    "",
    "export const TIMEZONE_RULES_DATA = " + JSON.stringify(data) + ";",
    "",
  ].join("\n");

  mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  writeFileSync(OUTPUT_FILE, generated);

  const rawBytes = Buffer.byteLength(generated);
  console.log(
    JSON.stringify(
      {
        output: path.relative(ROOT, OUTPUT_FILE),
        release: RELEASE,
        zones: metadata.zoneCount,
        timelines: metadata.timelineCount,
        transitions: metadata.transitionCount,
        rawBytes,
        gzipBytes: gzipSync(generated).length,
        brotliBytes: brotliCompressSync(generated).length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => fail(error.stack || error.message));
