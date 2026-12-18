import test from "node:test";
import assert from "node:assert/strict";
import {
  APPOINTMENT_REMINDER_LEAD_MS,
  appointmentReminderDue,
  appointmentReminderMarker,
  appointmentReminderTemplate,
  normalizeNotificationPrefs,
  parseClock,
  quietDeferralMs,
  updateNotificationPrefs,
} from "./appointment-reminders.mjs";

// 2026-11-08T03:00:00Z is 04:00 in Douala (UTC+1), inside the 21:00-08:00 window.
const QUIET_AT = Date.parse("2026-11-08T03:00:00Z");
const DAY_AT = Date.parse("2026-11-08T10:00:00Z");

test("notification preferences default on with quiet hours", () => {
  assert.deepEqual(normalizeNotificationPrefs({}), {
    appointmentReminders: true,
    quietHours: { start: "21:00", end: "08:00" },
    timeZone: "Africa/Douala",
    reminderLeads: ["14d", "7d", "1d", "2h"],
  });
  assert.equal(normalizeNotificationPrefs({ appointmentReminders: false }).appointmentReminders, false);
});

test("preference updates reject bad times and time zones", () => {
  assert.equal(updateNotificationPrefs({}, { quietStart: "25:00" }).ok, false);
  assert.equal(updateNotificationPrefs({}, { quietStart: "08:00", quietEnd: "08:00" }).ok, false);
  assert.equal(updateNotificationPrefs({}, { timeZone: "Mars/Olympus" }).ok, false);
  assert.equal(updateNotificationPrefs({}, { appointmentReminders: "no" }).ok, false);
  const ok = updateNotificationPrefs(normalizeNotificationPrefs({}), {
    appointmentReminders: false,
    quietStart: "22:30",
    quietEnd: "07:15",
    timeZone: "Europe/Paris",
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.prefs.quietHours, { start: "22:30", end: "07:15" });
  assert.equal(ok.prefs.appointmentReminders, false);
  assert.equal(ok.prefs.timeZone, "Europe/Paris");
});

test("quiet hours defer a reminder to the end of the window", () => {
  const prefs = normalizeNotificationPrefs({});
  const deferred = quietDeferralMs(QUIET_AT, prefs);
  // 04:00 Douala -> 08:00 Douala, four hours later.
  assert.equal(deferred - QUIET_AT, 4 * 60 * 60 * 1000);
  assert.equal(quietDeferralMs(DAY_AT, prefs), DAY_AT);
  assert.equal(parseClock("21:00"), 21 * 60);
});

test("a quiet window that crosses midnight still defers the morning", () => {
  const prefs = normalizeNotificationPrefs({ quietHours: { start: "23:00", end: "06:00" } });
  // 23:30 Douala, 30 minutes after the window started -> 06:00 next day.
  const late = Date.parse("2026-11-07T22:30:00Z");
  assert.equal(quietDeferralMs(late, prefs) - late, 6.5 * 60 * 60 * 1000);
  // 07:00 Douala is outside the window.
  const morning = Date.parse("2026-11-08T06:00:00Z");
  assert.equal(quietDeferralMs(morning, prefs), morning);
});

test("only approved appointments within the lead window are due, once", () => {
  const now = Date.parse("2026-11-08T10:00:00Z");
  const appointment = {
    id: "appt-1",
    status: "approved",
    when: new Date(now + APPOINTMENT_REMINDER_LEAD_MS / 2).toISOString(),
    reminderFor: "",
  };
  assert.equal(appointmentReminderDue(appointment, now), true);
  assert.equal(appointmentReminderDue({ ...appointment, status: "negotiating" }, now), false);
  assert.equal(
    appointmentReminderDue({ ...appointment, when: new Date(now + APPOINTMENT_REMINDER_LEAD_MS * 2).toISOString() }, now),
    false,
  );
  assert.equal(
    appointmentReminderDue({ ...appointment, when: new Date(now - 60_000).toISOString() }, now),
    false,
  );
  assert.equal(appointmentReminderMarker(appointment), `appt-1:${appointment.when}`);
});

test("templates use the patient's language and first name", () => {
  const when = "2026-11-09T09:30:00Z";
  const en = appointmentReminderTemplate({
    language: "en",
    patientName: "Amina Fouda",
    clinicianName: "Dr Nkomo",
    facility: "Bonanjo Clinic",
    when,
  });
  assert.equal(en.language, "en");
  assert.match(en.title, /Visit reminder/);
  assert.match(en.body, /Hello Amina,? .*Dr Nkomo.*Bonanjo Clinic/);
  assert.match(en.sms, /^Samba Health reminder:/);

  const fr = appointmentReminderTemplate({
    language: "fr",
    patientName: "Amina Fouda",
    clinicianName: "Dr Nkomo",
    facility: "Clinique Bonanjo",
    when,
  });
  assert.equal(fr.language, "fr");
  assert.match(fr.title, /Rappel/);
  assert.match(fr.body, /Bonjour Amina,? .*Dr Nkomo/);
  assert.match(fr.sms, /^Rappel Samba Health/);
});
