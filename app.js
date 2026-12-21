// Configuration
const CITIES_URL = "data/timezones-complete.json";
const STORAGE_KEY = "global-meeting-helper-v1";
const THEME_STORAGE_KEY = "global-meeting-helper-theme";
let timeZoneRules = null;
let meetingTime = null;
let activeFoldKey = "";
let selectedFoldInstantMs = null;

// In-memory state
let allCities = [];              // all cities from JSON
let allCitiesByNameLower = {};   // name.toLowerCase() -> city object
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
function initTheme() {
  const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = storedTheme || (systemPrefersDark ? 'dark' : 'light');
  
  setTheme(theme);
  
  // Listen for system theme changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!localStorage.getItem(THEME_STORAGE_KEY)) {
      setTheme(e.matches ? 'dark' : 'light');
    }
  });
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const themeIcon = document.getElementById('themeIcon');
  if (themeIcon) {
    themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
  }
  const themeToggle = document.getElementById('themeToggle');
  if (themeToggle) {
    themeToggle.setAttribute('aria-label', 
      theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    );
  }
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setTheme(newTheme);
  localStorage.setItem(THEME_STORAGE_KEY, newTheme);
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
      const country = countryCode || entry.country || "";
      const tz = entry.tz || entry.timezone || "";
      const identifiers = Array.isArray(entry.identifiers)
        ? entry.identifiers.map(String)
        : [String(tz)];

      const lat = typeof entry.lat === "number" ? entry.lat : 0;
      const lon = typeof entry.lon === "number" ? entry.lon : 0;

      const displayName = countryCode ? `${name}, ${countryCode}` : String(name);

      return {
        slug: slugifyCity(name, countryCode),
        name: String(name),
        displayName,
        country: String(country),
        tz: String(tz),
        identifiers,
        lat,
        lon,
        people: 1
      };
    });

    // index by case-insensitive name and displayName for autocomplete lookup
    allCitiesByNameLower = {};
    allCities.forEach(c => {
      const nameKey = c.name.toLowerCase();
      allCitiesByNameLower[nameKey] = c;
      const displayKey = c.displayName.toLowerCase();
      if (displayKey !== nameKey) {
        allCitiesByNameLower[displayKey] = c;
      }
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

// 3. URL hash handling (with weights)

function updateHashFromCities() {
  if (!citiesInPoll.length) {
    window.location.hash = "";
    return;
  }

  const segments = citiesInPoll.map(c => {
    const people = Number(c.people) || 0;
    if (people > 1) {
      return `${c.slug}:${people}`;
    }
    return c.slug;
  });

  const hash = "#/utc/" + segments.join("/");
  window.location.hash = hash;
}

function parseHash() {
  const hash = window.location.hash || "";
  const parts = hash.replace(/^#\//, "").split("/").filter(Boolean);

  if (!parts.length) {
    return { reference: "utc", items: [] };
  }

  const [reference, ...citySegments] = parts;

  const items = citySegments.map(seg => {
    // format: slug or slug:count
    const [slug, countStr] = seg.split(":");
    let people = null;
    if (countStr !== undefined) {
      const n = parseInt(countStr, 10);
      if (Number.isFinite(n) && n > 1) {
        people = n;
      }
    }
    return { slug, people };
  });

  return {
    reference: reference || "utc",
    items
  };
}

function loadCitiesFromHash() {
  const { items } = parseHash();
  const result = [];

  for (const item of items) {
    const base = allCities.find(c => c.slug === item.slug);
    if (!base) continue;

    const clone = { ...base };
    if (item.people && item.people > 1) {
      clone.people = item.people;
    } else {
      clone.people = 1;
    }

    result.push(clone);
  }

  // sort east -> west
  result.sort((a, b) => b.lon - a.lon);
  citiesInPoll = result;
}

// 4. City add/remove

function addCityByName(nameRaw) {
  const name = (nameRaw || "").trim();
  const errEl = document.getElementById("addCityError");

  if (!name) {
    if (errEl) {
      errEl.textContent = "Please type a city name.";
      errEl.style.display = "block";
    }
    return;
  }

  const city = allCitiesByNameLower[name.toLowerCase()];
  if (!city) {
    if (errEl) {
      errEl.textContent = `No city named "${name}" found in data.`;
      errEl.style.display = "block";
    }
    return;
  }

  const already = citiesInPoll.find(c => c.slug === city.slug);
  if (already) {
    if (errEl) {
      errEl.textContent = `"${city.name}" is already in the list.`;
      errEl.style.display = "block";
    }
    return;
  }

  if (errEl) {
    errEl.textContent = "";
    errEl.style.display = "none";
  }

  const clone = { ...city, people: 1 };
  citiesInPoll.push(clone);
  citiesInPoll.sort((a, b) => b.lon - a.lon);

  updateHashFromCities();
  renderCitiesTable();
  renderSuggestions();
  saveStateToStorage();
}

// Auto-add when the user chooses an exact city name from the datalist
function autoAddCityIfExactMatch(nameRaw) {
  const name = (nameRaw || "").trim();
  if (!name) return;

  const city = allCitiesByNameLower[name.toLowerCase()];
  if (!city) return;

  const already = citiesInPoll.find(c => c.slug === city.slug);
  if (already) return;

  const clone = { ...city, people: 1 };
  citiesInPoll.push(clone);
  citiesInPoll.sort((a, b) => b.lon - a.lon);

  updateHashFromCities();
  renderCitiesTable();
  renderSuggestions();
  saveStateToStorage();
}

function removeCity(slug) {
  citiesInPoll = citiesInPoll.filter(c => c.slug !== slug);
  updateHashFromCities();
  renderCitiesTable();
  renderSuggestions();
  saveStateToStorage();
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

function ensureDefaultMeetingDate() {
  const dateEl = document.getElementById("dateInput");
  if (!dateEl || dateEl.value) return;

  dateEl.value = requireMeetingTime().getTodayDateValue(getReferenceZone());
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
    selectedFoldInstantMs = null;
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
        saveStateToStorage();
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

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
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

// 6. Scoring

function classifyHour(hour) {
  if (hour >= 9 && hour < 17) return "good";
  if ((hour >= 7 && hour < 9) || (hour >= 17 && hour < 21)) return "ok";
  if ((hour >= 5 && hour < 7) || (hour >= 21 && hour < 23)) return "poor";
  return "terrible";
}

function costForSlot(city, startUtc, meetingMinutes) {
  const startLocal = localTimeParts(startUtc, city.tz);
  const endLocal = localTimeParts(addMinutes(startUtc, meetingMinutes), city.tz);
  const hoursToCheck = [startLocal.hour, endLocal.hour];

  let raw = 0;
  for (const hour of hoursToCheck) {
    const cat = classifyHour(hour);
    if (cat === "good") raw += 0;
    else if (cat === "ok") raw += 1;
    else if (cat === "poor") raw += 3;
    else raw += 6;
  }
  const people = Math.max(1, city.people || 1);
  return raw * people;
}

function scoreSlot(cities, startUtc, meetingMinutes) {
  let score = 0;
  for (const city of cities) {
    score += costForSlot(city, startUtc, meetingMinutes);
  }
  return score;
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
  const baseMinute = settings.timeInfo ? settings.timeInfo.minute : 0;
  const candidates = new Set();

  // Keep the existing 06:00–21:00 local band for #14. Expanding to the full
  // reference-zone day and changing the scoring is issue #16.
  for (let hour = 6; hour <= 21; hour++) {
    const timeValue = `${pad2(hour)}:${pad2(baseMinute)}`;
    const resolution = requireMeetingTime().resolveWallTime(
      settings.dateValue,
      timeValue,
      settings.referenceZone
    );

    if (resolution.status === "valid") {
      candidates.add(resolution.instantMs);
    } else if (resolution.status === "ambiguous") {
      for (const choice of resolution.choices) candidates.add(choice.instantMs);
    }
  }

  return [...candidates].sort((a, b) => a - b);
}

function buildMeetingModel(cities, settings, proposedInstantMs) {
  const candidateInstants = getAutomaticCandidateInstants(settings);
  const searchSlots = candidateInstants.map(instantMs => {
    const startUtc = new Date(instantMs);
    return {
      startMs: instantMs,
      startUtc,
      score: scoreSlot(cities, startUtc, settings.lengthMinutes),
      isUserProposed: false
    };
  });

  searchSlots.sort((a, b) => a.score - b.score);
  const options = searchSlots.slice(0, 2).map(slot => ({ ...slot }));

  if (proposedInstantMs != null) {
    const existing = options.find(slot => slot.startMs === proposedInstantMs);
    if (existing) {
      existing.isUserProposed = true;
    } else {
      const startUtc = new Date(proposedInstantMs);
      options.push({
        startMs: proposedInstantMs,
        startUtc,
        score: scoreSlot(cities, startUtc, settings.lengthMinutes),
        isUserProposed: true
      });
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

  const optionsModel = options.map((slot, index) => ({
    letter: String.fromCharCode(65 + index),
    startMs: slot.startMs,
    endMs: slot.startMs + settings.lengthMinutes * 60 * 1000,
    score: slot.score,
    isUserProposed: slot.isUserProposed,
    cities: cities.map(city => {
      const timing = requireMeetingTime().describeMeetingInZone(
        slot.startMs,
        settings.lengthMinutes,
        city.tz
      );
      return {
        city,
        timing,
        category: classifyHour(timing.start.hour),
        dst: dstMap[city.slug] || null
      };
    })
  }));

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
  const hasCities       = citiesInPoll.length >= 1;
  const hasEnoughCities = citiesInPoll.length >= 2;

  const cardTimezones   = document.getElementById("cardTimezones");
  const cardSuggestions = document.getElementById("cardSuggestions");
  const cardMarkdown    = document.getElementById("cardMarkdown");
  const cardMap         = document.getElementById("cardMap");

  if (cardTimezones) {
    cardTimezones.style.display = hasCities ? "block" : "none";
  }
  if (cardSuggestions) {
    cardSuggestions.style.display = hasEnoughCities ? "block" : "none";
  }
  if (cardMarkdown) {
    cardMarkdown.style.display = hasEnoughCities ? "block" : "none";
  }
  if (cardMap) {
    cardMap.style.display = hasEnoughCities ? "block" : "none";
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

  const settings = getMeetingSettings();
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

    const spanCount = document.createElement("span");
    spanCount.textContent = city.people;
    spanCount.style.display = "inline-block";
    spanCount.style.minWidth = "2rem";
    spanCount.style.textAlign = "center";

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.textContent = "+";
    incBtn.className = "people-btn";

    decBtn.addEventListener("click", () => {
      const current = Number(city.people) || 0;
      city.people = Math.max(0, current - 1);
      spanCount.textContent = city.people;
      renderSuggestions();
      updateHashFromCities();
      saveStateToStorage();
    });

    incBtn.addEventListener("click", () => {
      const current = Number(city.people) || 0;
      city.people = current + 1;
      spanCount.textContent = city.people;
      renderSuggestions();
      updateHashFromCities();
      saveStateToStorage();
    });

    tdPeople.appendChild(decBtn);
    tdPeople.appendChild(spanCount);
    tdPeople.appendChild(incBtn);
    tr.appendChild(tdPeople);

    // Remove button
    const tdRemove = document.createElement("td");
    const btnRemove = document.createElement("button");
    btnRemove.type = "button";
    btnRemove.textContent = "Remove";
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

function renderMeetingFailure(message, settings, invalidFieldId = null) {
  const container = document.getElementById("suggestionsContainer");
  const markdownOutput = document.getElementById("markdownOutput");
  if (container) container.textContent = message;
  if (markdownOutput) markdownOutput.value = "";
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
  const settings = getMeetingSettings();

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

  if (citiesInPoll.length < 2) {
    container.textContent = "Add at least two time zones to see suggestions.";
    mdEl.value = "";
    updateCardsVisibility();
    return;
  }

  const model = buildMeetingModel(citiesInPoll, settings, proposedInstantMs);
  if (!model.options.length) {
    container.textContent = "No suggestions found.";
    mdEl.value = "";
    return;
  }

  renderSuggestionHtml(container, model);
  generateMarkdown(model);
  renderMap();
}

function renderSuggestionHtml(container, model) {
  let html = `<p class="small">Meeting date: ${model.dateValue} in ${model.referenceZone}. Time zone rules: IANA ${model.ruleVersion}.</p>`;

  const badges = {
    good: { className: "badge-good", text: "within 09:00-17:00" },
    ok: { className: "badge-ok", text: "early/late but reasonable" },
    poor: { className: "badge-bad", text: "quite painful" },
    terrible: { className: "badge-bad", text: "night hours" }
  };

  for (const option of model.options) {
    const extra = option.isUserProposed ? " (organizer's chosen time)" : "";
    html += `<h3>Option ${option.letter}${extra} (score ${option.score})</h3>`;
    html += `<div class="small">Start: ${formatUtcTimestamp(option.startMs)}; length ${model.lengthMinutes} minutes.</div>`;
    html += `<table><thead><tr><th>City</th><th>Local date and time (offset)</th><th>People</th><th>Comment</th></tr></thead><tbody>`;

    for (const entry of option.cities) {
      const badge = badges[entry.category] || badges.terrible;
      let extraNote = "";
      if (entry.dst && entry.dst.observes) {
        if (entry.dst.firstWeekAfter) {
          extraNote = " <strong>This is in the first week after a daylight-saving change.</strong>";
        } else if (entry.dst.upcoming) {
          extraNote = " Upcoming daylight-saving change within about a month.";
        }
      }

      html += `<tr>
        <td>${entry.city.name}</td>
        <td>${requireMeetingTime().formatLocalRange(entry.timing)}</td>
        <td>${entry.city.people}</td>
        <td><span class="badge ${badge.className}">${badge.text}</span>${extraNote}</td>
      </tr>`;
    }

    html += "</tbody></table>";
  }

  container.innerHTML = html;
}

function generateMarkdown(model) {
  const mdEl = document.getElementById("markdownOutput");
  if (!mdEl) return;

  let md = "We are trying to schedule a call. Here are the proposed options:\n\n";
  md += `Meeting date: ${model.dateValue} in ${model.referenceZone}. Time zone rules: IANA ${model.ruleVersion}.\n\n`;

  model.options.forEach((option, idx) => {
    const extra = option.isUserProposed ? " (organizer's chosen time)" : "";
    md += `${idx + 1}. **Option ${option.letter}${extra}**: ${formatUtcTimestamp(option.startMs)} (${model.lengthMinutes} minutes)\n`;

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
  md += "_Generated by a static GitHub Pages tool. TODO: optional GitHub API integration._\n";

  mdEl.value = md;
}

// 12. Local storage

function saveStateToStorage() {
  if (!window.localStorage) return;
  try {
    const state = {
      cities: citiesInPoll.map(c => ({
        slug: c.slug,
        people: c.people
      })),
params: {
  date: (document.getElementById("dateInput") || {}).value || "",
  timeEnabled: !!(document.getElementById("timeEnabled") && document.getElementById("timeEnabled").checked),
  time: (document.getElementById("timeInput") || {}).value || "",
  length: (document.getElementById("lengthInput") || {}).value || "",
  referenceZone: getReferenceZone()
}
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn("Could not save state:", e);
  }
}

function loadStateFromStorageIfNeeded() {
  if (!window.localStorage) return;
  if (citiesInPoll.length > 0) return; // hash already decided

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const state = JSON.parse(raw);

    // Restore cities
    if (Array.isArray(state.cities) && state.cities.length) {
      const restored = [];
      state.cities.forEach(item => {
        const base = allCities.find(c => c.slug === item.slug);
        if (!base) return;
        restored.push({
          ...base,
          people: Number.isFinite(item.people) && item.people >= 0 ? item.people : 1
        });
      });
      if (restored.length) {
        citiesInPoll = restored;
        citiesInPoll.sort((a, b) => b.lon - a.lon);
        updateHashFromCities();
      }
    }

    // Restore params
    if (state.params) {
      const p = state.params;
      const dateEl = document.getElementById("dateInput");
      const timeEl = document.getElementById("timeInput");
      const lenEl  = document.getElementById("lengthInput");
      const timeCb = document.getElementById("timeEnabled");
      const timeRow = document.getElementById("timeInputRow");
      const zoneEl = document.getElementById("referenceZoneInput");

      if (p.date && dateEl)   dateEl.value = p.date;
      if (typeof p.timeEnabled === "boolean" && timeCb && timeRow) {
        timeCb.checked = p.timeEnabled;
        timeRow.hidden = !p.timeEnabled;
      }
      if (p.time && timeEl)   timeEl.value = p.time;
      if (p.length && lenEl)  lenEl.value = p.length;
      if (
        p.referenceZone &&
        zoneEl &&
        [...zoneEl.options].some(option => option.value === p.referenceZone)
      ) {
        zoneEl.value = p.referenceZone;
      }
    }


  } catch (e) {
    console.warn("Could not load state:", e);
  }
}

// 13. Events

function initEvents() {
  const addCityForm = document.getElementById("addCityForm");
  const cityInput   = document.getElementById("cityInput");

  if (addCityForm && cityInput) {
    addCityForm.addEventListener("submit", (e) => {
      e.preventDefault();
      addCityByName(cityInput.value);
      cityInput.value = "";
    });

    cityInput.addEventListener("change", () => {
      autoAddCityIfExactMatch(cityInput.value);
      cityInput.value = "";
    });
  }

  const timeEnabled = document.getElementById("timeEnabled");
  const timeInputRow = document.getElementById("timeInputRow");

  if (timeEnabled && timeInputRow) {
    timeEnabled.addEventListener("change", () => {
      const enabled = timeEnabled.checked;
      timeInputRow.hidden = !enabled;

      renderCitiesTable();
      renderSuggestions();
      saveStateToStorage();
    });
  }


  const copyMarkdownBtn = document.getElementById("copyMarkdownBtn");
  if (copyMarkdownBtn) {
    copyMarkdownBtn.addEventListener("click", () => {
      const ta = document.getElementById("markdownOutput");
      if (!ta) return;
      ta.select();
      document.execCommand("copy");
    });
  }

  // Save meeting parameters on change
  ["dateInput", "timeInput", "lengthInput", "referenceZoneInput"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", () => {
      if (id === "referenceZoneInput") clearError();
      renderCitiesTable();
      renderSuggestions();
      saveStateToStorage();
    });
  });

  window.addEventListener("hashchange", () => {
    loadCitiesFromHash();
    renderCitiesTable();
    renderSuggestions();
    saveStateToStorage();
  });
}

// 14. Map


// Overall SVG viewBox used by the base map and overlay
const MAP_VIEWBOX_WIDTH  = 1800;
const MAP_VIEWBOX_HEIGHT = 900;

// Linear mapping from geographic coordinates to SVG coordinates:
//   x = MAP_LON_M * lon + MAP_LON_C
//   y = MAP_LAT_A * lat + MAP_LAT_B
// lon, lat in degrees.
const MAP_LON_M = 4.951703040211287;
const MAP_LON_C = 835.0654922175859;
const MAP_LAT_A = -5.277002539105562;
const MAP_LAT_B = 601.6106278617472;

function projectLatLonToSvg(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  const x = MAP_LON_M * lon + MAP_LON_C;
  const y = MAP_LAT_A * lat + MAP_LAT_B;

  return { x, y };
}

function renderMap() {
  const svg = document.getElementById("participantsMap");
  const cardMap = document.getElementById("cardMap");
  if (!svg) return;

  while (svg.firstChild) {
    svg.removeChild(svg.firstChild);
  }

  if (citiesInPoll.length < 2) {
    if (cardMap) cardMap.style.display = "none";
    return;
  }

  if (cardMap && cardMap.style.display === "none") {
    cardMap.style.display = "block";
  }

  const width = MAP_VIEWBOX_WIDTH;
  const height = MAP_VIEWBOX_HEIGHT;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(width));
  bg.setAttribute("height", String(height));
  bg.setAttribute("fill", "transparent");
  svg.appendChild(bg);

  citiesInPoll.forEach(city => {
    const proj = projectLatLonToSvg(city.lat, city.lon);
    if (!proj) return;

    const people = Math.max(1, Number(city.people) || 1);
    const radius = 4 + Math.sqrt(people) * 1.5;

    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", proj.x.toFixed(1));
    circle.setAttribute("cy", proj.y.toFixed(1));
    circle.setAttribute("r", radius.toFixed(1));
    circle.setAttribute(
      "class",
      people > 3 ? "map-city" : "map-city map-city-small"
    );

    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = `${city.name} (${city.tz}) – ${people} participant${people === 1 ? "" : "s"}`;
    circle.appendChild(title);

    svg.appendChild(circle);
  });
}

// 15. Init

async function init() {
  // Initialize theme first to avoid flash
  initTheme();

  try {
    timeZoneRules = await import("./src/timezone-rules.js");
    meetingTime = await import("./src/meeting-time.js");
  } catch (error) {
    console.error("Could not load time-zone rules:", error);
    showError(
      "Time-zone rules could not be loaded. Check that this page is served over HTTP and the local rule and meeting-time modules are available."
    );
    return;
  }

  await loadCitiesJson();
  populateReferenceTimeZones();
  initEvents();
  
  // Add theme toggle event listener
  const themeToggle = document.getElementById('themeToggle');
  if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
  }

  initUserTimezoneInfo();
  loadCitiesFromHash();
  loadStateFromStorageIfNeeded();
  ensureDefaultMeetingDate();

  const cityInput = document.getElementById("cityInput");
  const representative = findCityForTimeZone(getReferenceZone());
  if (representative && cityInput) {
    cityInput.placeholder = representative.displayName;
  }

  const timeCb = document.getElementById("timeEnabled");
  const timeRow = document.getElementById("timeInputRow");
  if (timeCb && timeRow) timeRow.hidden = !timeCb.checked;

  renderCitiesTable();
  renderSuggestions();
  renderMap();
}

init();
