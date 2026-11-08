import test from "node:test";
import assert from "node:assert/strict";

import { buildLegacySession, legacySessionId } from "./legacy-session.mjs";

const HOUR = 60 * 60 * 1000;

test("the legacy session id is derived from the token hash", () => {
  const hash = "a".repeat(64);
  assert.equal(legacySessionId(hash), `legacy_${"a".repeat(32)}`);
  assert.equal(legacySessionId(hash), legacySessionId(hash));
  assert.notEqual(legacySessionId(hash), legacySessionId("b".repeat(64)));
});

test("a legacy session id needs a token hash", () => {
  assert.throws(() => legacySessionId(""), /token hash/);
  assert.throws(() => legacySessionId(undefined), /token hash/);
});

test("the adopted record carries the session lifetime and audit timestamps", () => {
  const now = Date.UTC(2026, 10, 8, 12, 0, 0);
  const session = buildLegacySession({
    tokenHash: "c".repeat(64),
    audience: "patient",
    accountId: "+237600000000",
    now,
    ttlMs: 90 * 24 * HOUR,
  });

  assert.equal(session.id, legacySessionId("c".repeat(64)));
  assert.equal(session.audience, "patient");
  assert.equal(session.accountId, "+237600000000");
  assert.equal(session.createdAt, new Date(now).toISOString());
  assert.equal(session.lastUsedAt, session.createdAt);
  assert.equal(session.expiresAt, new Date(now + 90 * 24 * HOUR).toISOString());
  assert.equal(session.revokedAt, null);
});

test("two concurrent boots build the same document to upsert", () => {
  const input = {
    tokenHash: "d".repeat(64),
    audience: "provider",
    accountId: "nkomo",
    ttlMs: 12 * HOUR,
  };
  const first = buildLegacySession({ ...input, now: 1_000 });
  const second = buildLegacySession({ ...input, now: 5_000 });

  assert.equal(first.id, second.id);
  assert.equal(first.tokenHash, second.tokenHash);
  // The second boot overwrites instead of inserting a duplicate token hash.
  assert.notEqual(first.expiresAt, second.expiresAt);
});
