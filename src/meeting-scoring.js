import { localPartsAt, transitionsBetween } from "./timezone-rules.js";

export const SCORING_POLICY_VERSION = "minute-burden-v1";

export const CATEGORY_WEIGHTS = Object.freeze({
  good: 0,
  ok: 1,
  poor: 3,
  terrible: 6,
});

export const CATEGORY_DESCRIPTIONS = Object.freeze({
  good: "within 09:00–17:00",
  ok: "early/late (07:00–09:00 or 17:00–21:00)",
  poor: "less convenient (05:00–07:00 or 21:00–23:00)",
  terrible: "overnight (23:00–05:00)",
});

export const SCORING_POLICY_SUMMARY =
  "Burden points per minute of local time: 0 within 09:00–17:00, 1 for 07:00–09:00 or 17:00–21:00, 3 for 05:00–07:00 or 21:00–23:00, and 6 for 23:00–05:00. Each participant's burden is multiplied by their city count. Rank by total weighted burden, then worst individual burden, then earlier UTC start.";

const CATEGORY_BY_HOUR = Array.from({ length: 24 }, (_, hour) => {
  if (hour >= 9 && hour < 17) return "good";
  if ((hour >= 7 && hour < 9) || (hour >= 17 && hour < 21)) return "ok";
  if ((hour >= 5 && hour < 7) || (hour >= 21 && hour < 23)) return "poor";
  return "terrible";
});

export function classifyHour(hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError("Hour must be an integer from 0 to 23.");
  }
  return CATEGORY_BY_HOUR[hour];
}

function emptyMinutes() {
  return { good: 0, ok: 0, poor: 0, terrible: 0 };
}

function addHoursWithinOffset(cursor, limit, zoneId, milliseconds) {
  let current = cursor;

  while (current < limit) {
    const local = localPartsAt(current, zoneId);
    const localMs = current + local.offsetSeconds * 1000;
    const msIntoHour = ((localMs % 3600000) + 3600000) % 3600000;
    const next = Math.min(limit, current + (3600000 - msIntoHour));

    milliseconds[classifyHour(local.hour)] += next - current;
    current = next;
  }
}

/**
 * Measure the complete elapsed meeting interval in local clock bands.
 * Offset changes split an interval without counting skipped or repeated
 * wall-clock labels twice.
 */
export function measureMinutesInZone(zoneId, startMs, durationMinutes) {
  const endMs = startMs + durationMinutes * 60 * 1000;
  const milliseconds = emptyMinutes();
  const boundaries = transitionsBetween(zoneId, startMs, endMs).map(
    transition => transition.instantMs
  );
  const points = [...boundaries, endMs];
  let cursor = startMs;

  for (const boundary of points) {
    if (boundary > cursor) {
      addHoursWithinOffset(cursor, boundary, zoneId, milliseconds);
      cursor = boundary;
    }
  }

  return {
    good: milliseconds.good / 60000,
    ok: milliseconds.ok / 60000,
    poor: milliseconds.poor / 60000,
    terrible: milliseconds.terrible / 60000,
  };
}

export function getMeetingCategory(minutes) {
  if (minutes.terrible > 0) return "terrible";
  if (minutes.poor > 0) return "poor";
  if (minutes.ok > 0) return "ok";
  return "good";
}

export function burdenPerPerson(minutes) {
  return Object.keys(CATEGORY_WEIGHTS).reduce(
    (total, category) =>
      total + minutes[category] * CATEGORY_WEIGHTS[category],
    0
  );
}

export function formatMinutes(minutes) {
  const rounded = Math.round(minutes * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatBurdenPoints(points) {
  return formatMinutes(points);
}

export function describeScoreBreakdown(minutes) {
  return ["good", "ok", "poor", "terrible"]
    .filter(category => minutes[category] > 0)
    .map(
      category =>
        `${formatMinutes(minutes[category])} min ${CATEGORY_DESCRIPTIONS[category]}`
    )
    .join("; ");
}

export function meetingScoreLabel(minutes) {
  const category = getMeetingCategory(minutes);
  if (category === "good") {
    return `all ${formatMinutes(minutes.good)} min within 09:00–17:00`;
  }
  if (category === "ok") {
    return `${formatMinutes(minutes.ok)} min outside 09:00–17:00`;
  }
  if (category === "poor") {
    return `${formatMinutes(minutes.poor)} min in less convenient hours`;
  }
  return `${formatMinutes(minutes.terrible)} min overnight (23:00–05:00)`;
}

/**
 * Returns per-person burden and the complete local-clock breakdown.
 */
export function scoreMeetingInZone(zoneId, startMs, durationMinutes) {
  const minutes = measureMinutesInZone(zoneId, startMs, durationMinutes);
  const category = getMeetingCategory(minutes);

  return {
    zoneId,
    startMs,
    endMs: startMs + durationMinutes * 60 * 1000,
    durationMinutes,
    minutes,
    category,
    label: meetingScoreLabel(minutes),
    breakdown: describeScoreBreakdown(minutes),
    burdenPerPerson: burdenPerPerson(minutes),
  };
}

/**
 * Aggregate the per-city scores that make up one candidate option.
 * Entries with people <= 0 are ignored entirely.
 */
export function summarizeMeetingScores(entries) {
  let totalParticipants = 0;
  let participantsAffected = 0;
  let totalWeightedBurden = 0;
  let worstIndividualBurden = 0;

  for (const entry of entries) {
    const people = Number(entry.people) || 0;
    if (people <= 0) continue;

    totalParticipants += people;
    totalWeightedBurden += entry.scoring.burdenPerPerson * people;
    worstIndividualBurden = Math.max(
      worstIndividualBurden,
      entry.scoring.burdenPerPerson
    );
    if (entry.scoring.burdenPerPerson > 0) participantsAffected += people;
  }

  return {
    totalParticipants,
    participantsAffected,
    totalWeightedBurden,
    worstIndividualBurden,
  };
}

/**
 * Deterministic ordering: minimum total weighted burden, then minimum worst
 * individual burden, then earliest UTC start.
 */
export function compareMeetingChoices(a, b) {
  return (
    a.totalWeightedBurden - b.totalWeightedBurden ||
    a.worstIndividualBurden - b.worstIndividualBurden ||
    a.startMs - b.startMs
  );
}
