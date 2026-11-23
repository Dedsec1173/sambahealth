/**
 * Per-IP throttle for account creation.
 *
 * Sign-in is already locked after a handful of wrong PINs, but registration had
 * no limit at all: one client could create accounts in bulk. The limits are
 * deliberately generous because Cameroonian mobile networks put many people
 * behind one address — a clinic onboarding patients on shared wifi must not be
 * locked out after a few sign-ups.
 *
 * Pure and clock-injectable so the behaviour can be tested without waiting.
 */

export const SIGNUP_LIMITS = Object.freeze({
  /** Rolling window the hourly allowance is measured over. */
  windowMs: 60 * 60 * 1000,
  /** Sign-ups allowed per address in that window. */
  max: 20,
  /** Short burst window: typing a few sign-ups quickly is normal, scripts are not. */
  burstMs: 60 * 1000,
  burstMax: 5,
});

function normalizeIp(ip) {
  const value = String(ip || "").trim();
  return value || "unknown";
}

function secondsUntil(timestamp, now, windowMs) {
  const remaining = timestamp + windowMs - now;
  return Math.max(1, Math.ceil(remaining / 1000));
}

/**
 * The window arithmetic, separated from storage so the in-process throttle and
 * the Redis-backed one behind several instances cannot drift apart.
 * `times` are the recorded sign-up timestamps for one address, ascending.
 */
export function evaluateSignupTimes(times, now, limits) {
  const inWindow = times.filter((at) => now - at < limits.windowMs);
  if (inWindow.length >= limits.max) {
    return { ok: false, retryAfterSec: secondsUntil(inWindow[0], now, limits.windowMs) };
  }
  const recent = times.filter((at) => now - at < limits.burstMs);
  if (recent.length >= limits.burstMax) {
    return { ok: false, retryAfterSec: secondsUntil(recent[0], now, limits.burstMs) };
  }
  return { ok: true, retryAfterSec: 0 };
}

export function createSignupThrottle({ limits = SIGNUP_LIMITS, maxKeys = 5000 } = {}) {
  const hits = new Map();

  function live(key, now) {
    const list = hits.get(key) || [];
    const kept = list.filter((at) => now - at < limits.windowMs);
    if (kept.length) hits.set(key, kept);
    else hits.delete(key);
    return kept;
  }

  return {
    /** May this address create an account now? */
    check(ip, now = Date.now()) {
      return evaluateSignupTimes(live(normalizeIp(ip), now), now, limits);
    },

    /** Record one successful account creation for this address. */
    record(ip, now = Date.now()) {
      const key = normalizeIp(ip);
      const list = live(key, now);
      list.push(now);
      hits.set(key, list);
      // Keep the map bounded if a lot of distinct addresses arrive: the oldest
      // key is the one least likely to be checked again soon.
      if (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      return list.length;
    },

    size() {
      return hits.size;
    },

    reset() {
      hits.clear();
    },
  };
}
