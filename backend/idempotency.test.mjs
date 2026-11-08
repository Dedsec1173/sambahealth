import test from "node:test";
import assert from "node:assert/strict";

import {
  IDEMPOTENCY_TTL_MS,
  idempotencyExpiresAt,
  idempotencyId,
  idempotencyState,
  normalizeIdempotencyKey,
  requestFingerprint,
  stableStringify,
} from "./idempotency.mjs";

test("idempotency keys are bounded and URL-safe", () => {
  assert.equal(normalizeIdempotencyKey("  retry-123456  "), "retry-123456");
  assert.equal(normalizeIdempotencyKey("short"), null);
  assert.equal(normalizeIdempotencyKey("bad key with spaces"), null);
  assert.equal(normalizeIdempotencyKey("x".repeat(129)), null);
  assert.equal(normalizeIdempotencyKey(null), null);
});

test("stableStringify ignores object key order but not array order", () => {
  assert.equal(stableStringify({ b: 2, a: 1 }), stableStringify({ a: 1, b: 2 }));
  assert.notEqual(stableStringify([1, 2]), stableStringify([2, 1]));
  assert.equal(stableStringify({ a: undefined, b: 1 }), '{"b":1}');
});

test("the same request body produces the same fingerprint", () => {
  const a = requestFingerprint({
    method: "post",
    path: "/v1/messages",
    body: { body: "hello", clinicianId: "clin-nkomo" },
  });
  const b = requestFingerprint({
    method: "POST",
    path: "/v1/messages",
    body: { clinicianId: "clin-nkomo", body: "hello" },
  });
  const changed = requestFingerprint({
    method: "POST",
    path: "/v1/messages",
    body: { clinicianId: "clin-nkomo", body: "different" },
  });
  assert.equal(a, b);
  assert.notEqual(a, changed);
});

test("the same key on another token or path gets another document id", () => {
  const base = idempotencyId("token-a", "POST", "/v1/messages", "retry-key");
  assert.notEqual(base, idempotencyId("token-b", "POST", "/v1/messages", "retry-key"));
  assert.notEqual(base, idempotencyId("token-a", "POST", "/v1/consents", "retry-key"));
});

test("state distinguishes replay, conflict, pending and stale", () => {
  const now = Date.parse("2026-11-08T10:00:00.000Z");
  const completed = {
    fingerprint: "fp",
    status: 201,
    createdAt: new Date(now - 1000).toISOString(),
    expiresAt: idempotencyExpiresAt(now),
  };
  assert.equal(idempotencyState(completed, "fp", now), "replay");
  assert.equal(idempotencyState(completed, "other", now), "conflict");
  assert.equal(
    idempotencyState({ ...completed, status: 0 }, "fp", now),
    "pending",
  );
  assert.equal(
    idempotencyState({ ...completed, status: 0, createdAt: new Date(now - 31_000).toISOString() }, "fp", now),
    "stale",
  );
  assert.equal(
    idempotencyState({ ...completed, expiresAt: new Date(now - 1).toISOString() }, "fp", now),
    "missing",
  );
  assert.equal(IDEMPOTENCY_TTL_MS, 24 * 60 * 60 * 1000);
});
