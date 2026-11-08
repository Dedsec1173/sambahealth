/**
 * Idempotency primitives (Phase 2 / P1-04).
 *
 * A mobile client may retry a request after a timeout even though the server
 * already committed it. Clients that opt in send an `Idempotency-Key`; the
 * server stores a fingerprint of the request and the successful response for
 * 24 hours. A matching retry gets the original result instead of creating a
 * second consent, message or appointment.
 *
 * These helpers are pure so the replay rules can be tested without HTTP or a
 * database.
 */
import { createHash } from "node:crypto";

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_PENDING_GRACE_MS = 30 * 1000;
export const IDEMPOTENCY_MAX_RESPONSE_BYTES = 256 * 1024;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/** Return the canonical key, or null when it is missing or invalid. */
export function normalizeIdempotencyKey(value) {
  const key = String(value ?? "").trim();
  return KEY_RE.test(key) ? key : null;
}

/**
 * JSON.stringify with sorted object keys, so `{a:1,b:2}` and `{b:2,a:1}`
 * produce the same fingerprint.
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const entries = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
  return `{${entries.join(",")}}`;
}

/** Hash of the method, path and body a key is allowed to replay. */
export function requestFingerprint({ method, path, body }) {
  return createHash("sha256")
    .update(`${String(method || "").toUpperCase()}\n${String(path || "")}\n${stableStringify(body)}`)
    .digest("hex");
}

/** Stable document id: the same key cannot replay across a different token. */
export function idempotencyId(tokenHash, method, path, key) {
  return createHash("sha256")
    .update(`${tokenHash}\n${String(method || "").toUpperCase()}\n${String(path || "")}\n${key}`)
    .digest("hex");
}

export function idempotencyExpiresAt(now = Date.now()) {
  return new Date(now + IDEMPOTENCY_TTL_MS).toISOString();
}

export function idempotencyIsExpired(record, now = Date.now()) {
  const expiresAt = Date.parse(record?.expiresAt || "");
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

/**
 * Decide what an existing record means for this request.
 *
 * - `replay`: same key + same request + a completed 2xx response
 * - `conflict`: same key with a different request body/method
 * - `pending`: the first request is still running
 * - `stale`: a pending record is old enough to retry
 */
export function idempotencyState(record, fingerprint, now = Date.now()) {
  if (!record || idempotencyIsExpired(record, now)) return "missing";
  if (record.fingerprint !== fingerprint) return "conflict";
  if (record.status >= 200 && record.status < 300) return "replay";
  const createdAt = Date.parse(record.createdAt || "");
  if (!Number.isFinite(createdAt) || now - createdAt > IDEMPOTENCY_PENDING_GRACE_MS) {
    return "stale";
  }
  return "pending";
}
