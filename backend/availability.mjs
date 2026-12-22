/**
 * Clinic availability + booking rules (WS-4).
 *
 * Extracted from `server.mjs` so the scheduling rules can be unit-tested
 * without booting the HTTP server — the same pattern as `otp-guards.mjs` and
 * `store.mjs`. The server imports these functions directly; nothing here
 * touches the network, the store or the filesystem.
 *
 * An availability document is:
 *
 *   {
 *     slotMinutes: 30,                       // booking granularity, >= 15
 *     weekly: [ { day: 1, start: "09:00", end: "12:00" } ],   // day 0=Sun..6=Sat
 *     timeOff: [ { from: ISO, to: ISO, reason: "" } ]          // date-specific blocks
 *   }
 *
 * `weekly` uses the clinic's wall-clock timezone (Africa/Douala, UTC+1).
 */

/** Wall-clock timezone every clinic slot is expressed in. */
export const CLINIC_TZ = "Africa/Douala";

/** Hard cap on stored time-off blocks (defends against unbounded payloads). */
export const MAX_TIME_OFF_BLOCKS = 120;

/** Hard cap on weekly windows (a week only has 7 days; 40 is generous). */
export const MAX_WEEKLY_WINDOWS = 40;

/** Longest accepted time-off reason, in characters. */
export const MAX_TIME_OFF_REASON_CHARS = 120;

/** Smallest booking granularity. */
export const MIN_SLOT_MINUTES = 15;

/** Weekday names keyed by the JavaScript 0=Sunday convention. */
export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The baseline week used by seeded doctors and as a fallback. */
export function defaultAvailability() {
  return {
    slotMinutes: 30,
    weekly: [
      { day: 1, start: "09:00", end: "12:00" },
      { day: 1, start: "14:00", end: "17:00" },
      { day: 2, start: "09:00", end: "12:00" },
      { day: 2, start: "14:00", end: "17:00" },
      { day: 3, start: "09:00", end: "12:00" },
      { day: 3, start: "14:00", end: "17:00" },
      { day: 4, start: "09:00", end: "12:00" },
      { day: 4, start: "14:00", end: "17:00" },
      { day: 5, start: "09:00", end: "12:00" },
    ],
    timeOff: [],
  };
}

/** `7` -> `"07"`. */
function pad2(value) {
  return String(value).padStart(2, "0");
}

/** `"09:30"` -> `570`. Returns null when the value is not a valid `HH:MM`. */
export function parseHm(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Date | ISO string -> ISO string, or null when unparseable. */
function toIso(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (value == null || value === "") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** Normalise one weekly window, or null when it is malformed. */
export function normalizeWindow(item) {
  if (!item || typeof item !== "object") return null;
  const day = Number(item.day);
  const start = String(item.start || "").trim();
  const end = String(item.end || "").trim();
  if (!Number.isInteger(day) || day < 0 || day > 6) return null;
  const startMinutes = parseHm(start);
  const endMinutes = parseHm(end);
  if (startMinutes == null || endMinutes == null) return null;
  if (endMinutes <= startMinutes) return null;
  return { day, start, end };
}

/** Normalise one time-off block, or null when it is malformed. */
export function normalizeTimeOff(item) {
  if (!item || typeof item !== "object") return null;
  const from = toIso(item.from);
  const to = toIso(item.to);
  if (!from || !to) return null;
  if (new Date(to).getTime() <= new Date(from).getTime()) return null;
  const reason = String(item.reason || "").trim().slice(0, MAX_TIME_OFF_REASON_CHARS);
  return { from, to, reason };
}

/**
 * Normalise any stored/published availability document.
 *
 * Semantics worth knowing:
 *   - a missing/invalid `weekly` falls back to the default week, but an
 *     explicitly empty array is honoured (a doctor may stop taking bookings).
 *   - invalid windows are dropped; valid ones are sorted by day then start.
 *   - time-off blocks are sorted by start time.
 */
export function normalizeAvailability(raw) {
  const fallback = defaultAvailability();
  if (!raw || typeof raw !== "object") return fallback;

  const slotMinutes = Number(raw.slotMinutes);
  const weekly = Array.isArray(raw.weekly)
    ? raw.weekly
        .map(normalizeWindow)
        .filter(Boolean)
        .sort((a, b) => a.day - b.day || parseHm(a.start) - parseHm(b.start))
        .slice(0, MAX_WEEKLY_WINDOWS)
    : fallback.weekly;

  const timeOff = Array.isArray(raw.timeOff)
    ? raw.timeOff
        .map(normalizeTimeOff)
        .filter(Boolean)
        .sort((a, b) => String(a.from).localeCompare(String(b.from)))
        .slice(0, MAX_TIME_OFF_BLOCKS)
    : [];

  return {
    slotMinutes:
      Number.isFinite(slotMinutes) && slotMinutes >= MIN_SLOT_MINUTES ? slotMinutes : fallback.slotMinutes,
    // Only fall back when `weekly` was not an array at all.
    weekly: Array.isArray(raw.weekly) ? weekly : fallback.weekly,
    timeOff,
  };
}

/** Day-of-week (0=Sun) for a `YYYY-MM-DD` string, or -1 when invalid. */
export function weekdayFromYmd(dayYmd) {
  const parts = String(dayYmd || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return -1;
  const [year, month, day] = parts;
  // Noon UTC avoids DST edge cases when deriving the weekday for Cameroon.
  const stamp = new Date(Date.UTC(year, month - 1, day, 11, 0, 0));
  return clinicWallParts(stamp).day;
}

/**
 * Convert an instant to the clinic's wall-clock parts.
 * Timezone-stable across the process because it goes through Intl.
 */
export function clinicWallParts(whenDate) {
  const stamp = whenDate instanceof Date ? whenDate : new Date(whenDate);
  if (Number.isNaN(stamp.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: CLINIC_TZ,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(stamp)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    day: dayMap[parts.weekday] ?? stamp.getUTCDay(),
    year: Number(parts.year),
    month: Number(parts.month),
    date: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** `YYYY-MM-DD` key in clinic wall-clock time for an instant. */
export function clinicDayKey(whenDate) {
  const wall = clinicWallParts(whenDate);
  if (!wall) return "";
  return `${wall.year}-${pad2(wall.month)}-${pad2(wall.date)}`;
}

/**
 * Confirmed visits on one clinic day, for the doctor's today schedule.
 * Unconfirmed booking requests are listed separately as pending requests.
 */
export function confirmedVisitsOnDay(appointments, dayKey) {
  return (appointments || []).filter(
    (item) => item.status === "approved" && clinicDayKey(item.when) === dayKey,
  );
}

/** True when `whenDate` lands inside any time-off block. */
export function isWithinTimeOff(availability, whenDate) {
  const stamp = whenDate instanceof Date ? whenDate : new Date(whenDate);
  if (Number.isNaN(stamp.getTime())) return false;
  const time = stamp.getTime();
  return (availability?.timeOff || []).some((block) => {
    const from = new Date(block.from).getTime();
    const to = new Date(block.to).getTime();
    return time >= from && time < to;
  });
}

/** True when `whenDate` falls inside a published window and outside time-off. */
export function isWithinAvailability(availability, whenDate) {
  const wall = clinicWallParts(whenDate);
  if (!wall) return false;
  if (isWithinTimeOff(availability, whenDate)) return false;
  const windows = (availability?.weekly || []).filter((item) => item.day === wall.day);
  if (!windows.length) return false;
  return windows.some((item) => {
    const start = parseHm(item.start);
    const end = parseHm(item.end);
    if (start == null || end == null) return false;
    return wall.minutes >= start && wall.minutes < end;
  });
}

/**
 * Open booking slots for one clinic day.
 *
 * @param {object}   options
 * @param {object}   options.availability  normalised availability
 * @param {string}   options.dayYmd        `YYYY-MM-DD` in clinic time
 * @param {string[]} [options.takenWhens]  ISO instants already booked
 * @param {number}   [options.nowMs]       "now" override for deterministic tests
 * @returns {{when:string,label:string}[]}
 */
export function listOpenSlots({ availability, dayYmd, takenWhens = [], nowMs = Date.now() } = {}) {
  const parts = String(dayYmd || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return [];
  const [year, month, day] = parts;
  const weekday = weekdayFromYmd(dayYmd);
  if (weekday < 0) return [];
  const windows = (availability?.weekly || []).filter((item) => item.day === weekday);
  const step = availability?.slotMinutes || 30;
  const taken = new Set(
    (Array.isArray(takenWhens) ? takenWhens : [])
      .map((when) => clinicWallParts(when))
      .filter(Boolean)
      .map((wall) => `${wall.year}-${pad2(wall.month)}-${pad2(wall.date)}T${pad2(wall.hour)}:${pad2(wall.minute)}`),
  );
  const slots = [];
  for (const window of windows) {
    const start = parseHm(window.start);
    const end = parseHm(window.end);
    if (start == null || end == null) continue;
    for (let minutes = start; minutes + step <= end; minutes += step) {
      const hours = Math.floor(minutes / 60);
      const mins = minutes % 60;
      // Wall-clock Cameroon time without a trailing Z so clients keep the clinic hour.
      const whenLocal = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hours)}:${pad2(mins)}:00`;
      const probe = new Date(`${whenLocal}+01:00`);
      if (Number.isNaN(probe.getTime()) || probe.getTime() < nowMs) continue;
      if (isWithinTimeOff(availability, probe)) continue;
      const key = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hours)}:${pad2(mins)}`;
      if (taken.has(key)) continue;
      slots.push({ when: whenLocal, label: `${pad2(hours)}:${pad2(mins)}` });
    }
  }
  return slots;
}
