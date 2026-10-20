/**
 * Access renewal reminders, outside the app.
 *
 * The patient can revoke or let their grant expire while the doctor is still
 * looking after them. The in-app message thread survives that (see
 * `careRelationshipExists` in `server.mjs`), but a patient who is not opening
 * the app will never read it — so the reminder reaches their phone or inbox.
 * This module owns the copy (English and French, chosen by the patient's own
 * saved language, not the clinician's), the resend guard, and the rule that
 * decides when an unattended grant is worth chasing.
 *
 * Pure and dependency-free beyond the consent helpers, so it can be unit-tested
 * without booting the server (same split as `consent-liveness.mjs`).
 */

import { daysLeft, grantIsLive } from "./consent-liveness.mjs";

/** Do not message the same patient twice inside this window, per care link. */
export const REMINDER_COOLDOWN_MS = 10 * 60 * 1000;

/** Chase a grant once it enters this many days of remaining life. */
export const AUTO_REMINDER_WINDOW_DAYS = 3;

/** Never auto-chase closer than this to any previous reminder (manual or auto). */
export const AUTO_REMINDER_GAP_MS = 24 * 60 * 60 * 1000;

const SUPPORTED = new Set(["en", "fr"]);

/** Coerce a stored value to one of the two supported languages. */
export function normalizeLanguage(value) {
  const code = String(value ?? "").trim().toLowerCase().slice(0, 2);
  return SUPPORTED.has(code) ? code : "en";
}

/**
 * Short, human date for the expiry ("27 Oct 2026" / "27 oct. 2026"). Returns ""
 * when the value is missing or unparseable, so callers can fall back to the
 * no-expiry copy.
 */
export function formatReminderDate(expiresAt, language = "en", timeZone = "Africa/Douala") {
  const date = new Date(expiresAt ?? "");
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(normalizeLanguage(language) === "fr" ? "fr-FR" : "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

function englishCopy({ name, doctor, when }) {
  return {
    sms: when
      ? `Samba Health: ${doctor} asks you to renew access to your health record. Open the app, go to Access and tap Renew. Expires ${when}.`
      : `Samba Health: ${doctor} asks you to share a new access code for your health record. Open the app and go to Access.`,
    subject: when
      ? `Renew your Samba Health access before ${when}`
      : "Share a new Samba Health access code",
    text: [
      `Hello ${name},`,
      "",
      `${doctor} is caring for you with Samba Health and needs your consent to keep reading your health record.`,
      "",
      when
        ? `Your access expires on ${when}. Open the Samba Health app, go to Access and tap Renew.`
        : "Your access has no active code right now. Open the Samba Health app, go to Access and tap Share with doctor.",
      "",
      "Access stays closed until you renew, and nothing is shared before then.",
      "",
      "If you did not expect this message, ignore it. Your record stays private.",
      "",
      "Samba Health - I am because we are.",
    ].join("\n"),
  };
}

function frenchCopy({ name, doctor, when }) {
  const hello = name === "there" ? "Bonjour," : `Bonjour ${name},`;
  return {
    sms: when
      ? `Samba Health : ${doctor} vous demande de renouveler l'accès à votre dossier. Ouvrez l'application, Accès, puis Renouveler. Expire le ${when}.`
      : `Samba Health : ${doctor} vous demande de partager un nouveau code d'accès à votre dossier. Ouvrez l'application puis Accès.`,
    subject: when
      ? `Renouvelez votre accès Samba Health avant le ${when}`
      : "Partagez un nouveau code d'accès Samba Health",
    text: [
      hello,
      "",
      `${doctor} vous suit avec Samba Health et a besoin de votre consentement pour continuer à lire votre dossier de santé.`,
      "",
      when
        ? `Votre accès expire le ${when}. Ouvrez l'application Samba Health, allez dans Accès et appuyez sur Renouveler.`
        : "Votre accès n'a aucun code actif en ce moment. Ouvrez l'application Samba Health, allez dans Accès et appuyez sur Partager avec le médecin.",
      "",
      "L'accès reste fermé jusqu'au renouvellement, et rien n'est partagé avant.",
      "",
      "Si vous n'attendiez pas ce message, ignorez-le. Votre dossier reste privé.",
      "",
      "Samba Health - Je suis parce que nous sommes.",
    ].join("\n"),
  };
}

/**
 * The reminder in both channels, in the patient's language.
 *
 * The SMS is kept to one segment where the copy allows it (a long doctor name
 * is the only thing that pushes it over), and the email repeats the same ask
 * with the context a patient needs to trust the link: who is asking, what is
 * still closed, and that ignoring it changes nothing.
 */
export function buildRenewalReminder({ patientName, doctorName, expiresAt, language = "en" } = {}) {
  const lang = normalizeLanguage(language);
  const name = String(patientName || "").trim() || "there";
  const doctor = String(doctorName || "").trim() || (lang === "fr" ? "Votre médecin" : "Your doctor");
  const when = formatReminderDate(expiresAt, lang);
  const copy = lang === "fr" ? frenchCopy({ name, doctor, when }) : englishCopy({ name, doctor, when });
  return { language: lang, sms: copy.sms, subject: copy.subject, text: copy.text };
}

/**
 * Milliseconds left on the resend cooldown for one care link (0 = may send).
 * A missing or unreadable timestamp means "never sent", so no wait.
 */
export function reminderCooldownRemaining(
  lastSentAt,
  now = Date.now(),
  cooldownMs = REMINDER_COOLDOWN_MS,
) {
  const sent = new Date(lastSentAt ?? "").getTime();
  if (!Number.isFinite(sent)) return 0;
  const remaining = sent + cooldownMs - now;
  return remaining > 0 ? remaining : 0;
}

/** Whole minutes a caller should wait, rounded up, for a "try again" hint. */
export function cooldownMinutes(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 60000);
}

/**
 * Should the unattended sweep chase this grant right now?
 *
 * Only when the patient still has a live, time-limited grant that is about to
 * run out, we have not already chased *this* expiry, and nobody sent anything
 * (manually or automatically) in the last day. That gives at most one automatic
 * reminder per expiry window and never a second text on top of the doctor's own
 * click.
 */
export function shouldAutoRemind({
  grant,
  lastAutoReminderFor = "",
  lastReminderAt = "",
  now = Date.now(),
  windowDays = AUTO_REMINDER_WINDOW_DAYS,
  gapMs = AUTO_REMINDER_GAP_MS,
} = {}) {
  if (!grantIsLive(grant, now)) return false;
  const expiresAt = String(grant?.expiresAt ?? "").trim();
  if (!expiresAt) return false;
  if (String(lastAutoReminderFor ?? "").trim() === expiresAt) return false;
  const remaining = daysLeft(grant, now);
  if (remaining == null || remaining < 0 || remaining > windowDays) return false;
  const sent = new Date(lastReminderAt ?? "").getTime();
  if (Number.isFinite(sent) && now - sent < gapMs) return false;
  return true;
}

/**
 * The delivery receipt shown to the doctor, reduced to what is safe to return:
 * no destination in clear text, no provider tokens.
 */
export function describeDelivery(results = []) {
  return results.map((item) => ({
    channel: item.channel,
    provider: item.provider || "",
    maskedDest: item.maskedDest || "",
    ok: Boolean(item.ok),
    error: item.ok ? "" : item.error || "Delivery failed.",
  }));
}
