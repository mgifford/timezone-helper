// Configuration
const CITIES_URL = "data/timezones-complete.json";
const STORAGE_KEY = "global-meeting-helper-v2";
const LEGACY_STORAGE_KEY = "global-meeting-helper-v1";
const THEME_STORAGE_KEY = "global-meeting-helper-theme";
let timeZoneRules = null;
let meetingTime = null;
let meetingStateModule = null;
let meetingScoring = null;
let worldMap = null;
let worldLandPath = null;
let worldLandPathPromise = null;
let worldLandPathFailed = false;
let currentMeetingState = null;
let activeFoldKey = "";
let selectedFoldInstantMs = null;

// In-memory state
let allCities = [];              // all cities from JSON
let citiesInPoll = [];           // selected cities (time zones / cities)

// User timezone
function detectUserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const USER_TZ = detectUserTimezone();

// Theme management
let currentThemePreference = "system";

function readThemePreference() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "system" || stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Theme preferences are optional; continue with the system preference.
  }
  return "system";
}

function applyThemePreference(preference) {
  const resolvedTheme =
    preference === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : preference;

  document.documentElement.setAttribute("data-theme", resolvedTheme);
  document.documentElement.setAttribute("data-theme-preference", preference);

  const themeSelect = document.getElementById("themePreference");
  if (themeSelect && themeSelect.value !== preference) {
    themeSelect.value = preference;
  }
}

function setThemePreference(preference) {
  currentThemePreference =
    preference === "system" || preference === "light" || preference === "dark"
      ? preference
      : "system";
  applyThemePreference(currentThemePreference);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, currentThemePreference);
  } catch {
    // The theme still applies for this page even when storage is denied.
  }
}

function initTheme() {
  currentThemePreference = readThemePreference();
  applyThemePreference(currentThemePreference);

  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const handleSystemThemeChange = () => {
    if (currentThemePreference === "system") applyThemePreference("system");
  };
  if (systemTheme.addEventListener) {
    systemTheme.addEventListener("change", handleSystemThemeChange);
  } else if (systemTheme.addListener) {
    systemTheme.addListener(handleSystemThemeChange);
  }
}

// Utility
function pad2(n) {
  return n.toString().padStart(2, "0");
}

function requireTimeZoneRules() {
  if (!timeZoneRules) {
    throw new Error("Time-zone rules are not loaded.");
  }
  return timeZoneRules;
}

function requireMeetingTime() {
  if (!meetingTime) {
    throw new Error("Meeting time helpers are not loaded.");
  }
  return meetingTime;
}

function requireMeetingState() {
  if (!meetingStateModule) {
    throw new Error("Meeting state helpers are not loaded.");
  }
  return meetingStateModule;
}

function requireMeetingScoring() {
  if (!meetingScoring) {
    throw new Error("Meeting scoring helpers are not loaded.");
  }
  return meetingScoring;
}

function formatOffsetLabel(offsetSeconds) {
  return requireMeetingTime().formatOffsetLabel(offsetSeconds);
}

function findCityForTimeZone(tz) {
  if (!tz) return null;

  // Exact primary-zone match first.
  let matches = allCities.filter(c => c.tz === tz);
  if (matches.length) {
    return matches[0];
  }

  // The browser may return a canonical alias (for example Asia/Calcutta).
  matches = allCities.filter(c => c.identifiers.includes(tz));
  if (matches.length) {
    return matches[0];
  }

  // Fallback: case-insensitive match against primary zones and aliases.
  const lower = tz.toLowerCase();
  matches = allCities.filter(
    c => c.tz.toLowerCase() === lower ||
      c.identifiers.some(identifier => identifier.toLowerCase() === lower)
  );
  if (matches.length) {
    return matches[0];
  }

  return null;
}

function showError(msg) {
  const el = document.getElementById("loadError");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
}

function clearError() {
  const el = document.getElementById("loadError");
  if (!el) return;
  el.textContent = "";
  el.style.display = "none";
}

function slugifyCity(name, countryCode) {
  if (!name) {
    name = "city";
  }
  let s = String(name).trim().toLowerCase();

  // remove common apostrophes
  s = s.replace(/['’]/g, "");

  // replace non alphanumerics with a single underscore
  let out = [];
  let prevUnderscore = false;
  for (const ch of s) {
    if (/[a-z0-9]/.test(ch)) {
      out.push(ch);
      prevUnderscore = false;
    } else {
      if (!prevUnderscore) {
        out.push("_");
        prevUnderscore = true;
      }
    }
  }
  let slug = out.join("").replace(/^_+|_+$/g, "");
  if (!slug) {
    slug = "city";
  }
  if (countryCode) {
    slug += "_" + String(countryCode).toLowerCase();
  }
  return slug;
}

function initUserTimezoneInfo() {
  const rules = requireTimeZoneRules();
  const metadata = rules.getRuleMetadata();
  const fromYear = metadata.supportedFrom.slice(0, 4);
  const toYear = String(Number(metadata.supportedTo.slice(0, 4)) - 1);

  const rulesInfo = document.getElementById("timeZoneRulesInfo");
  if (rulesInfo) {
    rulesInfo.textContent = `Time zone rules: IANA ${metadata.release}; supported ${fromYear}–${toYear} (UTC).`;
  }
}

// 1. Load cities JSON based on new structure
async function loadCitiesJson() {
  try {
    const res = await fetch(CITIES_URL, { cache: "no-store" });
    if (!res.ok) {
      throw new Error("HTTP " + res.status + " while loading " + CITIES_URL);
    }
    const data = await res.json();
    if (!Array.isArray(data)) {
      throw new Error("timezones-with-latlon file must be an array");
    }

    allCities = data.map(entry => {
      const name = entry.city || entry.tz || "Unknown";
      const countryCode = entry.countryCode || "";
      const country = String(entry.country || countryCode || "");
      const tz = entry.tz || entry.timezone || "";
      const identifiers = Array.isArray(entry.identifiers)
        ? entry.identifiers.map(String)
        : [String(tz)];

      const lat =
        typeof entry.lat === "number" && Number.isFinite(entry.lat)
          ? entry.lat
          : null;
      const lon =
        typeof entry.lon === "number" && Number.isFinite(entry.lon)
          ? entry.lon
          : null;

      const displayName = countryCode ? `${name}, ${countryCode}` : String(name);

      return {
        slug: slugifyCity(name, countryCode),
        name: String(name),
        displayName,
        country,
        countryCode: String(countryCode),
        tz: String(tz),
        identifiers,
        lat,
        lon,
        people: 1
      };
    });

    populateCityDatalist();
    clearError();
  } catch (e) {
    console.error(e);
    showError("Failed to load " + CITIES_URL + ": " + e.message);
  }
}

// 2. Autocomplete list
function populateCityDatalist() {
  const dl = document.getElementById("cityDatalist");
  if (!dl) return;
  dl.innerHTML = "";
  allCities.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c.displayName;
    dl.appendChild(opt);
  });
}

// 3. Versioned meeting state (URL, storage, and calculations)

function cityExistsBySlug(slug) {
  return allCities.some(city => city.slug === slug);
}

function formatStateIssues(issues) {
  return issues.map(item => item.message).join(" ");
}

function compareCityLongitude(a, b) {
  const aLon = Number.isFinite(a.lon) ? a.lon : -Infinity;
  const bLon = Number.isFinite(b.lon) ? b.lon : -Infinity;
  if (aLon === bLon) return 0;
  return bLon - aLon;
}

function setStateStatus(message) {
  const el = document.getElementById("stateStatus");
  if (el) el.textContent = message;
}

function setResultsStatus(message) {
  const el = document.getElementById("resultsStatus");
  if (el) el.textContent = message;
}

function setActionStatus(message) {
  const el = document.getElementById("actionStatus");
  if (el) el.textContent = message;
}

function getSelectedFoldOccurrence(settings) {
  if (
    selectedFoldInstantMs === null ||
    !settings.timeEnabled ||
    !settings.timeValue
  ) {
    return null;
  }

  try {
    const resolution = requireMeetingTime().resolveWallTime(
      settings.dateValue,
      settings.timeValue,
      settings.referenceZone
    );
    if (resolution.status !== "ambiguous") return null;
    if (resolution.choices[0]?.instantMs === selectedFoldInstantMs) return "earlier";
    if (resolution.choices[1]?.instantMs === selectedFoldInstantMs) return "later";
  } catch {
    // Validation is shown by the meeting form.
  }

  return null;
}

function getFoldInstantForOccurrence(state) {
  if (state.foldOccurrence === null || state.proposedTime === null) return null;

  try {
    const resolution = requireMeetingTime().resolveWallTime(
      state.date,
      state.proposedTime,
      state.referenceZone
    );
    if (resolution.status !== "ambiguous") return null;
    const index = state.foldOccurrence === "earlier" ? 0 : 1;
    return resolution.choices[index]?.instantMs ?? null;
  } catch {
    return null;
  }
}

function validateMeetingStateForRuntime(candidate) {
  const normalized = requireMeetingState().normalizeMeetingState(candidate, {
    cityExists: cityExistsBySlug
  });
  if (!normalized.state) return normalized;

  if (normalized.state.foldOccurrence !== null) {
    try {
      const resolution = requireMeetingTime().resolveWallTime(
        normalized.state.date,
        normalized.state.proposedTime,
        normalized.state.referenceZone
      );
      if (resolution.status !== "ambiguous") {
        return {
          state: null,
          issues: [
            {
              code: "fold-not-applicable",
              message:
                "This meeting link chooses a fold occurrence, but that local time is not repeated under the bundled time-zone rules."
            }
          ]
        };
      }
    } catch (error) {
      if (requireMeetingTime().isMeetingTimeError(error)) {
        return {
          state: null,
          issues: [{ code: "invalid-state-time", message: error.message }]
        };
      }
      throw error;
    }
  }

  return normalized;
}

function captureMeetingState() {
  const settings = getMeetingSettings();
  const proposedTime =
    settings.timeEnabled && settings.timeValue ? settings.timeValue : null;

  return {
    version: requireMeetingState().STATE_VERSION,
    referenceZone: settings.referenceZone,
    date: settings.dateValue,
    durationMinutes: settings.lengthMinutes,
    proposedTime,
    foldOccurrence: getSelectedFoldOccurrence(settings),
    scoringPolicy: requireMeetingScoring().SCORING_POLICY_VERSION,
    cities: citiesInPoll.map(city => ({
      slug: city.slug,
      people: Number(city.people)
    })),
    ruleVersion: requireTimeZoneRules().getRuleMetadata().release
  };
}

function getValidMeetingStateFromControls() {
  return validateMeetingStateForRuntime(captureMeetingState());
}

function getMeetingSettingsForState(state) {
  return {
    dateValue: state.date,
    dateInfo: meetingTime ? meetingTime.parseDateValue(state.date) : null,
    timeEnabled: state.proposedTime !== null,
    timeValue: state.proposedTime ?? "",
    timeInfo: state.proposedTime && meetingTime
      ? meetingTime.parseTimeValue(state.proposedTime)
      : null,
    lengthMinutes: state.durationMinutes,
    referenceZone: state.referenceZone
  };
}

function writeMeetingStateToUrl(state) {
  const hash = requireMeetingState().serializeMeetingState(state);
  if (window.location.hash !== hash) {
    window.history.replaceState(window.history.state, "", hash);
  }
  return hash;
}

function applyMeetingState(state) {
  const normalized = validateMeetingStateForRuntime(state);
  if (!normalized.state) {
    throw new Error(formatStateIssues(normalized.issues));
  }

  const value = normalized.state;
  const zoneEl = document.getElementById("referenceZoneInput");
  const dateEl = document.getElementById("dateInput");
  const lengthEl = document.getElementById("lengthInput");
  const timeCb = document.getElementById("timeEnabled");
  const timeEl = document.getElementById("timeInput");
  const timeRow = document.getElementById("timeInputRow");

  if (zoneEl) zoneEl.value = value.referenceZone;
  if (dateEl) dateEl.value = value.date;
  if (lengthEl) lengthEl.value = String(value.durationMinutes);
  if (timeCb) timeCb.checked = value.proposedTime !== null;
  if (timeEl) timeEl.value = value.proposedTime ?? "";
  if (timeRow) timeRow.hidden = value.proposedTime === null;

  citiesInPoll = value.cities
    .map(city => ({
      ...allCities.find(item => item.slug === city.slug),
      people: city.people
    }))
    .sort(compareCityLongitude);

  activeFoldKey = "";
  selectedFoldInstantMs = getFoldInstantForOccurrence(value);
  currentMeetingState = value;
  setActionStatus("");
  clearMeetingTimeError();
}

function commitMeetingStateFromControls({ clearStatus = true } = {}) {
  const normalized = getValidMeetingStateFromControls();
  if (!normalized.state) return null;

  currentMeetingState = normalized.state;
  writeMeetingStateToUrl(currentMeetingState);

  if (clearStatus) setStateStatus("");

  const remember = document.getElementById("rememberState");
  if (remember && remember.checked) {
    if (!storeMeetingState(currentMeetingState)) {
      remember.checked = false;
      setStateStatus(
        "This browser did not allow saving the setup. The current meeting still works in this page."
      );
    }
  }

  return currentMeetingState;
}

// 4. City add/remove

function setAddCityError(message) {
  const errEl = document.getElementById("addCityError");
  if (!errEl) return;
  errEl.textContent = message || "";
  errEl.style.display = message ? "block" : "none";
  const cityInput = document.getElementById("cityInput");
  if (cityInput) {
    if (message) cityInput.setAttribute("aria-invalid", "true");
    else cityInput.removeAttribute("aria-invalid");
  }
}

function findCityMatches(queryRaw) {
  const query = String(queryRaw || "").trim();
  if (!query) return [];

  const lower = query.toLowerCase();
  const displayMatches = allCities.filter(
    city => city.displayName.toLowerCase() === lower
  );
  if (displayMatches.length) return displayMatches;

  const commaIndex = query.indexOf(",");
  if (commaIndex > 0) {
    const cityPart = query.slice(0, commaIndex).trim().toLowerCase();
    const qualifier = query.slice(commaIndex + 1).trim().toLowerCase();
    if (cityPart && qualifier) {
      return allCities.filter(
        city =>
          city.name.toLowerCase() === cityPart &&
          (city.countryCode.toLowerCase() === qualifier ||
            city.country.toLowerCase() === qualifier ||
            city.tz.toLowerCase() === qualifier)
      );
    }
  }

  return allCities.filter(city => city.name.toLowerCase() === lower);
}

function addCityByName(nameRaw) {
  const name = (nameRaw || "").trim();
  setActionStatus("");

  if (!name) {
    setAddCityError(
      "Enter a city name, then choose Add city or press Enter."
    );
    return false;
  }

  const matches = findCityMatches(name);
  if (!matches.length) {
    setAddCityError(
      `No city matched "${name}". Choose a suggested city such as "Paris, FR".`
    );
    return false;
  }
  if (matches.length > 1) {
    const choices = matches
      .slice(0, 8)
      .map(city => `${city.displayName} (${city.tz})`)
      .join("; ");
    const remainder =
      matches.length > 8 ? ` plus ${matches.length - 8} more.` : ".";
    setAddCityError(
      `"${name}" matches ${matches.length} cities. Enter a more specific name: ${choices}${remainder}`
    );
    return false;
  }

  const city = matches[0];
  if (citiesInPoll.some(selected => selected.slug === city.slug)) {
    setAddCityError(
      `"${city.displayName}" is already in the participant list.`
    );
    return false;
  }

  setAddCityError("");
  const clone = { ...city, people: 1 };
  citiesInPoll.push(clone);
  citiesInPoll.sort(compareCityLongitude);

  renderCitiesTable();
  setActionStatus(`${city.name}, ${city.country} added with 1 participant.`);
  renderSuggestions();
  commitMeetingStateFromControls();
  return true;
}

function removeCity(slug) {
  const index = citiesInPoll.findIndex(c => c.slug === slug);
  if (index < 0) return;
  const removed = citiesInPoll[index];

  citiesInPoll = citiesInPoll.filter(c => c.slug !== slug);
  renderCitiesTable();
  setActionStatus(`${removed.name}, ${removed.country} removed.`);
  renderSuggestions();
  commitMeetingStateFromControls();

  const nextCity = citiesInPoll[Math.min(index, citiesInPoll.length - 1)];
  if (nextCity) {
    const buttons = document.querySelectorAll(
      '#citiesTable tbody button[data-action="remove"]'
    );
    buttons[citiesInPoll.indexOf(nextCity)]?.focus();
  } else {
    document.getElementById("cityInput")?.focus();
  }
}

// 5. Date / time helpers

function getReferenceZone() {
  const select = document.getElementById("referenceZoneInput");
  return (select && select.value) || USER_TZ;
}

function getMeetingSettings() {
  const dateEl = document.getElementById("dateInput");
  const timeEl = document.getElementById("timeInput");
  const lengthEl = document.getElementById("lengthInput");
  const dateValue = dateEl ? dateEl.value : "";
  const timeEnabled = isTimeEnabled();
  const timeValue = timeEnabled && timeEl ? timeEl.value : "";

  return {
    dateValue,
    dateInfo: dateValue && meetingTime ? meetingTime.parseDateValue(dateValue) : null,
    timeEnabled,
    timeValue,
    timeInfo: timeValue && meetingTime ? meetingTime.parseTimeValue(timeValue) : null,
    lengthMinutes: parseInt(lengthEl ? lengthEl.value : "60", 10) || 60,
    referenceZone: getReferenceZone()
  };
}

function showMeetingTimeError(message, invalidFieldId = null) {
  const el = document.getElementById("meetingTimeError");
  if (el) el.textContent = message;

  for (const id of ["dateInput", "timeInput"]) {
    const input = document.getElementById(id);
    if (!input) continue;
    if (id === invalidFieldId) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

function clearMeetingTimeError() {
  const el = document.getElementById("meetingTimeError");
  if (el) el.textContent = "";
  for (const id of ["dateInput", "timeInput"]) {
    const input = document.getElementById(id);
    if (input) input.removeAttribute("aria-invalid");
  }
}

function populateReferenceTimeZones() {
  const select = document.getElementById("referenceZoneInput");
  if (!select) return;

  const rules = requireTimeZoneRules();
  const fragments = document.createDocumentFragment();
  for (const zoneId of rules.getZoneIdentifiers()) {
    const option = document.createElement("option");
    option.value = zoneId;
    option.textContent = zoneId;
    fragments.appendChild(option);
  }

  select.replaceChildren(fragments);
  select.value = rules.hasZone(USER_TZ) ? USER_TZ : "UTC";

  if (!rules.hasZone(USER_TZ)) {
    showError(
      `This browser reports timezone "${USER_TZ}", which is not in the bundled IANA ${rules.getRuleMetadata().release} rules. The reference timezone was set to UTC; choose another supported zone.`
    );
  }
}

function updateFoldChoiceUI(resolution, settings) {
  const fieldset = document.getElementById("foldChoice");
  const container = document.getElementById("foldChoiceOptions");
  if (!fieldset || !container) return;

  if (!resolution || resolution.status !== "ambiguous") {
    fieldset.hidden = true;
    if (activeFoldKey) {
      activeFoldKey = "";
      selectedFoldInstantMs = null;
      container.replaceChildren();
    }
    return;
  }

  const key = [
    settings.referenceZone,
    settings.dateValue,
    settings.timeValue,
    ...resolution.choices.map(choice => choice.instantMs)
  ].join("|");

  if (key !== activeFoldKey) {
    activeFoldKey = key;
    if (
      !resolution.choices.some(
        choice => choice.instantMs === selectedFoldInstantMs
      )
    ) {
      selectedFoldInstantMs = null;
    }
    container.replaceChildren();

    resolution.choices.forEach((choice, index) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "foldOccurrence";
      input.value = String(choice.instantMs);
      input.id = `foldOccurrence${index}`;

      const utc = new Date(choice.instantMs)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ");
      const position = index === 0 ? "Earlier occurrence" : "Later occurrence";
      label.append(
        input,
        ` ${position}: ${utc} UTC (${formatOffsetLabel(choice.offsetSeconds)})`
      );
      label.addEventListener("change", () => {
        if (!input.checked) return;
        selectedFoldInstantMs = choice.instantMs;
        renderSuggestions();
        renderCitiesTable();
        commitMeetingStateFromControls();
      });
      container.appendChild(label);
    });
  }

  fieldset.hidden = false;
  for (const input of container.querySelectorAll("input[name='foldOccurrence']")) {
    input.checked = Number(input.value) === selectedFoldInstantMs;
  }
}

function getReferenceOffsetLabel(settings, resolution) {
  if (!settings.dateInfo) return "";

  if (resolution?.status === "valid") {
    return formatOffsetLabel(resolution.offsetSeconds);
  }
  if (resolution?.status === "ambiguous") {
    const chosen = resolution.choices.find(
      choice => choice.instantMs === selectedFoldInstantMs
    );
    if (chosen) return formatOffsetLabel(chosen.offsetSeconds);

    return [
      ...new Set(
        resolution.choices.map(choice => formatOffsetLabel(choice.offsetSeconds))
      )
    ].join(" / ");
  }

  try {
    const sampleInstant = requireMeetingTime().getReferenceDateSample(
      settings.dateValue,
      settings.referenceZone
    );
    return formatOffsetLabel(
      requireTimeZoneRules().offsetAt(sampleInstant, settings.referenceZone)
    );
  } catch {
    return "";
  }
}

function updateReferenceTimeLabel(settings, resolution) {
  const label = document.querySelector("label[for='timeInput']");
  if (!label) return;

  const offset = getReferenceOffsetLabel(settings, resolution);
  label.textContent = `Proposed local time (${settings.referenceZone}${offset ? `, ${offset}` : ""})`;
}

function getReferencePreviewInstant(settings) {
  try {
    if (settings.timeEnabled && settings.timeValue) {
      const resolution = requireMeetingTime().resolveWallTime(
        settings.dateValue,
        settings.timeValue,
        settings.referenceZone
      );
      if (resolution.status === "valid") return resolution.instantMs;
      if (resolution.status === "ambiguous") {
        const chosen = resolution.choices.find(
          choice => choice.instantMs === selectedFoldInstantMs
        );
        return (chosen || resolution.choices[0]).instantMs;
      }
    }

    if (settings.dateInfo) {
      return requireMeetingTime().getReferenceDateSample(
        settings.dateValue,
        settings.referenceZone
      );
    }
  } catch {
    // The visible validation message explains invalid or out-of-range input.
  }

  return null;
}

function isTimeEnabled() {
  const cb = document.getElementById("timeEnabled");
  return !!(cb && cb.checked);
}

function localTimeParts(dateUtc, timeZone) {
  const parts = requireTimeZoneRules().localPartsAt(
    dateUtc.getTime(),
    timeZone
  );

  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second
  };
}

function formatLocalDate(city, dateUtc) {
  const local = localTimeParts(dateUtc, city.tz);
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
}

// 8. DST helpers – using the pinned local time-zone rules

/**
 * For a DST-observing timezone and a reference date, returns:
 * {
 *   observes: true,
 *   upcoming: boolean,       // transition within 30 days ahead
 *   firstWeekAfter: boolean, // within 7 days after a transition
 *   transitionDates: Date[]  // transition dates found in the reference year
 * }
 * or null if DST doesn't apply to this timezone/year.
 * Works for all IANA zones, not just Europe/* and America/*.
 */
function getDstStatus(city, referenceDateUtc) {
  const rules = requireTimeZoneRules();
  const year = referenceDateUtc.getUTCFullYear();
  const yearStartMs = Date.UTC(year, 0, 1);
  const yearEndMs = Date.UTC(year + 1, 0, 1);
  const transitions = rules.transitionsBetween(city.tz, yearStartMs, yearEndMs);
  const dstObserved =
    rules.isDstAt(yearStartMs, city.tz) || transitions.some(transition => transition.isDst);

  if (!dstObserved) {
    return null;
  }

  // A DST-state change without an offset change is not a clock change.
  // Keep the clock-change warning tied to transitions that actually move it.
  const clockChanges = [];
  let previousOffset = rules.offsetAt(yearStartMs, city.tz);
  for (const transition of transitions) {
    if (transition.offsetSeconds !== previousOffset) {
      clockChanges.push(transition);
    }
    previousOffset = transition.offsetSeconds;
  }

  const msPerDay = 86400000;
  const refMs = referenceDateUtc.getTime();

  let upcoming = false;
  let firstWeekAfter = false;

  for (const t of clockChanges) {
    const diff = (t.instantMs - refMs) / msPerDay;
    if (diff >= 0 && diff <= 30) upcoming = true;
    if (diff < 0 && diff >= -7) firstWeekAfter = true;
  }

  return {
    observes: true,
    upcoming,
    firstWeekAfter,
    transitionDates: clockChanges.map(t => new Date(t.instantMs))
  };
}


// 8. Suggestions: normalized meeting model shared by UI and Markdown

function getAutomaticCandidateInstants(settings) {
  const candidates = new Set();
  const supportedTo = requireTimeZoneRules().SUPPORTED_TO_MS;
  const durationMs = (settings.lengthMinutes || 60) * 60 * 1000;

  // Search the whole reference-zone calendar date on a quarter-hour grid.
  // Wall-time resolution supplies both instants for repeated slots and skips
  // nonexistent slot starts. Candidates must also fit inside the rule range.
  for (let position = 0; position < 96; position++) {
    const totalMinutes = position * 15;
    const hour = Math.floor(totalMinutes / 60);
    const minute = totalMinutes % 60;
    const timeValue = `${pad2(hour)}:${pad2(minute)}`;
    const resolution = requireMeetingTime().resolveWallTime(
      settings.dateValue,
      timeValue,
      settings.referenceZone
    );

    const instants =
      resolution.status === "valid"
        ? [resolution.instantMs]
        : resolution.status === "ambiguous"
          ? resolution.choices.map(choice => choice.instantMs)
          : [];
    for (const instantMs of instants) {
      if (instantMs + durationMs < supportedTo) candidates.add(instantMs);
    }
  }

  return [...candidates].sort((a, b) => a - b);
}

function scoreCandidateForMeeting(cities, settings, startMs) {
  const cityScores = cities.map(city => ({
    city,
    scoring: requireMeetingScoring().scoreMeetingInZone(
      city.tz,
      startMs,
      settings.lengthMinutes
    )
  }));
  const totals = requireMeetingScoring().summarizeMeetingScores(
    cityScores.map(entry => ({
      people: entry.city.people,
      scoring: entry.scoring
    }))
  );

  return {
    startMs,
    startUtc: new Date(startMs),
    isUserProposed: false,
    cityScores,
    ...totals
  };
}

function buildMeetingModel(cities, settings, proposedInstantMs) {
  const candidateInstants = getAutomaticCandidateInstants(settings);
  const searchSlots = candidateInstants.map(instantMs =>
    scoreCandidateForMeeting(cities, settings, instantMs)
  );

  searchSlots.sort(requireMeetingScoring().compareMeetingChoices);
  const options = searchSlots
    .slice(0, 2)
    .map(slot => ({ ...slot, isAutomatic: true }));

  if (proposedInstantMs != null) {
    const existing = options.find(slot => slot.startMs === proposedInstantMs);
    if (existing) {
      existing.isUserProposed = true;
    } else {
      const scored =
        searchSlots.find(slot => slot.startMs === proposedInstantMs) ||
        scoreCandidateForMeeting(cities, settings, proposedInstantMs);
      options.push({ ...scored, isUserProposed: true, isAutomatic: false });
    }
  }

  const referenceDateUtc = new Date(
    Date.UTC(
      settings.dateInfo.year,
      settings.dateInfo.month - 1,
      settings.dateInfo.day
    )
  );
  const dstMap = {};
  cities.forEach(city => {
    const dst = getDstStatus(city, referenceDateUtc);
    if (dst) dstMap[city.slug] = dst;
  });

  const optionsModel = options.map((slot, index) => {
    const entries = slot.cityScores.map(({ city, scoring }) => {
      const timing = requireMeetingTime().describeMeetingInZone(
        slot.startMs,
        settings.lengthMinutes,
        city.tz
      );
      return {
        city,
        timing,
        scoring,
        category: scoring.category,
        dst: dstMap[city.slug] || null
      };
    });

    return {
      letter: String.fromCharCode(65 + index),
      startMs: slot.startMs,
      endMs: slot.startMs + settings.lengthMinutes * 60 * 1000,
      isUserProposed: slot.isUserProposed,
      isAutomatic: slot.isAutomatic,
      totalWeightedBurden: slot.totalWeightedBurden,
      worstIndividualBurden: slot.worstIndividualBurden,
      participantsAffected: slot.participantsAffected,
      totalParticipants: slot.totalParticipants,
      worstCityNames: slot.cityScores
        .filter(
          entry =>
            entry.city.people > 0 &&
            slot.worstIndividualBurden > 0 &&
            Math.abs(
              entry.scoring.burdenPerPerson - slot.worstIndividualBurden
            ) < 1e-9
        )
        .map(entry => entry.city.name),
      cities: entries
    };
  });

  return {
    referenceZone: settings.referenceZone,
    dateValue: settings.dateValue,
    lengthMinutes: settings.lengthMinutes,
    ruleVersion: requireTimeZoneRules().getRuleMetadata().release,
    options: optionsModel
  };
}

// 9. Card visibility

function updateCardsVisibility() {
  const hasEnoughActiveCities =
    citiesInPoll.filter(city => Number(city.people) > 0).length >= 2;
  const cardMarkdown = document.getElementById("cardMarkdown");
  if (cardMarkdown) {
    cardMarkdown.style.display = hasEnoughActiveCities ? "block" : "none";
  }
}

// 10. Rendering cities table

function renderCitiesTable() {
  const tbody = document.querySelector("#citiesTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!citiesInPoll.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No time zones added yet.";
    td.className = "muted";
    tr.appendChild(td);
    tbody.appendChild(tr);
    updateCardsVisibility();
    renderMap();
    return;
  }

  const settings = getMeetingSettingsForState(captureMeetingState());
  const referenceInstant = getReferencePreviewInstant(settings);
  const rules = requireTimeZoneRules();

  citiesInPoll.forEach(city => {
    const tr = document.createElement("tr");

    // Time zone (primary) with current UTC offset
    const tdTz = document.createElement("td");
    if (referenceInstant == null) {
      tdTz.textContent = city.tz;
    } else {
      const offsetLabel = formatOffsetLabel(rules.offsetAt(referenceInstant, city.tz));
      tdTz.textContent = `${city.tz} (${offsetLabel})`;
    }
    tr.appendChild(tdTz);

    // Example city name (secondary)
    const tdName = document.createElement("td");
    tdName.textContent = city.name;
    tr.appendChild(tdName);

    // Country
    const tdCountry = document.createElement("td");
    tdCountry.textContent = city.country;
    tr.appendChild(tdCountry);

    // DST info
    const tdDst = document.createElement("td");
    tdDst.textContent =
      referenceInstant == null
        ? "Unavailable"
        : (rules.isDstAt(referenceInstant, city.tz) ? "Yes" : "No");
    tr.appendChild(tdDst);

    // People with +/- buttons
    const tdPeople = document.createElement("td");
    const decBtn = document.createElement("button");
    decBtn.type = "button";
    decBtn.textContent = "−";
    decBtn.className = "people-btn";
    decBtn.setAttribute(
      "aria-label",
      `Decrease participants in ${city.name}, ${city.country}`
    );

    const spanCount = document.createElement("span");
    spanCount.textContent = city.people;
    spanCount.style.display = "inline-block";
    spanCount.style.minWidth = "2rem";
    spanCount.style.textAlign = "center";

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.textContent = "+";
    incBtn.className = "people-btn";
    incBtn.setAttribute(
      "aria-label",
      `Increase participants in ${city.name}, ${city.country}`
    );

    const changePeople = delta => {
      const current = Number(city.people) || 0;
      const next = Math.min(
        requireMeetingState().MAX_PARTICIPANTS,
        Math.max(0, current + delta)
      );
      if (next === current) return;

      city.people = next;
      spanCount.textContent = String(next);
      setActionStatus(
        `${city.name} now has ${next} participant${next === 1 ? "" : "s"}.`
      );
      renderSuggestions();
      commitMeetingStateFromControls();
    };

    decBtn.addEventListener("click", () => changePeople(-1));
    incBtn.addEventListener("click", () => changePeople(1));

    tdPeople.appendChild(decBtn);
    tdPeople.appendChild(spanCount);
    tdPeople.appendChild(incBtn);
    tr.appendChild(tdPeople);

    // Remove button
    const tdRemove = document.createElement("td");
    const btnRemove = document.createElement("button");
    btnRemove.type = "button";
    btnRemove.textContent = "Remove";
    btnRemove.dataset.action = "remove";
    btnRemove.dataset.slug = city.slug;
    btnRemove.setAttribute("aria-label", `Remove ${city.name}, ${city.country}`);
    btnRemove.addEventListener("click", () => removeCity(city.slug));
    tdRemove.appendChild(btnRemove);
    tr.appendChild(tdRemove);

    tbody.appendChild(tr);
  });

  updateCardsVisibility();
  renderMap();
}

// 11. Suggestions + Markdown

function formatUtcTimestamp(instantMs) {
  const date = new Date(instantMs);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

function getAffectedCityEntries(option) {
  return option.cities
    .filter(
      entry =>
        entry.city.people > 0 && entry.scoring.burdenPerPerson > 0
    )
    .sort(
      (a, b) =>
        b.scoring.burdenPerPerson - a.scoring.burdenPerPerson ||
        a.city.name.localeCompare(b.city.name)
    );
}

function describeOptionTradeoffs(option) {
  const formatPoints = requireMeetingScoring().formatBurdenPoints;
  let text =
    `Total weighted burden: ${formatPoints(option.totalWeightedBurden)} points across ${option.totalParticipants} participants. ` +
    `Worst individual burden: ${formatPoints(option.worstIndividualBurden)} points`;
  if (option.worstCityNames.length) {
    text += ` (${option.worstCityNames.join(", ")})`;
  }
  const affectedVerb = option.participantsAffected === 1 ? "has" : "have";
  text += `. ${option.participantsAffected} of ${option.totalParticipants} participants ${affectedVerb} some time outside 09:00–17:00.`;

  const affected = getAffectedCityEntries(option);
  if (affected.length) {
    text += ` Cities affected: ${affected
      .map(
        entry =>
          `${entry.city.name} (${formatPoints(
            entry.scoring.burdenPerPerson
          )} points per person)`
      )
      .join(", ")}.`;
  } else {
    text += " All participants are within 09:00–17:00.";
  }

  return text;
}

function getOptionKindLabel(option, index) {
  const labels = [];
  if (option.isAutomatic) {
    labels.push(
      index === 0 ? "Recommended automatic option" : "Automatic alternative"
    );
  }
  if (option.isUserProposed) labels.push("organizer's chosen time");
  return labels.join(" · ");
}

function formatUtcRange(startMs, endMs) {
  const toDate = date =>
    `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  const toTime = date =>
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
  const start = new Date(startMs);
  const end = new Date(endMs);
  if (toDate(start) === toDate(end)) {
    return `${toDate(start)} ${toTime(start)}–${toTime(end)} UTC`;
  }
  return `${toDate(start)} ${toTime(start)} – ${toDate(end)} ${toTime(end)} UTC`;
}

function getComparisonRows(model) {
  const rows = model.options[0].cities.map(entry => ({
    city: entry.city,
    dst: entry.dst,
    offsets: new Set()
  }));
  const bySlug = new Map(rows.map(row => [row.city.slug, row]));

  for (const option of model.options) {
    for (const entry of option.cities) {
      const row = bySlug.get(entry.city.slug);
      if (!row) continue;
      row.offsets.add(entry.timing.start.offsetLabel);
      row.offsets.add(entry.timing.end.offsetLabel);
    }
  }

  return rows;
}

function renderMeetingFailure(message, settings, invalidFieldId = null) {
  const container = document.getElementById("suggestionsContainer");
  const markdownOutput = document.getElementById("markdownOutput");
  if (container) container.textContent = message;
  if (markdownOutput) markdownOutput.value = "";
  setResultsStatus("");
  showMeetingTimeError(message, invalidFieldId);
  updateFoldChoiceUI(null, settings);
  updateReferenceTimeLabel(settings, null);
}

function renderSuggestions() {
  try {
    renderSuggestionsNow();
  } catch (error) {
    if (meetingTime && meetingTime.isMeetingTimeError(error)) {
      renderMeetingFailure(error.message, getMeetingSettings());
      return;
    }
    throw error;
  }
}

function renderSuggestionsNow() {
  const container = document.getElementById("suggestionsContainer");
  const mdEl = document.getElementById("markdownOutput");
  if (!container || !mdEl) return;

  clearMeetingTimeError();
  const settings = getMeetingSettingsForState(captureMeetingState());

  if (!settings.dateInfo) {
    renderMeetingFailure("Choose a valid meeting date.", settings, "dateInput");
    return;
  }

  try {
    requireMeetingTime().getReferenceDateSample(
      settings.dateValue,
      settings.referenceZone
    );
  } catch (error) {
    if (meetingTime.isMeetingTimeError(error)) {
      renderMeetingFailure(error.message, settings, "dateInput");
      return;
    }
    throw error;
  }

  let resolution = null;
  if (settings.timeEnabled && settings.timeValue) {
    try {
      resolution = requireMeetingTime().resolveWallTime(
        settings.dateValue,
        settings.timeValue,
        settings.referenceZone
      );
    } catch (error) {
      if (meetingTime.isMeetingTimeError(error)) {
        renderMeetingFailure(error.message, settings, "timeInput");
        return;
      }
      throw error;
    }
  }

  updateFoldChoiceUI(resolution, settings);
  updateReferenceTimeLabel(settings, resolution);

  let proposedInstantMs = null;
  if (resolution?.status === "valid") {
    proposedInstantMs = resolution.instantMs;
  } else if (resolution?.status === "ambiguous") {
    const chosen = resolution.choices.find(
      choice => choice.instantMs === selectedFoldInstantMs
    );
    if (chosen) {
      proposedInstantMs = chosen.instantMs;
    } else {
      showMeetingTimeError(
        "This local time occurs twice. Choose the earlier or later occurrence above, or uncheck Add a proposed time.",
        "timeInput"
      );
    }
  } else if (resolution?.status === "nonexistent") {
    showMeetingTimeError(
      `${settings.timeValue} does not exist on ${settings.dateValue} in ${settings.referenceZone}; clocks move forward across that time. Choose another local time.`,
      "timeInput"
    );
  } else if (resolution?.status === "out-of-range") {
    showMeetingTimeError(
      "The proposed time is outside the supported 1970–2100 UTC time-zone rule range.",
      "timeInput"
    );
  }

  const activeCities = citiesInPoll.filter(city => Number(city.people) > 0);

  if (citiesInPoll.length > 0 && activeCities.length === 0) {
    container.textContent = "";
    setResultsStatus(
      "All participant counts are zero. Increase a participant count to see suggested times."
    );
    mdEl.value = "";
    updateCardsVisibility();
    renderMap();
    return;
  }

  if (activeCities.length < 2) {
    container.textContent = "";
    setResultsStatus(
      "Add at least two cities with a participant count above zero to see suggested times."
    );
    mdEl.value = "";
    updateCardsVisibility();
    renderMap();
    return;
  }

  const model = buildMeetingModel(citiesInPoll, settings, proposedInstantMs);
  if (!model.options.length) {
    container.textContent = "";
    setResultsStatus("No suggested meeting times are available for this date in this time zone.");
    mdEl.value = "";
    renderMap();
    return;
  }

  renderSuggestionHtml(container, model);
  generateMarkdown(model);
  setResultsStatus(
    `${model.options.length} meeting options compared for ${model.dateValue} in ${model.referenceZone}.`
  );
  renderMap();
}

function renderSuggestionHtml(container, model) {
  let html = `<p class="small">Meeting date: ${model.dateValue} in ${model.referenceZone}. Time zone rules: IANA ${model.ruleVersion}.</p>`;
  html += `<p class="small">${requireMeetingScoring().SCORING_POLICY_SUMMARY}</p>`;

  const comparisonRows = getComparisonRows(model);
  html += `<section class="table-scroll" aria-label="Meeting option comparison table" tabindex="0">`;
  html += `<table id="comparisonTable">`;
  html += `<caption>Compare meeting options for ${model.dateValue} in ${model.referenceZone}. Column headers give the UTC start, end and duration of each option; cells give the local date, time, offsets, and burden for each participant city. Use Left and Right arrow keys while this table's scroll region is focused.</caption>`;
  html += "<thead><tr>";
  html += `<th scope="col">Participant city and zone</th>`;
  model.options.forEach((option, index) => {
    const kind = getOptionKindLabel(option, index);
    html += `<th scope="col" id="option-col-${option.letter}">
      <span class="option-label">Option ${option.letter}</span>
      <span class="option-kind">${kind}</span>
      <span class="option-utc">${formatUtcRange(option.startMs, option.endMs)}</span>
      <span class="option-duration">${model.lengthMinutes} minutes</span>
    </th>`;
  });
  html += "</tr></thead><tbody>";

  for (const row of comparisonRows) {
    const city = row.city;
    const people = Number(city.people) || 0;
    const peopleLabel = `${people} participant${people === 1 ? "" : "s"}${people === 0 ? " — not scored" : ""}`;
    let dstWarning = "";
    if (row.dst && row.dst.observes) {
      if (row.dst.firstWeekAfter) {
        dstWarning =
          '<div class="small"><strong>This is in the first week after a daylight-saving change.</strong></div>';
      } else if (row.dst.upcoming) {
        dstWarning =
          '<div class="small">Upcoming daylight-saving change within about a month.</div>';
      }
    }

    html += `<tr><th scope="row" id="city-row-${city.slug}">
      <span class="city-label">${city.name}</span>,
      <span class="country-label">${city.country}</span>
      <div class="small">${city.tz} · ${[...row.offsets].join(" / ")}</div>
      <div class="small">${peopleLabel}</div>
      ${dstWarning}
    </th>`;

    for (const option of model.options) {
      const entry = option.cities.find(item => item.city.slug === city.slug);
      const badgeClass =
        entry.category === "good"
          ? "badge-good"
          : entry.category === "ok"
            ? "badge-ok"
            : "badge-bad";
      const breakdown =
        entry.category === "good"
          ? ""
          : `<div class="small">${entry.scoring.breakdown}.</div>`;
      const weighted =
        entry.scoring.burdenPerPerson * people;

      html += `<td headers="city-row-${city.slug} option-col-${option.letter}">
        <div class="local-time">${requireMeetingTime().formatLocalRange(entry.timing)}</div>
        <div><span class="badge ${badgeClass}">${entry.scoring.label}</span></div>
          ${breakdown}
          <div class="small">${requireMeetingScoring().formatBurdenPoints(
            entry.scoring.burdenPerPerson
          )} burden points per person × ${people} = ${requireMeetingScoring().formatBurdenPoints(
            weighted
          )} weighted.${people === 0 ? " This row is not included in totals." : ""}</div>
      </td>`;
    }

    html += "</tr>";
  }
  html += "</tbody></table></section>";

  html += '<section class="option-summaries" aria-labelledby="optionSummariesHeading">';
  html += '<h3 id="optionSummariesHeading">Option summaries</h3><ul>';
  model.options.forEach((option, index) => {
    const letter = option.letter;
    const kind = getOptionKindLabel(option, index);
    const kindSentence = kind.charAt(0).toUpperCase() + kind.slice(1);
    html += `<li>
      <p><strong>Option ${letter} (total weighted burden ${requireMeetingScoring().formatBurdenPoints(
        option.totalWeightedBurden
      )} points)</strong></p>
      <p class="small">${kindSentence}. Start: ${formatUtcTimestamp(
        option.startMs
      )}; length ${model.lengthMinutes} minutes. End: ${formatUtcTimestamp(
        option.endMs
      )}.</p>
      <p class="small">${describeOptionTradeoffs(option)}</p>
    </li>`;
  });
  html += "</ul></section>";

  container.innerHTML = html;
}

function generateMarkdown(model) {
  const mdEl = document.getElementById("markdownOutput");
  if (!mdEl) return;

  let md = "We are trying to schedule a call. Here are the proposed options:\n\n";
  md += `Meeting date: ${model.dateValue} in ${model.referenceZone}. Time zone rules: IANA ${model.ruleVersion}.\n\n`;
  md += `Scoring: ${requireMeetingScoring().SCORING_POLICY_SUMMARY}\n\n`;

  model.options.forEach((option, idx) => {
    const extra = option.isUserProposed ? " (organizer's chosen time)" : "";
    const kind = getOptionKindLabel(option, idx);
    const kindSentence = kind.charAt(0).toUpperCase() + kind.slice(1);
    md += `${idx + 1}. **Option ${option.letter}${extra}**: ${formatUtcTimestamp(option.startMs)} (${model.lengthMinutes} minutes). ${kindSentence}. ${describeOptionTradeoffs(option)}\n`;

    for (const entry of option.cities) {
      const city = entry.city;
      let line = `   - ${city.name}: ${requireMeetingTime().formatLocalRange(entry.timing, { include12Hour: true })}`;

      if (entry.dst && entry.dst.observes) {
        if (entry.dst.transitionDates && entry.dst.transitionDates.length) {
          const dateStr = entry.dst.transitionDates
            .map(date => formatLocalDate(city, date))
            .join(" & ");
          line += ` - Clock changes: ${dateStr}`;
        } else {
          line += " - Daylight saving time is in effect this year";
        }

        if (entry.dst.firstWeekAfter) {
          line += " **This is in the first week after a daylight-saving change.**";
        } else if (entry.dst.upcoming) {
          line += " _(Upcoming daylight-saving change within about a month.)_";
        }
      }

      const breakdown =
        entry.category === "good" ? "" : `; ${entry.scoring.breakdown}`;
      line += ` — ${entry.scoring.label}${breakdown}; ${requireMeetingScoring().formatBurdenPoints(
        entry.scoring.burdenPerPerson
      )} burden points per person × ${city.people} = ${requireMeetingScoring().formatBurdenPoints(
        entry.scoring.burdenPerPerson * city.people
      )} weighted.`;

      md += line + "\n";
    }

    md += "\n";
  });

  md += "Please vote by reacting to this comment:\n";
  model.options.forEach((option, idx) => {
    const icon = idx === 0 ? "❤️" : idx === 1 ? "🚀" : "👀";
    md += `- ${icon} for Option ${option.letter}\n`;
  });

  md += "\n";
  md += "_Generated by a static GitHub Pages tool. Meeting details stay in this browser._\n";

  mdEl.value = md;
  const copyStatus = document.getElementById("copyMarkdownStatus");
  if (copyStatus) copyStatus.textContent = "";
}

// 12. Optional local persistence and state loading

function readStoredMeetingState() {
  let raw;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return {
      kind: "unavailable",
      state: null,
      issues: [
        {
          code: "storage-unavailable",
          message: "This browser did not allow reading saved settings."
        }
      ]
    };
  }

  if (raw === null) return { kind: "empty", state: null, issues: [] };

  const parsed = requireMeetingState().parseStoredMeetingState(raw, {
    cityExists: cityExistsBySlug
  });
  if (!parsed.state) return { kind: "invalid", state: null, issues: parsed.issues };

  const validated = validateMeetingStateForRuntime(parsed.state);
  if (!validated.state) {
    return { kind: "invalid", state: null, issues: validated.issues };
  }
  return { kind: "valid", state: validated.state, issues: [] };
}

function hasLegacyStoredState() {
  try {
    return window.localStorage.getItem(LEGACY_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function storeMeetingState(state) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      requireMeetingState().serializeStoredMeetingState(state)
    );
    return true;
  } catch {
    return false;
  }
}

function clearStoredMeetingState() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function comparableState(state) {
  return JSON.stringify({
    referenceZone: state.referenceZone,
    date: state.date,
    durationMinutes: state.durationMinutes,
    proposedTime: state.proposedTime,
    foldOccurrence: state.foldOccurrence,
    scoringPolicy: state.scoringPolicy,
    cities: [...state.cities].sort((a, b) => a.slug.localeCompare(b.slug)),
    ruleVersion: state.ruleVersion
  });
}

function statesEquivalent(a, b) {
  return comparableState(a) === comparableState(b);
}

function defaultMeetingState() {
  return requireMeetingState().makeDefaultMeetingState({
    referenceZone: getReferenceZone(),
    nowMs: Date.now()
  });
}

function initializeMeetingState() {
  const stored = readStoredMeetingState();
  const remember = document.getElementById("rememberState");
  const hash = window.location.hash;
  const currentRuleVersion = requireTimeZoneRules().getRuleMetadata().release;
  const currentScoringPolicy = requireMeetingScoring().SCORING_POLICY_VERSION;

  setStateStatus("");

  if (hash && hash !== "#") {
    const parsed = requireMeetingState().parseMeetingHash(hash, {
      cityExists: cityExistsBySlug,
      defaultReferenceZone: getReferenceZone(),
      nowMs: Date.now(),
      currentRuleVersion
    });

    if (parsed.kind !== "empty") {
      const validated =
        parsed.state !== null ? validateMeetingStateForRuntime(parsed.state) : null;

      if (!validated || !validated.state) {
        applyMeetingState(defaultMeetingState());
        if (remember) remember.checked = false;
        setStateStatus(
          `This meeting link could not be loaded: ${formatStateIssues(
            validated ? validated.issues : parsed.issues
          )} Started with a fresh setup.`
        );
        return;
      }

      applyMeetingState(validated.state);
      if (remember) {
        remember.checked =
          stored.kind === "valid" &&
          statesEquivalent(stored.state, validated.state);
      }

      if (parsed.kind === "legacy") {
        const skipped = parsed.issues.length
          ? ` ${formatStateIssues(parsed.issues)}`
          : "";
        setStateStatus(
          `Legacy link loaded with defaults. It did not include: ${parsed.missing.join(
            ", "
          )}. Using ${validated.state.referenceZone}, ${validated.state.date}, ${
            validated.state.durationMinutes
          } minutes, and no proposed time.${skipped} Review the setup and copy a new meeting link.`
        );
      } else {
        const notices = [];
        if (validated.state.ruleVersion !== currentRuleVersion) {
          notices.push(
            `This link was created with IANA ${validated.state.ruleVersion} time-zone rules. Results were recalculated with the bundled IANA ${currentRuleVersion} rules; review any changed dates or offsets.`
          );
        }
        if (parsed.missing.includes("scoring policy")) {
          notices.push(
            `This link predates recorded scoring policy versions. Results use the current ${currentScoringPolicy} policy.`
          );
        } else if (validated.state.scoringPolicy !== currentScoringPolicy) {
          notices.push(
            `This link used scoring policy ${validated.state.scoringPolicy}. Results were recalculated with the current ${currentScoringPolicy} policy.`
          );
        }
        if (notices.length) setStateStatus(notices.join(" "));
      }
      return;
    }
  }

  if (stored.kind === "valid") {
    applyMeetingState(stored.state);
    if (remember) remember.checked = true;
    const notices = [];
    if (stored.state.ruleVersion !== currentRuleVersion) {
      notices.push(
        `This saved setup was created with IANA ${stored.state.ruleVersion} time-zone rules. Results were recalculated with the bundled IANA ${currentRuleVersion} rules; review any changed dates or offsets.`
      );
    }
    if (stored.state.scoringPolicy !== currentScoringPolicy) {
      notices.push(
        stored.state.scoringPolicy === null
          ? `This saved setup predates recorded scoring policy versions. Results use the current ${currentScoringPolicy} policy.`
          : `This saved setup used scoring policy ${stored.state.scoringPolicy}. Results were recalculated with the current ${currentScoringPolicy} policy.`
      );
    }
    if (notices.length) setStateStatus(notices.join(" "));
    return;
  }

  if (stored.kind === "invalid") {
    applyMeetingState(defaultMeetingState());
    if (remember) remember.checked = false;
    setStateStatus(
      `Saved settings were ignored: ${formatStateIssues(
        stored.issues
      )} Choose Remember this setup in this browser to replace them.`
    );
    return;
  }

  if (stored.kind === "unavailable") {
    applyMeetingState(defaultMeetingState());
    if (remember) remember.checked = false;
    setStateStatus(
      "This browser did not allow reading saved settings. The meeting builder still works; saving is optional."
    );
    return;
  }

  if (hasLegacyStoredState()) {
    applyMeetingState(defaultMeetingState());
    if (remember) remember.checked = false;
    setStateStatus(
      "Settings saved by an earlier version were not restored because saving is now opt-in. Set up the meeting and choose Remember this setup in this browser to save it."
    );
    return;
  }

  applyMeetingState(defaultMeetingState());
  if (remember) remember.checked = false;
}

// 13. Events

async function writeTextToClipboard(text, fallbackElement = null) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back below when clipboard permission is unavailable.
    }
  }

  const previousFocus = document.activeElement;
  let temporary = null;
  try {
    let source = fallbackElement;
    if (!source) {
      temporary = document.createElement("textarea");
      temporary.value = text;
      temporary.setAttribute("readonly", "");
      temporary.style.position = "fixed";
      temporary.style.top = "-1000px";
      document.body.appendChild(temporary);
      source = temporary;
    }
    source.focus();
    source.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (temporary) temporary.remove();
    if (previousFocus && typeof previousFocus.focus === "function") {
      previousFocus.focus();
    }
  }
}

async function copyMeetingLinkToClipboard() {
  const normalized = getValidMeetingStateFromControls();
  if (!normalized.state) {
    setStateStatus(
      `The meeting link was not copied: ${formatStateIssues(normalized.issues)}`
    );
    return;
  }

  currentMeetingState = normalized.state;
  writeMeetingStateToUrl(currentMeetingState);
  const copied = await writeTextToClipboard(window.location.href);
  setStateStatus(
    copied
      ? "Meeting link copied."
      : "Could not copy the meeting link. Copy the address from the browser instead."
  );
}

async function copyMarkdownToClipboard() {
  const output = document.getElementById("markdownOutput");
  const status = document.getElementById("copyMarkdownStatus");
  if (!output) return;

  const copied = await writeTextToClipboard(output.value, output);
  if (status) {
    status.textContent = copied
      ? "Markdown copied."
      : "Could not copy Markdown. Select the text and copy it manually.";
  }
}

function handleRememberStateChange() {
  const remember = document.getElementById("rememberState");
  if (!remember) return;

  if (!remember.checked) {
    const removed = clearStoredMeetingState();
    setStateStatus(
      removed
        ? "Saving is off and the saved settings were removed."
        : "Saving is off, but this browser did not allow removing saved settings."
    );
    return;
  }

  const normalized = getValidMeetingStateFromControls();
  if (!normalized.state) {
    remember.checked = false;
    setStateStatus(
      `The setup was not saved: ${formatStateIssues(normalized.issues)}`
    );
    return;
  }

  currentMeetingState = normalized.state;
  writeMeetingStateToUrl(currentMeetingState);
  if (!storeMeetingState(currentMeetingState)) {
    remember.checked = false;
    setStateStatus(
      "This browser did not allow saving the setup. The current meeting still works in this page."
    );
    return;
  }
  setStateStatus("This setup is now remembered in this browser.");
}

function handleClearSavedState() {
  const cleared = clearStoredMeetingState();
  const remember = document.getElementById("rememberState");
  if (remember) remember.checked = false;
  setStateStatus(
    cleared
      ? "Saved settings cleared. Saving is off; the current meeting link still works."
      : "Saved settings could not be cleared in this browser."
  );
}

function initEvents() {
  const addCityForm = document.getElementById("addCityForm");
  const cityInput   = document.getElementById("cityInput");

  document.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const region =
      event.target instanceof Element
        ? event.target.closest(".table-scroll[tabindex='0']")
        : null;
    if (!region) return;

    const previous = region.scrollLeft;
    const distance = Math.max(48, Math.round(region.clientWidth * 0.8));
    region.scrollLeft += event.key === "ArrowRight" ? distance : -distance;
    if (region.scrollLeft !== previous) event.preventDefault();
  });

  if (addCityForm && cityInput) {
    addCityForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (addCityByName(cityInput.value)) cityInput.value = "";
    });

    cityInput.addEventListener("input", () => {
      setAddCityError("");
    });

    // Safari/WebKit doesn't implicitly submit this datalist-backed form on
    // Enter. Chromium and Firefox already submit and clear the field before
    // keyup, so this is a no-op there and handles the same explicit action.
    cityInput.addEventListener("keyup", (event) => {
      if (event.key !== "Enter" || event.isComposing || !cityInput.value) return;
      if (addCityByName(cityInput.value)) cityInput.value = "";
    });
  }

  const timeEnabled = document.getElementById("timeEnabled");
  const timeInputRow = document.getElementById("timeInputRow");

  if (timeEnabled && timeInputRow) {
    timeEnabled.addEventListener("change", () => {
      const enabled = timeEnabled.checked;
      timeInputRow.hidden = !enabled;
      selectedFoldInstantMs = null;

      renderCitiesTable();
      renderSuggestions();
      commitMeetingStateFromControls();
    });
  }

  const copyMeetingLinkBtn = document.getElementById("copyMeetingLinkBtn");
  if (copyMeetingLinkBtn) {
    copyMeetingLinkBtn.addEventListener("click", copyMeetingLinkToClipboard);
  }

  const copyMarkdownBtn = document.getElementById("copyMarkdownBtn");
  if (copyMarkdownBtn) {
    copyMarkdownBtn.addEventListener("click", copyMarkdownToClipboard);
  }

  const remember = document.getElementById("rememberState");
  if (remember) {
    remember.addEventListener("change", handleRememberStateChange);
  }

  const clearSavedBtn = document.getElementById("clearSavedStateBtn");
  if (clearSavedBtn) {
    clearSavedBtn.addEventListener("click", handleClearSavedState);
  }

  ["dateInput", "timeInput", "lengthInput", "referenceZoneInput"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", () => {
      if (id === "referenceZoneInput") clearError();
      if (id !== "lengthInput") selectedFoldInstantMs = null;
      renderCitiesTable();
      renderSuggestions();
      commitMeetingStateFromControls();
    });
  });

  window.addEventListener("hashchange", () => {
    initializeMeetingState();
    renderCitiesTable();
    renderSuggestions();
    renderMap();
  });

  const mapDetails = document.getElementById("cardMap");
  if (mapDetails) {
    mapDetails.addEventListener("toggle", () => renderMap());
  }
}

// 14. Map

function setMapStatus(message) {
  const el = document.getElementById("mapStatus");
  if (el) el.textContent = message;
}

function drawWorldLandPath() {
  const container = document.getElementById("participantsMapLand");
  if (!container || !worldLandPath || container.querySelector("path")) return;

  const land = document.createElementNS("http://www.w3.org/2000/svg", "path");
  land.setAttribute("class", "world-land");
  land.setAttribute("d", worldLandPath);
  container.appendChild(land);
}

function loadWorldLandPath() {
  if (worldLandPath || worldLandPathFailed) {
    return Promise.resolve(Boolean(worldLandPath));
  }
  if (!worldLandPathPromise) {
    worldLandPathPromise = import("./src/world-land-path.js")
      .then(module => {
        worldLandPath = module.WORLD_LAND_PATH;
        drawWorldLandPath();
        return true;
      })
      .catch(error => {
        console.error("Could not load the optional world land outline:", error);
        worldLandPathFailed = true;
        setMapStatus(
          "The optional land outline could not load. Selected city markers and the participant table are still available."
        );
        return false;
      });
  }
  return worldLandPathPromise;
}

function addMapCityListItem(list, city, note = "") {
  const people = Number(city.people);
  const item = document.createElement("li");
  item.textContent = `${city.name}, ${city.country} — ${people} participant${people === 1 ? "" : "s"} (${city.tz})${note ? ` — ${note}` : ""}.`;
  list.appendChild(item);
}

function renderMap() {
  const details = document.getElementById("cardMap");
  const svg = document.getElementById("participantsMap");
  const markers = document.getElementById("participantsMapMarkers");
  const mapList = document.getElementById("participantsMapCities");
  const wrapper = document.getElementById("mapWrapper");
  if (!details || !svg || !markers) return;

  const activeCities = citiesInPoll.filter(city => Number(city.people) > 0);

  if (activeCities.length < 2) {
    details.hidden = true;
    details.open = false;
    markers.replaceChildren();
    if (mapList) mapList.replaceChildren();
    setMapStatus("");
    return;
  }

  details.hidden = false;
  if (!details.open) return;

  markers.replaceChildren();
  if (mapList) mapList.replaceChildren();

  if (!worldMap) {
    if (wrapper) wrapper.hidden = true;
    if (mapList) {
      activeCities.forEach(city => addMapCityListItem(mapList, city));
    }
    setMapStatus(
      "The optional map could not load. The participant table above still lists every selected city, time zone, and count."
    );
    return;
  }

  if (wrapper) wrapper.hidden = false;
  let mappedCount = 0;
  let missingCount = 0;

  activeCities.forEach(city => {
    const projected = worldMap.projectLatLonToSvg(city.lat, city.lon);
    if (mapList) {
      addMapCityListItem(
        mapList,
        city,
        projected ? "" : "not plotted: coordinates unavailable"
      );
    }
    if (!projected) {
      missingCount += 1;
      return;
    }

    mappedCount += 1;
    const people = Number(city.people);
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", projected.x.toFixed(1));
    circle.setAttribute("cy", projected.y.toFixed(1));
    circle.setAttribute("r", worldMap.markerRadius(people).toFixed(1));
    circle.setAttribute("class", "map-city");
    circle.setAttribute("data-city-slug", city.slug);
    circle.setAttribute("data-participants", String(people));

    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = `${city.name}, ${city.country} — ${people} participant${people === 1 ? "" : "s"} (${city.tz})`;
    circle.appendChild(title);
    markers.appendChild(circle);
  });

  let status =
    missingCount > 0
      ? `${mappedCount} of ${activeCities.length} selected cities are shown on the map. ${missingCount} selected ${missingCount === 1 ? "city has" : "cities have"} invalid or missing coordinates and ${missingCount === 1 ? "remains" : "remain"} in the participant table.`
      : "";
  if (worldLandPathFailed) {
    status = `${status ? `${status} ` : ""}The optional land outline could not load. Selected city markers and the participant table are still available.`;
  } else if (!worldLandPath) {
    status = `${status ? `${status} ` : ""}Showing ${mappedCount} selected cities. The land outline is loading.`;
  } else if (!status) {
    status = `Showing ${mappedCount} selected cities on the land-outline map.`;
  }
  setMapStatus(status);

  if (!worldLandPath && !worldLandPathFailed) {
    loadWorldLandPath().then(() => renderMap());
  }
  drawWorldLandPath();
}

// 15. Init

async function init() {
  // Initialize theme first to avoid flash
  initTheme();

  try {
    timeZoneRules = await import("./src/timezone-rules.js");
    meetingTime = await import("./src/meeting-time.js");
    meetingStateModule = await import("./src/meeting-state.js");
    meetingScoring = await import("./src/meeting-scoring.js");
  } catch (error) {
    console.error("Could not load time-zone rules or meeting state:", error);
    showError(
      "Time-zone rules could not be loaded. Check that this page is served over HTTP and the local rule, meeting-time, meeting-state, and meeting-scoring modules are available."
    );
    return;
  }

  try {
    worldMap = await import("./src/world-map.js");
  } catch (error) {
    console.error("Could not load the optional map geometry:", error);
    worldMap = null;
  }

  await loadCitiesJson();
  populateReferenceTimeZones();
  initEvents();
  
  const themePreference = document.getElementById("themePreference");
  if (themePreference) {
    themePreference.addEventListener("change", () => {
      setThemePreference(themePreference.value);
    });
  }

  initUserTimezoneInfo();
  initializeMeetingState();

  const cityInput = document.getElementById("cityInput");
  const representative = findCityForTimeZone(getReferenceZone());
  if (representative && cityInput) {
    cityInput.placeholder = representative.displayName;
  }

  renderCitiesTable();
  renderSuggestions();
  renderMap();
}

init();
