/**
 * Appointment reminders (Phase 4 / P1-10).
 *
 * Pure scheduling helpers: preference validation, quiet-hours deferral and the
 * FR/EN templates. The server owns delivery (push outbox with an SMS fallback)
 * so this module stays testable without a clock, a database or a provider.
 */

export const APPOINTMENT_REMINDER_LEAD_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_QUIET_HOURS = { start: "21:00", end: "08:00" };
export const DEFAULT_TIME_ZONE = "Africa/Douala";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * When a confirmed visit is announced, furthest first. The patient can switch
 * any stage off in their preferences (`reminderLeads`).
 */
export const REMINDER_STAGES = [
  { id: "14d", leadMs: 14 * DAY_MS },
  { id: "7d", leadMs: 7 * DAY_MS },
  { id: "1d", leadMs: DAY_MS },
  { id: "2h", leadMs: 2 * HOUR_MS },
];
export const DEFAULT_REMINDER_LEADS = REMINDER_STAGES.map((stage) => stage.id);

/** Known stage ids in canonical order, or null when the input is not a list. */
export function normalizeReminderLeads(value) {
  if (!Array.isArray(value)) return null;
  const wanted = new Set(value.map((item) => String(item)));
  return DEFAULT_REMINDER_LEADS.filter((id) => wanted.has(id));
}

export function normalizeNotificationPrefs(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const quiet = source.quietHours && typeof source.quietHours === "object" ? source.quietHours : {};
  const start = HHMM.test(String(quiet.start || "")) ? String(quiet.start) : DEFAULT_QUIET_HOURS.start;
  const end = HHMM.test(String(quiet.end || "")) ? String(quiet.end) : DEFAULT_QUIET_HOURS.end;
  return {
    appointmentReminders: source.appointmentReminders !== false,
    quietHours: { start, end: start === end ? DEFAULT_QUIET_HOURS.end : end },
    timeZone: validTimeZone(source.timeZone) ? String(source.timeZone) : DEFAULT_TIME_ZONE,
    reminderLeads: normalizeReminderLeads(source.reminderLeads) ?? [...DEFAULT_REMINDER_LEADS],
  };
}

function validTimeZone(value) {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: String(value) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Apply a partial update from the patient. Unknown fields are ignored, and an
 * invalid value rejects the whole update instead of silently half-applying it.
 */
export function updateNotificationPrefs(current, patch) {
  const base = normalizeNotificationPrefs(current);
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, error: "Send a JSON object with notification preferences." };
  }
  if ("appointmentReminders" in patch && typeof patch.appointmentReminders !== "boolean") {
    return { ok: false, error: "appointmentReminders must be true or false." };
  }
  for (const field of ["quietStart", "quietEnd"]) {
    if (field in patch && !HHMM.test(String(patch[field] ?? ""))) {
      return { ok: false, error: `${field} must be a 24-hour time such as 21:00.` };
    }
  }
  if ("timeZone" in patch && !validTimeZone(patch.timeZone)) {
    return { ok: false, error: "timeZone must be an IANA name such as Africa/Douala." };
  }
  if (
    "reminderLeads" in patch &&
    (!Array.isArray(patch.reminderLeads) ||
      patch.reminderLeads.some((id) => !DEFAULT_REMINDER_LEADS.includes(String(id))))
  ) {
    return {
      ok: false,
      error: `reminderLeads must list stages among ${DEFAULT_REMINDER_LEADS.join(", ")}.`,
    };
  }

  const next = {
    appointmentReminders:
      "appointmentReminders" in patch ? patch.appointmentReminders : base.appointmentReminders,
    quietHours: {
      start: "quietStart" in patch ? String(patch.quietStart) : base.quietHours.start,
      end: "quietEnd" in patch ? String(patch.quietEnd) : base.quietHours.end,
    },
    timeZone: "timeZone" in patch ? String(patch.timeZone) : base.timeZone,
    reminderLeads:
      "reminderLeads" in patch ? normalizeReminderLeads(patch.reminderLeads) : base.reminderLeads,
  };
  if (next.quietHours.start === next.quietHours.end) {
    return { ok: false, error: "Quiet hours must start and end at different times." };
  }
  return { ok: true, prefs: next, error: "" };
}

export function parseClock(value) {
  const match = HHMM.exec(String(value || ""));
  if (!match) return null;
  const [hour, minute] = String(value).split(":").map(Number);
  return hour * 60 + minute;
}

function minutesInTimeZone(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: normalizeNotificationPrefs({ timeZone }).timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return (hour % 24) * 60 + minute;
}

/**
 * If `at` falls inside the patient's quiet hours, return the next timestamp at
 * which the window ends. DST transitions are approximated by the wall-clock
 * end time; a one-hour drift is acceptable for a reminder.
 */
export function quietDeferralMs(at, prefs) {
  const normalized = normalizeNotificationPrefs(prefs);
  const start = parseClock(normalized.quietHours.start);
  const end = parseClock(normalized.quietHours.end);
  if (start == null || end == null || start === end) return at;
  const minutes = minutesInTimeZone(at, normalized.timeZone);
  const inWindow = start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
  if (!inWindow) return at;
  const untilEnd = (end - minutes + 1440) % 1440 || 1440;
  return at + untilEnd * 60_000;
}

export function appointmentReminderDue(appointment, now = Date.now(), leadMs = APPOINTMENT_REMINDER_LEAD_MS) {
  if (!appointment || appointment.status !== "approved") return false;
  const when = Date.parse(String(appointment.when || ""));
  if (!Number.isFinite(when)) return false;
  const delta = when - now;
  return delta > 0 && delta <= leadMs;
}

export function appointmentReminderMarker(appointment, stage = "") {
  const base = `${appointment?.id || ""}:${appointment?.when || ""}`;
  return stage ? `${base}:${stage}` : base;
}

/**
 * The reminder stage to send now, or null.
 *
 * Only the closest stage whose window is open counts, so a visit booked three
 * days out gets one "coming up" reminder (the 7-day stage) rather than a late
 * 14-day one too. Markers carry the visit time, so a moved visit is announced
 * again.
 */
export function dueReminderStage(appointment, now = Date.now(), leads = DEFAULT_REMINDER_LEADS) {
  if (!appointment || appointment.status !== "approved") return null;
  const when = Date.parse(String(appointment.when || ""));
  if (!Number.isFinite(when)) return null;
  const delta = when - now;
  if (delta <= 0) return null;
  let current = null;
  for (const stage of REMINDER_STAGES) {
    if ((leads || []).includes(stage.id) && delta <= stage.leadMs) current = stage;
  }
  if (!current) return null;
  const sent = Array.isArray(appointment.remindersSent) ? appointment.remindersSent : [];
  return sent.includes(appointmentReminderMarker(appointment, current.id)) ? null : current.id;
}

export function appointmentReminderTemplate({
  language = "en",
  patientName = "",
  clinicianName = "",
  facility = "",
  when,
  timeZone = DEFAULT_TIME_ZONE,
  stage = "",
} = {}) {
  const lang = String(language || "en").toLowerCase().startsWith("fr") ? "fr" : "en";
  const date = new Date(when);
  const label = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: normalizeNotificationPrefs({ timeZone }).timeZone,
      }).format(date)
    : "";
  const first = String(patientName || "").trim().split(/\s+/)[0] || "";
  const doctor = String(clinicianName || "").trim();
  const place = String(facility || "").trim();

  const leadFr = { "14d": "dans deux semaines", "7d": "dans une semaine", "1d": "demain", "2h": "dans deux heures" }[stage] || "";
  const leadEn = { "14d": "in two weeks", "7d": "in one week", "1d": "tomorrow", "2h": "in two hours" }[stage] || "";

  if (lang === "fr") {
    return {
      language: "fr",
      title: "Rappel de rendez-vous",
      body: `Bonjour ${first || "à vous"}, rappel de votre rendez-vous avec ${doctor} à ${place} le ${label}.`,
      sms: `Rappel Samba Health : ${doctor} à ${place} le ${label}.`,
      message:
        `Rappel${leadFr ? ` : votre visite est ${leadFr}` : ""}. Rendez-vous avec ${doctor} à ${place} le ${label}. ` +
        "Touchez Confirmer pour confirmer votre présence, ou proposez un autre horaire.",
    };
  }
  return {
    language: "en",
    title: "Visit reminder",
    body: `Hello ${first || "there"}, this is a reminder of your visit with ${doctor} at ${place} on ${label}.`,
    sms: `Samba Health reminder: ${doctor} at ${place} on ${label}.`,
    message:
      `Reminder${leadEn ? `: your visit is ${leadEn}` : ""}. You are seeing ${doctor} at ${place} on ${label}. ` +
      "Tap Confirm to confirm you will come, or propose another time.",
  };
}
