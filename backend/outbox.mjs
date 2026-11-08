/**
 * Durable notification outbox (Phase 2 / P1-05, P1-06).
 *
 * A reminder is written to the outbox before any network call. The worker sends
 * due rows, backs off exponentially, and marks permanent failures `dead`
 * instead of losing them. OTP delivery stays synchronous by design: the user
 * cannot complete sign-in until the code reaches them.
 */
import { randomUUID } from "node:crypto";

export const OUTBOX_MAX_ATTEMPTS = 5;
export const OUTBOX_BATCH_SIZE = 10;
// A claim must be flushed before the provider call. If the process dies after
// claiming, another worker retries only once this lease expires.
export const OUTBOX_LEASE_MS = 2 * 60 * 1000;
const BASE_DELAY_MS = 30 * 1000;
const MAX_DELAY_MS = 60 * 60 * 1000;

export function outboxBackoffMs(attempt, random = Math.random) {
  const exponent = Math.max(0, Number(attempt) - 1);
  const base = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** exponent);
  // ±20% jitter prevents every failed row retrying at the same instant.
  const jitter = 0.8 + random() * 0.4;
  return Math.round(base * jitter);
}

export function newOutboxRecord({
  channel,
  to,
  subject = "",
  text,
  kind = "renewal",
  walletPhone = "",
  actor = "Samba Health",
  now = Date.now(),
  notBefore = null,
}) {
  return {
    id: randomUUID(),
    channel,
    to: String(to || ""),
    subject: String(subject || ""),
    text: String(text || ""),
    kind,
    walletPhone: String(walletPhone || ""),
    actor: String(actor || "Samba Health"),
    status: "pending",
    attempts: 0,
    maxAttempts: OUTBOX_MAX_ATTEMPTS,
    lastError: "",
    provider: "",
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    nextAttemptAt: new Date(notBefore ?? now).toISOString(),
    leaseUntil: null,
    sentAt: null,
  };
}

export function outboxIsDue(record, now = Date.now()) {
  if (!record) return false;
  if (record.status === "sending") {
    const lease = Date.parse(record.leaseUntil || "");
    return Number.isFinite(lease) && lease <= now;
  }
  if (record.status !== "pending") return false;
  const due = Date.parse(record.nextAttemptAt || record.createdAt || "");
  return !Number.isFinite(due) || due <= now;
}

export function dueOutboxRecords(records, now = Date.now(), limit = OUTBOX_BATCH_SIZE) {
  return (Array.isArray(records) ? records : [])
    .filter((record) => outboxIsDue(record, now))
    .sort((a, b) => String(a.nextAttemptAt).localeCompare(String(b.nextAttemptAt)))
    .slice(0, limit);
}

/**
 * Claim and send one batch. `beforeBatch` must durably persist the claim before
 * any provider call; `send` receives the record and must resolve to
 * `{ ok, provider, error }` and not throw.
 */
export async function processOutbox({
  records,
  send,
  now = Date.now(),
  limit = OUTBOX_BATCH_SIZE,
  random = Math.random,
  log = () => {},
  beforeBatch = null,
}) {
  const batch = dueOutboxRecords(records, now, limit);
  const result = { attempted: batch.length, sent: 0, retry: 0, dead: 0 };
  for (const record of batch) {
    record.status = "sending";
    record.attempts = Number(record.attempts || 0) + 1;
    record.updatedAt = new Date(now).toISOString();
    record.leaseUntil = new Date(now + OUTBOX_LEASE_MS).toISOString();
  }
  if (batch.length && beforeBatch) {
    try {
      await beforeBatch(batch);
    } catch (error) {
      for (const record of batch) {
        record.status = "pending";
        record.lastError = `Claim flush failed: ${error?.message || error}`;
        record.leaseUntil = null;
        record.nextAttemptAt = new Date(now + outboxBackoffMs(record.attempts, random)).toISOString();
      }
      result.retry = batch.length;
      return result;
    }
  }
  for (const record of batch) {
    let delivered;
    try {
      delivered = await send(record);
    } catch (error) {
      delivered = { ok: false, error: error?.message || String(error) };
    }
    if (delivered?.ok) {
      record.status = "sent";
      record.provider = String(delivered.provider || "");
      record.sentAt = new Date(now).toISOString();
      record.lastError = "";
      record.leaseUntil = null;
      result.sent += 1;
    } else {
      record.lastError = String(delivered?.error || "Delivery failed.");
      if (record.attempts >= (record.maxAttempts || OUTBOX_MAX_ATTEMPTS)) {
        record.status = "dead";
        record.leaseUntil = null;
        result.dead += 1;
        log(`[outbox] ${record.channel} ${record.id} exhausted after ${record.attempts} attempts`);
      } else {
        record.status = "pending";
        record.leaseUntil = null;
        record.nextAttemptAt = new Date(now + outboxBackoffMs(record.attempts, random)).toISOString();
        result.retry += 1;
      }
    }
  }
  return result;
}
