const RELEASE_VERSION = /^\d{4}[a-z]$/;

export function assertReleaseVersion(version) {
  if (typeof version !== "string" || !RELEASE_VERSION.test(version)) {
    throw new Error(`Invalid IANA tzdb release version: ${String(version)}`);
  }
  return version;
}

export function compareReleaseVersions(left, right) {
  assertReleaseVersion(left);
  assertReleaseVersion(right);
  const leftYear = Number(left.slice(0, 4));
  const rightYear = Number(right.slice(0, 4));
  if (leftYear !== rightYear) return leftYear - rightYear;
  return left.charCodeAt(4) - right.charCodeAt(4);
}

export function parseReleaseIndex(html) {
  const rows = [];
  const pattern =
    /<td class="tz-release-date">\s*(\d{4}-\d{2}-\d{2})\s*<\/td>\s*<td>\s*<a[^>]*class="tz-release-version"[^>]*>\s*(\d{4}[a-z])\s*<\/a>/g;
  for (const match of html.matchAll(pattern)) {
    rows.push({ releaseDate: match[1], release: match[2] });
  }
  if (!rows.length) throw new Error("No IANA release rows found.");
  return rows;
}

export function latestReleaseFromIndex(html) {
  return parseReleaseIndex(html).sort((left, right) =>
    compareReleaseVersions(right.release, left.release)
  )[0];
}

export function latestReleaseFromMainPage(html) {
  const match = html.match(
    /Latest version[\s\S]{0,1500}?href="\/time-zones\/releases\/(\d{4}[a-z])"/,
  );
  if (!match) throw new Error("Could not find IANA's Latest version link.");
  return assertReleaseVersion(match[1]);
}

export function releaseSourceUrls(release) {
  assertReleaseVersion(release);
  const base = "https://data.iana.org/time-zones/releases/";
  return {
    tzdata: `${base}tzdata${release}.tar.gz`,
    tzcode: `${base}tzcode${release}.tar.gz`,
  };
}

export function validateReleaseManifest(manifest) {
  const release = assertReleaseVersion(manifest?.release);
  const releaseDate = manifest.releaseDate;
  if (
    typeof releaseDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ||
    new Date(`${releaseDate}T00:00:00Z`).toISOString().slice(0, 10) !== releaseDate
  ) {
    throw new Error(`Invalid IANA release date: ${String(releaseDate)}`);
  }
  if (!/^[a-f0-9]{40}$/.test(manifest.releaseCommit || "")) {
    throw new Error("The IANA release manifest needs a 40-character git commit.");
  }
  const urls = releaseSourceUrls(release);
  const sourceKeys = Object.keys(manifest.sources || {}).sort();
  if (sourceKeys.join(",") !== "tzcode,tzdata") {
    throw new Error("The IANA release manifest needs tzdata and tzcode sources.");
  }
  for (const key of ["tzdata", "tzcode"]) {
    const source = manifest.sources[key];
    if (source.url !== urls[key]) {
      throw new Error(`Unexpected ${key} URL for IANA tzdb ${release}.`);
    }
    if (!/^[a-f0-9]{128}$/.test(source.sha512 || "")) {
      throw new Error(`Invalid ${key} SHA-512 for IANA tzdb ${release}.`);
    }
  }
  return manifest;
}

export function extractReleaseNotes(news, release) {
  assertReleaseVersion(release);
  const start = news.indexOf(`Release ${release} - `);
  if (start < 0) throw new Error(`No NEWS section for release ${release}.`);
  const remaining = news.slice(start);
  const next = remaining.slice(1).search(/\nRelease \d{4}[a-z] - /);
  return (next < 0 ? remaining : remaining.slice(0, next + 1)).trim();
}

export function parseGitTagCommit(output, release) {
  assertReleaseVersion(release);
  const lines = output.trim().split(/\r?\n/).filter(Boolean);
  const peeled = `${release}^{}`;
  let direct = null;
  let dereferenced = null;
  for (const line of lines) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (!/^[a-f0-9]{40}$/.test(sha || "")) continue;
    if (ref === `refs/tags/${peeled}`) dereferenced = sha;
    if (ref === `refs/tags/${release}`) direct = sha;
  }
  const commit = dereferenced || direct;
  if (!commit) {
    throw new Error(`No annotated or lightweight git tag found for ${release}.`);
  }
  return commit;
}

export function releaseBranchName(release) {
  assertReleaseVersion(release);
  return `automation/tzdb-${release}`;
}

export function compareRuleData(oldData, newData) {
  const allZones = [
    ...new Set([...Object.keys(oldData.zones), ...Object.keys(newData.zones)]),
  ].sort();
  const changed = [];
  const added = [];
  const removed = [];

  for (const zone of allZones) {
    if (!(zone in oldData.zones)) {
      added.push(zone);
    } else if (!(zone in newData.zones)) {
      removed.push(zone);
    } else {
      const oldTimeline = oldData.timelines[oldData.zones[zone]];
      const newTimeline = newData.timelines[newData.zones[zone]];
      if (JSON.stringify(oldTimeline) !== JSON.stringify(newTimeline)) changed.push(zone);
    }
  }
  return { changed, added, removed };
}

export function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

export async function fetchBytes(
  url,
  { attempts = 3, maxBytes = 5_000_000, timeoutMs = 45_000 } = {},
) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "timezone-helper-tzdb-release-check" },
      });
      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          throw new Error(`HTTP ${response.status} from ${url}`);
        }
        throw new Error(`Could not fetch ${url}: HTTP ${response.status}`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > maxBytes) {
        throw new Error(`Response from ${url} is larger than ${maxBytes} bytes.`);
      }
      return bytes;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(500 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

export async function fetchText(url, options) {
  return (await fetchBytes(url, options)).toString("utf8");
}
