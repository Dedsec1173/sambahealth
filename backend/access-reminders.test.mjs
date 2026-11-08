/**
 * Unit tests for the out-of-app renewal reminder (access-reminders.mjs).
 *
 * The copy is the whole feature here, so these tests pin the two variants
 * (with and without an expiry), the single-segment SMS budget, the absence of
 * a double dash (cahier des charges §7), the resend cooldown, and the fact that
 * the delivery receipt never leaks a destination.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_REMINDER_WINDOW_DAYS,
  REMINDER_COOLDOWN_MS,
  buildRenewalReminder,
  cooldownMinutes,
  describeDelivery,
  formatReminderDate,
  normalizeLanguage,
  reminderCooldownRemaining,
  shouldAutoRemind,
} from "./access-reminders.mjs";

const EXPIRES = "2026-10-27T12:00:00.000Z";

test("formatReminderDate prints a short human date and blanks a missing one", () => {
  assert.equal(formatReminderDate(EXPIRES), "27 Oct 2026");
  assert.equal(formatReminderDate(""), "");
  assert.equal(formatReminderDate("not a date"), "");
  assert.equal(formatReminderDate(null), "");
});

test("the SMS names the doctor, the action and the expiry", () => {
  const { sms } = buildRenewalReminder({
    patientName: "Amina Fouda",
    doctorName: "Dr. Samuel Nkomo",
    expiresAt: EXPIRES,
  });
  assert.match(sms, /^Samba Health:/);
  assert.ok(sms.includes("Dr. Samuel Nkomo"));
  assert.ok(sms.includes("27 Oct 2026"));
  assert.ok(sms.includes("tap Renew"));
  assert.ok(sms.length <= 160, `SMS should stay in one segment, got ${sms.length} chars`);
  assert.ok(!sms.includes("--"), "no double dash in product text");
});

test("the SMS still works without an expiry, and asks for a new code", () => {
  const { sms, subject } = buildRenewalReminder({
    doctorName: "Dr. Samuel Nkomo",
    expiresAt: "",
  });
  assert.ok(sms.includes("share a new access code"));
  assert.ok(!sms.includes("Expires"), "no empty expiry clause");
  assert.ok(sms.length <= 160, `SMS length ${sms.length}`);
  assert.ok(!subject.includes("before"), "the subject has no dangling date");
});

test("the email carries the patient, the doctor, the expiry and the privacy line", () => {
  const { subject, text } = buildRenewalReminder({
    patientName: "Amina Fouda",
    doctorName: "Dr. Samuel Nkomo",
    expiresAt: EXPIRES,
  });
  assert.ok(subject.includes("27 Oct 2026"));
  assert.ok(text.startsWith("Hello Amina Fouda,"));
  assert.ok(text.includes("Dr. Samuel Nkomo"));
  assert.ok(text.includes("27 Oct 2026"));
  assert.ok(text.includes("tap Renew"));
  assert.ok(text.includes("nothing is shared before then"));
  assert.ok(text.includes("Samba Health - I am because we are."));
  assert.ok(!text.includes("--"), "no double dash in product text");
});

test("fallbacks keep the reminder usable when names are missing", () => {
  const { sms } = buildRenewalReminder({});
  assert.ok(sms.includes("Your doctor asks you"));
  assert.ok(!sms.includes("undefined"));
});

test("the cooldown blocks a second send, then releases it", () => {
  const now = Date.parse("2026-10-20T10:00:00.000Z");
  assert.equal(reminderCooldownRemaining(undefined, now), 0, "never sent means no wait");
  assert.equal(reminderCooldownRemaining("garbage", now), 0);

  const justSent = new Date(now - 60_000).toISOString();
  const remaining = reminderCooldownRemaining(justSent, now);
  assert.ok(remaining > 8 * 60_000 && remaining <= REMINDER_COOLDOWN_MS, `remaining ${remaining}`);
  assert.equal(cooldownMinutes(remaining), 9);

  const longAgo = new Date(now - REMINDER_COOLDOWN_MS - 1000).toISOString();
  assert.equal(reminderCooldownRemaining(longAgo, now), 0);
  assert.equal(cooldownMinutes(0), 0);
});

test("the patient's language picks the copy, and only en/fr are supported", () => {
  assert.equal(normalizeLanguage("FR"), "fr");
  assert.equal(normalizeLanguage("fr-FR"), "fr");
  assert.equal(normalizeLanguage("de"), "en");
  assert.equal(normalizeLanguage(undefined), "en");
  assert.equal(formatReminderDate(EXPIRES, "fr"), "27 oct. 2026");

  const fr = buildRenewalReminder({
    patientName: "Amina Fouda",
    doctorName: "Dr. Samuel Nkomo",
    expiresAt: EXPIRES,
    language: "fr",
  });
  assert.equal(fr.language, "fr");
  assert.match(fr.sms, /^Samba Health :/);
  assert.ok(fr.sms.includes("Dr. Samuel Nkomo"));
  assert.ok(fr.sms.includes("27 oct. 2026"));
  assert.ok(fr.sms.includes("Renouveler"));
  assert.ok(fr.sms.length <= 160, `French SMS should stay in one segment, got ${fr.sms.length}`);
  assert.ok(!fr.sms.includes("--"), "no double dash in product text");
  assert.ok(fr.subject.includes("27 oct. 2026"));
  assert.ok(fr.text.startsWith("Bonjour Amina Fouda,"));
  assert.ok(fr.text.includes("Samba Health - Je suis parce que nous sommes."));
  assert.ok(!fr.text.includes("Hello Amina"), "no English leak in a French reminder");
});

test("the French fallbacks stay readable when names are missing", () => {
  const fr = buildRenewalReminder({ language: "fr" });
  assert.ok(fr.sms.includes("Votre médecin"));
  assert.ok(!fr.sms.includes("Expires"), "no English expiry clause");
  assert.ok(fr.text.startsWith("Bonjour,"), "no dangling name");
  assert.ok(!fr.text.includes("undefined"));
});

test("the sweep only chases a live grant that is about to expire, once", () => {
  const now = Date.parse("2026-10-20T10:00:00.000Z");
  const inDays = (days) => new Date(now + days * 86400000).toISOString();
  const live = (days) => ({ status: "active", expiresAt: inDays(days) });

  assert.equal(AUTO_REMINDER_WINDOW_DAYS, 3);
  assert.equal(shouldAutoRemind({ grant: live(1), now }), true, "a grant inside the window is chased");
  assert.equal(shouldAutoRemind({ grant: live(0.2), now }), true);
  assert.equal(shouldAutoRemind({ grant: live(10), now }), false, "a fresh grant is left alone");
  assert.equal(shouldAutoRemind({ grant: { ...live(1), status: "revoked" }, now }), false);
  assert.equal(shouldAutoRemind({ grant: { status: "active", expiresAt: inDays(-1) }, now }), false);
  assert.equal(shouldAutoRemind({ grant: { status: "active" }, now }), false, "no expiry, no chase");
  assert.equal(shouldAutoRemind({ grant: null, now }), false);

  const grant = live(2);
  assert.equal(
    shouldAutoRemind({ grant, lastAutoReminderFor: grant.expiresAt, now }),
    false,
    "one automatic reminder per expiry window",
  );
  assert.equal(
    shouldAutoRemind({ grant, lastReminderAt: new Date(now - 2 * 3600000).toISOString(), now }),
    false,
    "a reminder sent two hours ago is not repeated",
  );
  assert.equal(
    shouldAutoRemind({ grant, lastReminderAt: new Date(now - 30 * 3600000).toISOString(), now }),
    true,
    "a day-old reminder no longer blocks the sweep",
  );
});

test("the delivery receipt masks destinations and drops provider secrets", () => {
  const receipt = describeDelivery([
    { channel: "sms", provider: "twilio", maskedDest: "***0408", ok: true, token: "secret" },
    { channel: "email", provider: "log", maskedDest: "am***@samba.health", ok: true },
    { channel: "email", provider: "brevo", maskedDest: "am***@samba.health", ok: false, error: "quota" },
  ]);
  assert.deepEqual(receipt, [
    { channel: "sms", provider: "twilio", maskedDest: "***0408", ok: true, error: "" },
    { channel: "email", provider: "log", maskedDest: "am***@samba.health", ok: true, error: "" },
    { channel: "email", provider: "brevo", maskedDest: "am***@samba.health", ok: false, error: "quota" },
  ]);
  assert.equal(JSON.stringify(receipt).includes("secret"), false);
  assert.deepEqual(describeDelivery(), []);
});
