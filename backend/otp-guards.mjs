// Pure OTP send-rate guard logic, extracted so it can be unit-tested without
// booting the HTTP server. State is an object the caller owns (persisted as
// part of the Samba store under the key "otp-sends").
//
// State shape per destination key:
//   { count, lastSentAt, dayStartAt }   (all times in epoch milliseconds)

const DAY_MS = 24 * 60 * 60 * 1000;

function stateEntry(state, dest) {
  const entry = state[String(dest)] || { count: 0, lastSentAt: 0, dayStartAt: 0 };
  return {
    count: Number(entry.count) || 0,
    lastSentAt: Number(entry.lastSentAt) || 0,
    dayStartAt: Number(entry.dayStartAt) || 0,
  };
}

/**
 * Drop entries older than one rolling day.
 * O(n) over stored destinations; called before each rate check.
 */
export function pruneOtpSendState(state, now) {
  for (const destKey of Object.keys(state)) {
    const entry = stateEntry(state, destKey);
    if (entry.dayStartAt && entry.dayStartAt + DAY_MS < now) {
      delete state[destKey];
    }
  }
}

/**
 * Enforce the per-destination resend cooldown and daily send cap.
 * Returns { ok: true } or { ok: false, retryAfterSec, error }.
 */
export function checkOtpSendRate(state, dest, { cooldownMs, dailyLimit }) {
  const now = Date.now();
  const entry = stateEntry(state, dest);
  if (entry.lastSentAt && now - entry.lastSentAt < cooldownMs) {
    const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - (now - entry.lastSentAt)) / 1000));
    return {
      ok: false,
      retryAfterSec,
      error: `Please wait ${retryAfterSec}s before requesting another code.`,
    };
  }
  const withinDay = entry.dayStartAt && now - entry.dayStartAt < DAY_MS;
  const count = withinDay ? entry.count : 0;
  if (Number(dailyLimit) > 0 && count >= dailyLimit) {
    return {
      ok: false,
      retryAfterSec: Math.max(60, Math.ceil((entry.dayStartAt + DAY_MS - now) / 1000)),
      error: "Too many codes requested today. Try again later.",
    };
  }
  return { ok: true };
}

/** Record a successful send (mutates state; caller persists). */
export function recordOtpSend(state, dest) {
  const now = Date.now();
  const entry = stateEntry(state, dest);
  if (!entry.dayStartAt || now - entry.dayStartAt >= DAY_MS) {
    entry.count = 0;
    entry.dayStartAt = now;
  }
  entry.count += 1;
  entry.lastSentAt = now;
  state[String(dest)] = entry;
  return entry;
}

/** Is an OTP entry currently locked out (after too many failed attempts)? */
export function isOtpSendLocked(entry, now) {
  if (!entry?.lockUntil) return false;
  return new Date(entry.lockUntil).getTime() > Number(now || Date.now());
}
