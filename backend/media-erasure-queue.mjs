/**
 * Durable retry queue for failed media erasure (L-26).
 *
 * If an S3 delete fails while a patient deletes their account, the object key
 * is kept in `mediaErasures` and retried with exponential backoff. Rows become
 * `abandoned` after the attempt cap instead of disappearing, so an operator can
 * see that an object still exists.
 */
import { randomUUID } from "node:crypto";

export const MEDIA_ERASURE_MAX_ATTEMPTS = 6;
export const MEDIA_ERASURE_BASE_DELAY_MS = 60_000;
const MEDIA_ERASURE_MAX_DELAY_MS = 6 * 60 * 60 * 1000;

export function newMediaErasureRecord({ key, walletRef = "", error = "", now = Date.now() }) {
  return {
    id: randomUUID(),
    key: String(key || ""),
    walletRef: String(walletRef || ""),
    status: "pending",
    attempts: 0,
    maxAttempts: MEDIA_ERASURE_MAX_ATTEMPTS,
    lastError: String(error || ""),
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    nextAttemptAt: new Date(now).toISOString(),
  };
}

/** Add a record, or refresh the existing pending record for the same key. */
export function queueMediaErasure(records, { key, walletRef = "", error = "", now = Date.now() }) {
  const list = Array.isArray(records) ? records : [];
  const existing = list.find((record) => record.key === key && record.status === "pending");
  if (existing) {
    existing.lastError = String(error || existing.lastError || "");
    existing.updatedAt = new Date(now).toISOString();
    return existing;
  }
  const record = newMediaErasureRecord({ key, walletRef, error, now });
  list.push(record);
  return record;
}

export function mediaErasureBackoffMs(attempt, random = Math.random) {
  const exponent = Math.max(0, Number(attempt) - 1);
  const base = Math.min(MEDIA_ERASURE_MAX_DELAY_MS, MEDIA_ERASURE_BASE_DELAY_MS * 2 ** exponent);
  return Math.round(base * (0.8 + random() * 0.4));
}

export function mediaErasureDue(record, now = Date.now()) {
  if (!record || record.status !== "pending") return false;
  const due = Date.parse(record.nextAttemptAt || record.createdAt || "");
  return !Number.isFinite(due) || due <= now;
}

/**
 * Retry every due row. `erase(record)` must resolve to `{ ok, error }`; a
 * successful erase removes the row. `persist` runs once when anything changed.
 */
export async function retryMediaErasures({
  records,
  erase,
  now = Date.now(),
  random = Math.random,
  log = () => {},
  persist = () => {},
}) {
  const list = Array.isArray(records) ? records : [];
  const result = { attempted: 0, erased: 0, retry: 0, abandoned: 0 };
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const record = list[index];
    if (!mediaErasureDue(record, now)) continue;
    result.attempted += 1;
    let outcome;
    try {
      outcome = await erase(record);
    } catch (error) {
      outcome = { ok: false, error: error?.message || String(error) };
    }
    record.attempts = Number(record.attempts || 0) + 1;
    record.updatedAt = new Date(now).toISOString();
    if (outcome?.ok) {
      list.splice(index, 1);
      result.erased += 1;
      continue;
    }
    record.lastError = String(outcome?.error || "Erase failed.");
    if (record.attempts >= (record.maxAttempts || MEDIA_ERASURE_MAX_ATTEMPTS)) {
      record.status = "abandoned";
      result.abandoned += 1;
      log(`[media] giving up on ${record.key} after ${record.attempts} attempts`);
    } else {
      record.nextAttemptAt = new Date(
        now + mediaErasureBackoffMs(record.attempts, random),
      ).toISOString();
      result.retry += 1;
    }
  }
  if (result.attempted) persist();
  return result;
}
