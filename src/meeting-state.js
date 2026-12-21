import { getTodayDateValue, parseDateValue, parseTimeValue } from "./meeting-time.js";
import { SCORING_POLICY_VERSION } from "./meeting-scoring.js";
import { getRuleMetadata, hasZone } from "./timezone-rules.js";

export const STATE_VERSION = 2;
export const DURATION_OPTIONS = [30, 45, 60, 90, 120];
export const MAX_PARTICIPANTS = 999;
export const DEFAULT_DURATION_MINUTES = 60;
export const V2_HASH_PREFIX = "#/v2/?";

const V2_PARAMETERS = new Set([
  "zone",
  "date",
  "minutes",
  "time",
  "fold",
  "scoring",
  "cities",
  "rules",
]);

function issue(code, message) {
  return { code, message };
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCitySlug(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_]*$/.test(value);
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_PARTICIPANTS;
}

export function makeDefaultMeetingState({
  referenceZone = "UTC",
  nowMs = Date.now(),
} = {}) {
  const zone = hasZone(referenceZone) ? referenceZone : "UTC";
  return {
    version: STATE_VERSION,
    referenceZone: zone,
    date: getTodayDateValue(zone, nowMs),
    durationMinutes: DEFAULT_DURATION_MINUTES,
    proposedTime: null,
    foldOccurrence: null,
    cities: [],
    scoringPolicy: SCORING_POLICY_VERSION,
    ruleVersion: getRuleMetadata().release,
  };
}

export function normalizeMeetingState(candidate, { cityExists = () => true } = {}) {
  const issues = [];

  if (!isPlainObject(candidate)) {
    return {
      state: null,
      issues: [issue("invalid-state", "The meeting state is not an object.")],
    };
  }

  if (candidate.version !== STATE_VERSION) {
    issues.push(
      issue(
        "unsupported-version",
        "This meeting state uses an unsupported format or version.",
      ),
    );
  }

  const referenceZone = candidate.referenceZone;
  if (typeof referenceZone !== "string" || !hasZone(referenceZone)) {
    issues.push(
      issue(
        "invalid-zone",
        "The meeting reference timezone is missing or not in the bundled IANA rules.",
      ),
    );
  }

  const date = candidate.date;
  if (typeof date !== "string" || !parseDateValue(date)) {
    issues.push(issue("invalid-date", "The meeting date is missing or invalid."));
  }

  const durationMinutes = candidate.durationMinutes;
  if (
    !Number.isInteger(durationMinutes) ||
    !DURATION_OPTIONS.includes(durationMinutes)
  ) {
    issues.push(
      issue(
        "invalid-duration",
        "The meeting length must be one of 30, 45, 60, 90, or 120 minutes.",
      ),
    );
  }

  const proposedTime =
    candidate.proposedTime === undefined ? null : candidate.proposedTime;
  if (proposedTime !== null) {
    if (
      typeof proposedTime !== "string" ||
      !/^\d{2}:\d{2}$/.test(proposedTime) ||
      !parseTimeValue(proposedTime)
    ) {
      issues.push(
        issue(
          "invalid-time",
          "The proposed time must be a valid 24-hour local time (HH:MM).",
        ),
      );
    }
  }

  const foldOccurrence =
    candidate.foldOccurrence === undefined ? null : candidate.foldOccurrence;
  if (
    foldOccurrence !== null &&
    foldOccurrence !== "earlier" &&
    foldOccurrence !== "later"
  ) {
    issues.push(
      issue(
        "invalid-fold",
        "A fold occurrence must be either earlier or later.",
      ),
    );
  }
  if (foldOccurrence !== null && proposedTime === null) {
    issues.push(
      issue(
        "fold-without-time",
        "The state specifies a fold occurrence without a proposed time.",
      ),
    );
  }

  const scoringPolicy =
    candidate.scoringPolicy === undefined ? null : candidate.scoringPolicy;
  if (
    scoringPolicy !== null &&
    (typeof scoringPolicy !== "string" || !scoringPolicy.trim())
  ) {
    issues.push(
      issue(
        "invalid-scoring-policy",
        "The meeting state contains an invalid scoring policy identifier.",
      ),
    );
  }

  const cities = candidate.cities;
  const normalizedCities = [];
  if (!Array.isArray(cities)) {
    issues.push(issue("invalid-cities", "The participant list is missing or invalid."));
  } else {
    const seen = new Set();
    for (const city of cities) {
      if (
        !isPlainObject(city) ||
        !isCitySlug(city.slug) ||
        !isCount(city.people)
      ) {
        issues.push(
          issue(
            "invalid-city",
            "The participant list contains an invalid city or participant count.",
          ),
        );
        continue;
      }
      if (seen.has(city.slug)) {
        issues.push(
          issue(
            "duplicate-city",
            `The meeting state lists the city "${city.slug}" more than once.`,
          ),
        );
        continue;
      }
      if (!cityExists(city.slug)) {
        issues.push(
          issue(
            "unknown-city",
            `The meeting state refers to an unknown city: "${city.slug}".`,
          ),
        );
        continue;
      }
      seen.add(city.slug);
      normalizedCities.push({ slug: city.slug, people: city.people });
    }
  }

  const ruleVersion = candidate.ruleVersion;
  if (typeof ruleVersion !== "string" || !ruleVersion.trim()) {
    issues.push(
      issue(
        "invalid-rule-version",
        "The meeting state is missing the time-zone rules version.",
      ),
    );
  }

  if (issues.length) return { state: null, issues };

  return {
    state: {
      version: STATE_VERSION,
      referenceZone,
      date,
      durationMinutes,
      proposedTime,
      foldOccurrence,
      scoringPolicy,
      cities: normalizedCities,
      ruleVersion,
    },
    issues: [],
  };
}

function serializeCities(cities) {
  return cities.map(city => `${city.slug}:${city.people}`).join(",");
}

export function serializeMeetingState(state) {
  const normalized = normalizeMeetingState(state);
  if (!normalized.state) {
    throw new RangeError(
      normalized.issues[0]?.message || "The meeting state is invalid.",
    );
  }

  const value = normalized.state;
  const params = new URLSearchParams();
  params.set("zone", value.referenceZone);
  params.set("date", value.date);
  params.set("minutes", String(value.durationMinutes));
  if (value.proposedTime !== null) params.set("time", value.proposedTime);
  if (value.foldOccurrence !== null) params.set("fold", value.foldOccurrence);
  if (value.scoringPolicy !== null) params.set("scoring", value.scoringPolicy);
  params.set("cities", serializeCities(value.cities));
  params.set("rules", value.ruleVersion);

  return `${V2_HASH_PREFIX}${params.toString()}`;
}

function parseV2CityList(value, cityExists, issues) {
  if (value === "") return [];

  const cities = [];
  const seen = new Set();

  for (const token of value.split(",")) {
    const parts = token.split(":");
    const slug = parts[0];
    const countText = parts[1];

    if (
      parts.length !== 2 ||
      !isCitySlug(slug) ||
      !/^(0|[1-9]\d*)$/.test(countText || "")
    ) {
      issues.push(
        issue(
          "invalid-city-token",
          "The meeting link contains an invalid city participant entry.",
        ),
      );
      continue;
    }

    const people = Number(countText);
    if (!isCount(people)) {
      issues.push(
        issue(
          "invalid-count",
          `Participant counts must be whole numbers from 0 to ${MAX_PARTICIPANTS}.`,
        ),
      );
      continue;
    }
    if (seen.has(slug)) {
      issues.push(
        issue(
          "duplicate-city",
          `The meeting link lists the city "${slug}" more than once.`,
        ),
      );
      continue;
    }
    if (!cityExists(slug)) {
      issues.push(
        issue("unknown-city", `The meeting link refers to an unknown city: "${slug}".`),
      );
      continue;
    }

    seen.add(slug);
    cities.push({ slug, people });
  }

  return cities;
}

function parseV2(hash, cityExists) {
  if (!hash.startsWith("#/v2/")) {
    return {
      kind: "invalid",
      state: null,
      issues: [issue("unsupported-format", "This meeting link format is not recognised.")],
      missing: [],
    };
  }

  const query = hash.slice(V2_HASH_PREFIX.length);
  if (!hash.startsWith(V2_HASH_PREFIX)) {
    return {
      kind: "invalid",
      state: null,
      issues: [issue("unsupported-format", "This meeting link is missing its versioned query.")],
      missing: [],
    };
  }

  const params = new URLSearchParams(query);
  const issues = [];
  const keys = [...params.keys()];
  const seenKeys = new Set();
  for (const key of keys) {
    if (seenKeys.has(key)) {
      issues.push(issue("duplicate-parameter", `The meeting link repeats the "${key}" parameter.`));
    }
    seenKeys.add(key);
    if (!V2_PARAMETERS.has(key)) {
      issues.push(
        issue("unknown-parameter", `The meeting link contains an unknown "${key}" parameter.`),
      );
    }
  }

  for (const [key, label] of [
    ["zone", "reference timezone"],
    ["date", "meeting date"],
    ["minutes", "meeting length"],
    ["cities", "participant list"],
    ["rules", "time-zone rules version"],
  ]) {
    if (!params.has(key)) {
      issues.push(issue("missing-parameter", `The meeting link is missing the ${label}.`));
    }
  }

  const minutesText = params.get("minutes");
  let durationMinutes = Number.NaN;
  if (minutesText !== null && /^\d+$/.test(minutesText)) {
    durationMinutes = Number(minutesText);
  }

  let proposedTime = params.get("time");
  if (proposedTime === "") proposedTime = null;

  let foldOccurrence = params.get("fold");
  if (foldOccurrence === "") foldOccurrence = null;

  let scoringPolicy = params.get("scoring");
  if (scoringPolicy === "") scoringPolicy = null;
  const hasScoringPolicy = params.has("scoring");

  const cities = params.has("cities")
    ? parseV2CityList(params.get("cities"), cityExists, issues)
    : [];

  const normalized = normalizeMeetingState(
    {
      version: STATE_VERSION,
      referenceZone: params.get("zone"),
      date: params.get("date"),
      durationMinutes,
      proposedTime,
      foldOccurrence,
      scoringPolicy,
      cities,
      ruleVersion: params.get("rules"),
    },
    { cityExists },
  );
  issues.push(...normalized.issues);

  if (issues.length || !normalized.state) {
    return { kind: "invalid", state: null, issues, missing: [] };
  }

  return {
    kind: "v2",
    state: normalized.state,
    issues: [],
    missing: hasScoringPolicy ? [] : ["scoring policy"],
  };
}

function parseLegacyCityList(rest, cityExists, issues) {
  const cities = [];
  const seen = new Set();
  const tokens = rest.split("/").filter(Boolean);

  for (const rawToken of tokens) {
    let token = rawToken;
    try {
      token = decodeURIComponent(rawToken);
    } catch {
      issues.push(
        issue("legacy-invalid-token", "A legacy city entry could not be decoded and was skipped."),
      );
      continue;
    }

    const parts = token.split(":");
    if (
      parts.length > 2 ||
      !isCitySlug(parts[0]) ||
      (parts.length === 2 && !/^\d+$/.test(parts[1]))
    ) {
      issues.push(
        issue(
          "legacy-invalid-token",
          `A legacy city entry ("${token}") was invalid and was skipped.`,
        ),
      );
      continue;
    }

    const slug = parts[0];
    const people = parts.length === 2 ? Number(parts[1]) : 1;

    if (!isCount(people)) {
      issues.push(
        issue(
          "legacy-invalid-count",
          `A legacy participant count for "${slug}" was out of range and that city was skipped.`,
        ),
      );
      continue;
    }
    if (seen.has(slug)) {
      issues.push(
        issue(
          "legacy-duplicate-city",
          `The legacy link repeated "${slug}"; the duplicate was ignored.`,
        ),
      );
      continue;
    }
    if (!cityExists(slug)) {
      issues.push(
        issue(
          "legacy-unknown-city",
          `The legacy link referred to an unknown city "${slug}", which was skipped.`,
        ),
      );
      continue;
    }

    seen.add(slug);
    cities.push({ slug, people });
  }

  return cities;
}

function parseLegacy(hash, { cityExists, defaultReferenceZone, nowMs, currentRuleVersion }) {
  const issues = [];
  let rest = "";

  if (hash === "#/utc") {
    rest = "";
  } else if (hash.startsWith("#/utc/")) {
    rest = hash.slice("#/utc/".length);
  } else {
    return {
      kind: "invalid",
      state: null,
      issues: [issue("unsupported-format", "This meeting link format is not recognised.")],
      missing: [],
    };
  }

  const zone = hasZone(defaultReferenceZone) ? defaultReferenceZone : "UTC";
  const cities = parseLegacyCityList(rest, cityExists, issues);
  const state = {
    version: STATE_VERSION,
    referenceZone: zone,
    date: getTodayDateValue(zone, nowMs),
    durationMinutes: DEFAULT_DURATION_MINUTES,
    proposedTime: null,
    foldOccurrence: null,
    cities,
    scoringPolicy: SCORING_POLICY_VERSION,
    ruleVersion: currentRuleVersion,
  };

  return {
    kind: "legacy",
    state,
    issues,
    missing: [
      "reference timezone",
      "meeting date",
      "meeting length",
      "proposed time",
      "time-zone rules version",
      "scoring policy",
    ],
  };
}

/**
 * Parse either the versioned link format or the pre-#15 city-only format.
 * A valid v2 link is authoritative. Legacy links load with explicit defaults
 * and a list of settings that legacy links never encoded.
 */
export function parseMeetingHash(
  hash,
  {
    cityExists = () => true,
    defaultReferenceZone = "UTC",
    currentRuleVersion = getRuleMetadata().release,
    nowMs = Date.now(),
  } = {},
) {
  if (typeof hash !== "string" || hash === "" || hash === "#") {
    return { kind: "empty", state: null, issues: [], missing: [] };
  }
  if (hash.startsWith("#/v2/")) {
    return parseV2(hash, cityExists);
  }
  if (hash === "#/utc" || hash.startsWith("#/utc/")) {
    return parseLegacy(hash, {
      cityExists,
      defaultReferenceZone,
      nowMs,
      currentRuleVersion,
    });
  }
  return {
    kind: "invalid",
    state: null,
    issues: [issue("unsupported-format", "This meeting link format is not recognised.")],
    missing: [],
  };
}

export function serializeStoredMeetingState(state) {
  return JSON.stringify(state);
}

export function parseStoredMeetingState(raw, { cityExists = () => true } = {}) {
  if (typeof raw !== "string" || !raw.trim()) {
    return { state: null, issues: [issue("storage-empty", "No saved meeting state was found.")] };
  }

  let candidate;
  try {
    candidate = JSON.parse(raw);
  } catch {
    return {
      state: null,
      issues: [issue("storage-corrupt", "Saved meeting settings could not be read.")],
    };
  }

  return normalizeMeetingState(candidate, { cityExists });
}
