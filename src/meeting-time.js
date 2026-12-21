import {
  SUPPORTED_FROM_MS,
  SUPPORTED_TO_MS,
  TimezoneRuleError,
  localPartsAt,
  offsetAt,
  transitionsBetween,
} from "./timezone-rules.js";

export class MeetingTimeError extends RangeError {
  constructor(code, message) {
    super(message);
    this.name = "MeetingTimeError";
    this.code = code;
  }
}

export function formatOffsetLabel(offsetSeconds) {
  const sign = offsetSeconds < 0 ? "−" : "+";
  const absolute = Math.abs(offsetSeconds);
  const hours = Math.floor(absolute / 3600);
  const minutes = Math.floor((absolute % 3600) / 60);
  const seconds = absolute % 60;

  return `UTC${sign}${pad2(hours)}:${pad2(minutes)}${seconds ? `:${pad2(seconds)}` : ""}`;
}

export function parseDateValue(dateValue) {
  if (typeof dateValue !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

export function parseTimeValue(timeValue) {
  if (typeof timeValue !== "string") return null;
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeValue);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] || 0);
  if (hour > 23 || minute > 59 || second > 59) return null;

  return { hour, minute, second };
}

export function formatDateValue(parts) {
  return `${String(parts.year).padStart(4, "0")}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function getTodayDateValue(zoneId, instantMs = Date.now()) {
  const parts = localPartsAt(instantMs, zoneId);
  return formatDateValue(parts);
}

export function addCalendarDays(dateValue, days) {
  const parts = parseDateValue(dateValue);
  if (!parts) throw new MeetingTimeError("INVALID_DATE", "Choose a valid calendar date.");

  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return formatDateValue({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

function dateKey(parts) {
  return parts.year * 10000 + parts.month * 100 + parts.day;
}

/**
 * Returns the UTC instants whose local wall time in zoneId matches exactly.
 * Status is one of valid, ambiguous, nonexistent, or out-of-range.
 */
export function resolveWallTime(dateValue, timeValue, zoneId) {
  const date = parseDateValue(dateValue);
  if (!date) {
    throw new MeetingTimeError("INVALID_DATE", "Choose a valid calendar date.");
  }

  const time = parseTimeValue(timeValue);
  if (!time) {
    throw new MeetingTimeError("INVALID_TIME", "Choose a valid local time.");
  }

  const localAsUtc = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    time.hour,
    time.minute,
    time.second,
  );
  const windowStart = Math.max(SUPPORTED_FROM_MS, localAsUtc - 48 * 3600 * 1000);
  const windowEnd = Math.min(SUPPORTED_TO_MS, localAsUtc + 48 * 3600 * 1000);

  if (windowStart >= windowEnd) {
    return { status: "out-of-range" };
  }

  const candidateOffsets = new Set();

  candidateOffsets.add(offsetAt(windowStart, zoneId));
  for (const transition of transitionsBetween(zoneId, windowStart, windowEnd)) {
    candidateOffsets.add(transition.offsetSeconds);
  }

  const choices = [];
  let outsideSupportedRange = false;

  for (const offsetSeconds of candidateOffsets) {
    const instantMs = localAsUtc - offsetSeconds * 1000;
    if (instantMs < SUPPORTED_FROM_MS || instantMs >= SUPPORTED_TO_MS) {
      outsideSupportedRange = true;
      continue;
    }

    const local = localPartsAt(instantMs, zoneId);
    if (
      local.year === date.year &&
      local.month === date.month &&
      local.day === date.day &&
      local.hour === time.hour &&
      local.minute === time.minute &&
      local.second === time.second
    ) {
      choices.push({ instantMs, offsetSeconds });
    }
  }

  const uniqueChoices = [
    ...new Map(choices.map((choice) => [choice.instantMs, choice])).values(),
  ].sort((a, b) => a.instantMs - b.instantMs);

  if (uniqueChoices.length === 0) {
    return {
      status: outsideSupportedRange ? "out-of-range" : "nonexistent",
    };
  }
  if (uniqueChoices.length === 1) {
    return { status: "valid", ...uniqueChoices[0] };
  }
  return { status: "ambiguous", choices: uniqueChoices };
}

/**
 * Returns one representative UTC instant on a local calendar date, preferring
 * midday. This avoids assuming local dates are monotonic around midnight DST
 * rollbacks while still distinguishing skipped dates from out-of-range dates.
 */
export function getReferenceDateSample(dateValue, zoneId) {
  const date = parseDateValue(dateValue);
  if (!date) {
    throw new MeetingTimeError("INVALID_DATE", "Choose a valid calendar date.");
  }

  const targetKey = dateKey(date);
  const firstSupportedKey = dateKey(localPartsAt(SUPPORTED_FROM_MS, zoneId));
  const lastSupportedKey = dateKey(localPartsAt(SUPPORTED_TO_MS - 1, zoneId));

  if (targetKey < firstSupportedKey || targetKey > lastSupportedKey) {
    throw new MeetingTimeError(
      "OUT_OF_RANGE",
      "The selected date is outside the supported time-zone rule range.",
    );
  }

  const hours = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (const hour of hours) {
    const resolution = resolveWallTime(dateValue, `${pad2(hour)}:00`, zoneId);
    if (resolution.status === "valid") return resolution.instantMs;
    if (resolution.status === "ambiguous") return resolution.choices[0].instantMs;
  }

  throw new MeetingTimeError(
    "NONEXISTENT_DATE",
    "That calendar date does not exist in the selected timezone.",
  );
}

export function formatTime12(hour, minute) {
  const suffix = hour < 12 ? "am" : "pm";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${pad2(minute)}${suffix}`;
}

function localDetails(parts) {
  return {
    ...parts,
    date: formatDateValue(parts),
    time24: `${pad2(parts.hour)}:${pad2(parts.minute)}`,
    time12: formatTime12(parts.hour, parts.minute),
    offsetLabel: formatOffsetLabel(parts.offsetSeconds),
  };
}

/**
 * Returns a normalized description of a meeting for one recipient timezone.
 */
export function describeMeetingInZone(startMs, durationMinutes, zoneId) {
  const endMs = startMs + durationMinutes * 60 * 1000;
  const start = localDetails(localPartsAt(startMs, zoneId));
  const end = localDetails(localPartsAt(endMs, zoneId));

  return {
    zoneId,
    startMs,
    endMs,
    durationMinutes,
    start,
    end,
    sameLocalDate: start.date === end.date,
    offsetChanged: start.offsetSeconds !== end.offsetSeconds,
  };
}

export function formatLocalRange(detail, { include12Hour = false } = {}) {
  const start = detail.start;
  const end = detail.end;

  if (detail.sameLocalDate) {
    const time =
      include12Hour
        ? `${start.time24}-${end.time24} (${start.time12}-${end.time12})`
        : `${start.time24}-${end.time24}`;
    const offsets = detail.offsetChanged
      ? `${start.offsetLabel} → ${end.offsetLabel}`
      : start.offsetLabel;
    return `${start.date} ${time} (${offsets})`;
  }

  const startTime = include12Hour ? `${start.time24} (${start.time12})` : start.time24;
  const endTime = include12Hour ? `${end.time24} (${end.time12})` : end.time24;
  return `${start.date} ${startTime} (${start.offsetLabel}) – ${end.date} ${endTime} (${end.offsetLabel})`;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function isMeetingTimeError(error) {
  return error instanceof MeetingTimeError || error instanceof TimezoneRuleError;
}
