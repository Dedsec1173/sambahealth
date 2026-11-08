/**
 * Shared login throttling (L-08).
 *
 * The lockout arithmetic is identical to `login-guard.mjs`, but every entry is
 * read from and written to a backing store, so a restart no longer clears a
 * lockout and two API instances enforce the same counters. Callers must await
 * `check`/`recordFailure`/`recordSuccess`; the login routes already run async.
 */

import {
  ACCOUNT_MAX_FAILURES,
  ATTEMPT_WINDOW_MS,
  BASE_LOCK_MS,
  IP_MAX_FAILURES,
  MAX_LOCK_MS,
  loginEntryStale,
  loginLockRemaining,
  nextLoginEntry,
} from "./login-guard.mjs";

export function createSharedLoginGuard({
  load = async () => null,
  save = async () => {},
  remove = async () => {},
  list = async () => [],
  now = Date.now,
  accountMaxFailures = ACCOUNT_MAX_FAILURES,
  ipMaxFailures = IP_MAX_FAILURES,
  baseLockMs = BASE_LOCK_MS,
  maxLockMs = MAX_LOCK_MS,
  windowMs = ATTEMPT_WINDOW_MS,
} = {}) {
  async function entryFor(key, at) {
    const entry = await load(key);
    return loginEntryStale(entry, at, windowMs) ? null : entry;
  }

  async function check(keys) {
    const at = now();
    let retryAfterMs = 0;
    for (const [key, max] of [
      [keys.account, accountMaxFailures],
      [keys.ip, ipMaxFailures],
    ]) {
      if (!key) continue;
      retryAfterMs = Math.max(retryAfterMs, loginLockRemaining(await entryFor(key, at), at, max));
    }
    if (retryAfterMs > 0) {
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    return { ok: true, retryAfterSec: 0 };
  }

  async function recordFailure(keys) {
    const at = now();
    let locked = false;
    let retryAfterSec = 0;
    let scope = "";

    for (const [key, max] of [
      [keys.account, accountMaxFailures],
      [keys.ip, ipMaxFailures],
    ]) {
      if (!key) continue;
      const result = nextLoginEntry(await entryFor(key, at), at, {
        maxFailures: max,
        baseLockMs,
        maxLockMs,
      });
      await save(key, result.entry);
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

  async function recordSuccess(keys) {
    if (keys.account) await remove(keys.account);
    if (keys.ip) await remove(keys.ip);
  }

  async function prune() {
    const at = now();
    let removed = 0;
    for (const item of await list()) {
      if (!item?.key) continue;
      const entry = item.entry;
      const expiredLock = Number(entry?.lockedUntil || 0) <= at;
      if (expiredLock && loginEntryStale(entry, at, windowMs)) {
        await remove(item.key);
        removed += 1;
      }
    }
    return removed;
  }

  async function size() {
    return (await list()).length;
  }

  return { check, recordFailure, recordSuccess, prune, size, shared: true };
}
