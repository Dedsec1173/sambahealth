/**
 * L-10: force a PIN reset for dormant accounts that still carry an unsalted
 * SHA-256 hash.
 *
 * The lazy rehash only protects accounts that sign in again. A dormant account
 * keeps the weak hash forever, so a stolen database can brute-force it. These
 * helpers identify those accounts from activity already in the wallet and set a
 * flag the sign-in path enforces.
 */

import { isLegacyPinHash } from "./auth.mjs";

export const DEFAULT_INACTIVE_DAYS = 180;
const DAY_MS = 86_400_000;

function parseTime(value) {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Most recent evidence that the account was used.
 * Clinical record dates are deliberately excluded: a visit date is not login
 * activity and must not keep a weak PIN alive.
 */
export function lastActivityAt(wallet, sessionLastUsedAt = "") {
  const times = [];
  for (const value of [wallet?.patient?.createdAt, sessionLastUsedAt]) {
    const parsed = parseTime(value);
    if (parsed != null) times.push(parsed);
  }
  for (const log of Array.isArray(wallet?.logs) ? wallet.logs : []) {
    const parsed = parseTime(log?.at);
    if (parsed != null) times.push(parsed);
  }
  if (!times.length) return null;
  return new Date(Math.max(...times)).toISOString();
}

/**
 * True when the wallet still has a legacy hash and has shown no activity within
 * `inactiveDays`. An account with no activity evidence is treated as dormant.
 */
export function isDormantLegacy(wallet, options = {}) {
  if (!wallet?.auth || !isLegacyPinHash(wallet.auth.pinHash)) return false;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const inactiveDays = Number.isFinite(Number(options.inactiveDays))
    ? Math.max(0, Number(options.inactiveDays))
    : DEFAULT_INACTIVE_DAYS;
  const last = lastActivityAt(wallet, options.sessionLastUsedAt);
  if (!last) return true;
  return Date.parse(last) <= now - inactiveDays * DAY_MS;
}

/** Mark the account so the next sign-in must go through the reset flow. */
export function flagPinReset(wallet, now = Date.now()) {
  if (!wallet?.auth) return false;
  wallet.auth.pinResetRequired = true;
  wallet.auth.pinResetRequiredAt = new Date(now).toISOString();
  return true;
}

/** The reset flow calls this after it stores the new scrypt hash. */
export function clearPinReset(wallet) {
  if (!wallet?.auth) return false;
  delete wallet.auth.pinResetRequired;
  delete wallet.auth.pinResetRequiredAt;
  return true;
}
