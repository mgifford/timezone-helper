import { RULE_METADATA, TIMEZONE_RULES_DATA } from "./timezone-rules-data.js";

const ZONES = TIMEZONE_RULES_DATA.zones;
const TIMELINES = TIMEZONE_RULES_DATA.timelines;

export const SUPPORTED_FROM_MS = Date.parse(RULE_METADATA.supportedFrom);
export const SUPPORTED_TO_MS = Date.parse(RULE_METADATA.supportedTo);

export class TimezoneRuleError extends RangeError {
  constructor(code, message) {
    super(message);
    this.name = "TimezoneRuleError";
    this.code = code;
  }
}

function getTimeline(zoneId) {
  if (typeof zoneId !== "string" || !Object.hasOwn(ZONES, zoneId)) {
    throw new TimezoneRuleError(
      "UNKNOWN_ZONE",
      `Unknown IANA time zone: "${String(zoneId)}".`,
    );
  }

  return TIMELINES[ZONES[zoneId]];
}

function assertInstant(instantMs) {
  if (!Number.isFinite(instantMs)) {
    throw new TimezoneRuleError(
      "INVALID_INSTANT",
      "The requested time is not a valid instant.",
    );
  }

  if (instantMs < SUPPORTED_FROM_MS || instantMs >= SUPPORTED_TO_MS) {
    throw new TimezoneRuleError(
      "OUT_OF_RANGE",
      `Supported rule range is ${RULE_METADATA.supportedFrom} through 2100-12-31 UTC.`,
    );
  }
}

function stateAt(timeline, instantMs) {
  const transitions = timeline[2];
  let low = 0;
  let high = transitions.length;

  while (low < high) {
    const middle = (low + high) >> 1;
    if (transitions[middle][0] * 1000 <= instantMs) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  const transition = transitions[low - 1];
  if (!transition) {
    return {
      offsetSeconds: timeline[0],
      isDst: timeline[1] === 1,
    };
  }

  return {
    offsetSeconds: transition[1],
    isDst: transition[2] === 1,
  };
}

export function getRuleMetadata() {
  return {
    ...RULE_METADATA,
    sources: {
      tzdata: { ...RULE_METADATA.sources.tzdata },
      tzcode: { ...RULE_METADATA.sources.tzcode },
    },
  };
}

export function hasZone(zoneId) {
  return typeof zoneId === "string" && Object.hasOwn(ZONES, zoneId);
}

export function getZoneIdentifiers() {
  return Object.keys(ZONES).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Returns the UTC offset in seconds at an instant. Positive values are east
 * of UTC. The supported interval is [SUPPORTED_FROM_MS, SUPPORTED_TO_MS).
 */
export function offsetAt(instantMs, zoneId) {
  assertInstant(instantMs);
  return stateAt(getTimeline(zoneId), instantMs).offsetSeconds;
}

/**
 * Returns the local calendar fields and state at an instant.
 */
export function localPartsAt(instantMs, zoneId) {
  assertInstant(instantMs);
  const state = stateAt(getTimeline(zoneId), instantMs);
  const localDate = new Date(instantMs + state.offsetSeconds * 1000);

  return {
    year: localDate.getUTCFullYear(),
    month: localDate.getUTCMonth() + 1,
    day: localDate.getUTCDate(),
    hour: localDate.getUTCHours(),
    minute: localDate.getUTCMinutes(),
    second: localDate.getUTCSeconds(),
    offsetSeconds: state.offsetSeconds,
    isDst: state.isDst,
  };
}

export function isDstAt(instantMs, zoneId) {
  assertInstant(instantMs);
  return stateAt(getTimeline(zoneId), instantMs).isDst;
}

/**
 * Returns transitions at or after startMs and before endMs. Each result gives
 * the offset and DST state immediately after that transition.
 */
export function transitionsBetween(zoneId, startMs, endMs) {
  const timeline = getTimeline(zoneId);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new TimezoneRuleError(
      "INVALID_RANGE",
      "Transition range bounds must be valid instants.",
    );
  }
  if (
    startMs < SUPPORTED_FROM_MS ||
    startMs > SUPPORTED_TO_MS ||
    endMs < SUPPORTED_FROM_MS ||
    endMs > SUPPORTED_TO_MS ||
    endMs < startMs
  ) {
    throw new TimezoneRuleError(
      "OUT_OF_RANGE",
      `Transition bounds must be ordered instants within ${RULE_METADATA.supportedFrom} and 2101-01-01 UTC.`,
    );
  }

  return timeline[2]
    .filter(([instantSeconds]) => {
      const instantMs = instantSeconds * 1000;
      return instantMs >= startMs && instantMs < endMs;
    })
    .map(([instantSeconds, offsetSeconds, isDst]) => ({
      instantMs: instantSeconds * 1000,
      offsetSeconds,
      isDst: isDst === 1,
    }));
}
