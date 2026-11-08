/**
 * In-memory login throttling (Phase 1 / P0-02).
 *
 * Two independent keys are checked on every PIN sign-in:
 *   - the account (audience + normalized identifier)
 *   - the client IP
 *
 * After `max` failures a key is locked for an exponentially increasing window
 * (30 s, 60 s, 2 min … capped at 15 min). A success clears both keys. Expired
 * locks keep the failure count, which is what makes the backoff exponential
 * instead of resetting every 30 seconds.
 *
 * This is deliberately dependency-free and single-process. A restart clears
 * the counters; distributed limiting belongs to the Phase 2 storage work.
 */

export const ACCOUNT_MAX_FAILURES = 5;
export const IP_MAX_FAILURES = 30;
export const BASE_LOCK_MS = 30_000;
export const MAX_LOCK_MS = 15 * 60_000;
export const ATTEMPT_WINDOW_MS = 15 * 60_000;

/**
 * Pure entry arithmetic, shared with the persistent guard (`login-guard-store`)
 * so both implementations agree on staleness, backoff and lock windows.
 */
export function loginEntryStale(entry, at, windowMs = ATTEMPT_WINDOW_MS) {
  return !entry || at - Number(entry.lastFailureAt || 0) > windowMs;
}

export function nextLoginEntry(
  entry,
  at,
  { maxFailures, baseLockMs = BASE_LOCK_MS, maxLockMs = MAX_LOCK_MS },
) {
  const next = entry
    ? { ...entry }
    : { failures: 0, locks: 0, lockedUntil: 0, firstFailureAt: at, lastFailureAt: at };
  next.failures += 1;
  next.lastFailureAt = at;
  let locked = false;
  if (next.failures >= maxFailures) {
    next.locks += 1;
    const duration = Math.min(maxLockMs, baseLockMs * 2 ** Math.min(next.locks - 1, 10));
    next.lockedUntil = at + duration;
    locked = true;
  }
  return { entry: next, locked, duration: locked ? next.lockedUntil - at : 0 };
}

export function loginLockRemaining(entry, at, maxFailures) {
  if (!entry) return 0;
  const lockedFor = Number(entry.lockedUntil || 0) - at;
  return Number(entry.failures || 0) >= maxFailures && lockedFor > 0 ? lockedFor : 0;
}

export function normalizeLoginIdentifier(value) {
  return String(value ?? "").trim().toLowerCase().slice(0, 160);
}

export function normalizeLoginIp(value) {
  return String(value ?? "").trim().slice(0, 80);
}

export function loginKeys(audience, identifier, ip) {
  return {
    account: `acct:${String(audience)}:${normalizeLoginIdentifier(identifier)}`,
    ip: `ip:${normalizeLoginIp(ip) || "unknown"}`,
  };
}

export function createLoginGuard({
  now = Date.now,
  accountMaxFailures = ACCOUNT_MAX_FAILURES,
  ipMaxFailures = IP_MAX_FAILURES,
  baseLockMs = BASE_LOCK_MS,
  maxLockMs = MAX_LOCK_MS,
  windowMs = ATTEMPT_WINDOW_MS,
} = {}) {
  const entries = new Map();

  function current(key, at) {
    const entry = entries.get(key);
    // A quiet window starts a fresh failure count, even for a locked entry.
    if (loginEntryStale(entry, at, windowMs)) {
      if (entry) entries.delete(key);
      return null;
    }
    return entry;
  }

  function check(keys) {
    const at = now();
    let retryAfterMs = 0;
    for (const [key, max] of [
      [keys.account, accountMaxFailures],
      [keys.ip, ipMaxFailures],
    ]) {
      if (!key) continue;
      const entry = current(key, at);
      if (!entry) continue;
      const lockedFor = Number(entry.lockedUntil || 0) - at;
      if (entry.failures >= max && lockedFor > 0) {
        retryAfterMs = Math.max(retryAfterMs, lockedFor);
      }
    }
    if (retryAfterMs > 0) {
      return {
        ok: false,
        retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }
    return { ok: true, retryAfterSec: 0 };
  }

  function recordFailure(keys) {
    const at = now();
    let locked = false;
    let retryAfterSec = 0;
    let scope = "";

    for (const [key, max] of [
      [keys.account, accountMaxFailures],
      [keys.ip, ipMaxFailures],
    ]) {
      if (!key) continue;
      const result = nextLoginEntry(current(key, at), at, {
        maxFailures: max,
        baseLockMs,
        maxLockMs,
      });
      entries.set(key, result.entry);
      if (result.locked) {
        const seconds = Math.ceil(result.duration / 1000);
        if (!locked || seconds > retryAfterSec) {
          locked = true;
          retryAfterSec = seconds;
          scope = key.startsWith("acct:") ? "account" : "ip";
        }
      }
    }

    return { locked, retryAfterSec, scope };
  }

  function recordSuccess(keys) {
    if (keys.account) entries.delete(keys.account);
    if (keys.ip) entries.delete(keys.ip);
  }

  function prune() {
    const at = now();
    for (const [key, entry] of entries) {
      const expiredLock = Number(entry.lockedUntil || 0) <= at;
      if (expiredLock && at - entry.lastFailureAt > windowMs) entries.delete(key);
    }
  }

  return {
    check,
    recordFailure,
    recordSuccess,
    prune,
    size: () => entries.size,
  };
}
