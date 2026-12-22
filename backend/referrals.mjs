/**
 * Referral rules for the doctor workspace.
 *
 * Pure functions only — no store access and no HTTP. `server.mjs` owns the
 * persistence; everything that decides "is this input acceptable" or "may this
 * clinician answer this referral" lives here so it can be unit-tested directly
 * (the same split as `availability.mjs` and `otp-guards.mjs`).
 */

export const REFERRAL_URGENCIES = ["routine", "soon", "urgent"];
export const REFERRAL_STATUSES = ["pending", "accepted", "declined", "completed", "withdrawn"];

/** Length limits, exported so the API error messages stay in sync with them. */
export const REFERRAL_LIMITS = {
  reason: 400,
  reasonMin: 5,
  note: 240,
  specialty: 60,
};

function text(value, max) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
}

/**
 * Validate an outgoing referral.
 * @returns {{ok: true, value: {reason: string, urgency: string, specialty: string, note: string}}
 *   | {ok: false, status: number, error: string}}
 */
export function normalizeReferralInput(body) {
  const raw = body && typeof body === "object" ? body : {};
  const reason = text(raw.reason, REFERRAL_LIMITS.reason);
  const note = text(raw.note, REFERRAL_LIMITS.note);
  const specialty = text(raw.specialty, REFERRAL_LIMITS.specialty);
  const urgency = text(raw.urgency, 16).toLowerCase() || "routine";

  if (reason.length < REFERRAL_LIMITS.reasonMin) {
    return {
      ok: false,
      status: 400,
      error: `Describe why you are referring this patient (at least ${REFERRAL_LIMITS.reasonMin} characters).`,
    };
  }
  if (!REFERRAL_URGENCIES.includes(urgency)) {
    return { ok: false, status: 400, error: "Urgency must be routine, soon or urgent." };
  }
  if (String(raw.specialty ?? "").trim().length > REFERRAL_LIMITS.specialty) {
    return { ok: false, status: 400, error: `Specialty must be under ${REFERRAL_LIMITS.specialty} characters.` };
  }
  if (String(raw.note ?? "").trim().length > REFERRAL_LIMITS.note) {
    return { ok: false, status: 400, error: `Note must be under ${REFERRAL_LIMITS.note} characters.` };
  }
  return { ok: true, value: { reason, urgency, specialty, note } };
}

/**
 * Resolve who the patient is being referred to.
 * A clinician can be picked by id (`clin-…`) or by username.
 * @returns {{ok: true, target: object} | {ok: false, status: number, error: string}}
 */
export function resolveReferralTarget(clinicians, { toClinicianId, toUsername } = {}, requesterId = "") {
  const list = Array.isArray(clinicians) ? clinicians.filter(Boolean) : [];
  const wantedId = String(toClinicianId ?? "").trim();
  const wantedUsername = String(toUsername ?? "").trim().toLowerCase();
  if (!wantedId && !wantedUsername) {
    return { ok: false, status: 400, error: "Choose the clinician to refer this patient to." };
  }
  const target = list.find(
    (item) =>
      (wantedId && item.id === wantedId) ||
      (wantedUsername && String(item.username || "").toLowerCase() === wantedUsername),
  );
  if (!target) {
    return { ok: false, status: 404, error: "No clinician matches that id or username." };
  }
  if (requesterId && target.id === requesterId) {
    return { ok: false, status: 400, error: "You cannot refer a patient to yourself." };
  }
  // Only clinicians who can hold a care relationship may receive a referral.
  if (!["doctor", "admin"].includes(String(target.role || "").toLowerCase())) {
    return { ok: false, status: 400, error: "Referrals can only be sent to a doctor." };
  }
  return { ok: true, target };
}

/** Only the addressee answers, and only while the referral is still open. */
export function canRespond(referral, clinicianId) {
  if (!referral || !clinicianId) return { ok: false, status: 404, error: "Referral not found." };
  if (referral.toClinicianId !== clinicianId) {
    return { ok: false, status: 403, error: "This referral was sent to another clinician." };
  }
  if (referral.status !== "pending") {
    return { ok: false, status: 409, error: "This referral has already been answered." };
  }
  return { ok: true };
}

/** Only the sender withdraws an unanswered referral, and only while it is pending. */
export function canWithdraw(referral, clinicianId) {
  if (!referral || !clinicianId) return { ok: false, status: 404, error: "Referral not found." };
  if (referral.fromClinicianId !== clinicianId) {
    return { ok: false, status: 403, error: "Only the sender can withdraw this referral." };
  }
  if (referral.status !== "pending") {
    return { ok: false, status: 409, error: "Only a pending referral can be withdrawn." };
  }
  return { ok: true };
}

/** Only the sender closes an accepted referral, and only while it is accepted. */
export function canClose(referral, clinicianId) {
  if (!referral || !clinicianId) return { ok: false, status: 404, error: "Referral not found." };
  if (referral.fromClinicianId !== clinicianId) {
    return { ok: false, status: 403, error: "Only the sender can close this referral." };
  }
  if (referral.status !== "accepted") {
    return { ok: false, status: 409, error: "Only an accepted referral can be closed." };
  }
  return { ok: true };
}

/** Normalise a respond action to the stored status, or null when invalid. */
export function responseStatus(action) {
  const value = String(action ?? "").trim().toLowerCase();
  if (value === "accept") return "accepted";
  if (value === "decline") return "declined";
  return null;
}

/**
 * Split a flat referral list into the two inboxes the UI renders.
 * Incoming = addressed to me, outgoing = sent by me; each newest first.
 */
export function splitReferrals(list, clinicianId) {
  const items = Array.isArray(list) ? list.filter(Boolean) : [];
  const byNewest = (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  return {
    incoming: items.filter((item) => item.toClinicianId === clinicianId).sort(byNewest),
    outgoing: items.filter((item) => item.fromClinicianId === clinicianId).sort(byNewest),
  };
}

/** One open referral per patient + target is enough; a second is a duplicate. */
export function isDuplicateReferral(list, { fromClinicianId, toClinicianId, patientPhone }) {
  return (Array.isArray(list) ? list : []).some(
    (item) =>
      item &&
      item.status === "pending" &&
      item.fromClinicianId === fromClinicianId &&
      item.toClinicianId === toClinicianId &&
      item.patientPhone === patientPhone,
  );
}
