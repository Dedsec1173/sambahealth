import test from "node:test";
import assert from "node:assert/strict";
import {
  MEDIA_ERASURE_MAX_ATTEMPTS,
  mediaErasureBackoffMs,
  mediaErasureDue,
  queueMediaErasure,
  retryMediaErasures,
} from "./media-erasure-queue.mjs";

const NOW = Date.parse("2026-11-08T10:00:00Z");

test("a failed erase is queued once per key and retried with backoff", async () => {
  const records = [];
  const first = queueMediaErasure(records, {
    key: "avatars/patient/677000999.png",
    walletRef: "pr_123",
    error: "S3 delete failed (500).",
    now: NOW,
  });
  const duplicate = queueMediaErasure(records, {
    key: "avatars/patient/677000999.png",
    walletRef: "pr_123",
    error: "S3 delete failed (503).",
    now: NOW,
  });
  assert.equal(records.length, 1);
  assert.equal(first.id, duplicate.id);
  assert.match(duplicate.lastError, /503/);
  assert.equal(mediaErasureDue(first, NOW), true);

  const result = await retryMediaErasures({
    records,
    now: NOW,
    random: () => 0.5,
    erase: async () => ({ ok: false, error: "still failing" }),
  });
  assert.deepEqual(result, { attempted: 1, erased: 0, retry: 1, abandoned: 0 });
  assert.equal(records[0].attempts, 1);
  assert.ok(Date.parse(records[0].nextAttemptAt) > NOW);
  assert.equal(mediaErasureDue(records[0], NOW), false);

  // Due later, and a successful retry removes the row.
  const later = Date.parse(records[0].nextAttemptAt);
  const second = await retryMediaErasures({
    records,
    now: later,
    erase: async () => ({ ok: true }),
  });
  assert.deepEqual(second, { attempted: 1, erased: 1, retry: 0, abandoned: 0 });
  assert.equal(records.length, 0);
});

test("backoff grows, stays jittered and is capped", () => {
  assert.equal(mediaErasureBackoffMs(1, () => 0.5), 60_000);
  assert.equal(mediaErasureBackoffMs(2, () => 0.5), 120_000);
  assert.ok(mediaErasureBackoffMs(20, () => 0.5) <= 6 * 60 * 60 * 1000);
  assert.ok(mediaErasureBackoffMs(1, () => 0) < mediaErasureBackoffMs(1, () => 1));
});

test("the attempt cap marks a row abandoned instead of dropping it", async () => {
  const records = [];
  const record = queueMediaErasure(records, {
    key: "avatars/patient/677000999.png",
    error: "S3 down",
    now: NOW,
  });
  let clock = NOW;
  for (let attempt = 0; attempt < MEDIA_ERASURE_MAX_ATTEMPTS; attempt += 1) {
    await retryMediaErasures({
      records,
      now: clock,
      random: () => 0.5,
      erase: async () => ({ ok: false, error: "S3 down" }),
    });
    clock += 7 * 60 * 60 * 1000;
  }
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "abandoned");
  assert.equal(records[0].attempts, MEDIA_ERASURE_MAX_ATTEMPTS);
  assert.equal(records[0].id, record.id);
  assert.equal(mediaErasureDue(records[0], clock), false);
});

test("a thrown erase error is retried, not lost", async () => {
  const records = [];
  queueMediaErasure(records, { key: "avatars/patient/1.png", now: NOW });
  const result = await retryMediaErasures({
    records,
    now: NOW,
    erase: async () => {
      throw new Error("socket hang up");
    },
  });
  assert.equal(result.retry, 1);
  assert.match(records[0].lastError, /socket hang up/);
});
