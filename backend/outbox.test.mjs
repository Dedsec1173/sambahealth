import test from "node:test";
import assert from "node:assert/strict";

import {
  dueOutboxRecords,
  newOutboxRecord,
  outboxBackoffMs,
  outboxIsDue,
  processOutbox,
} from "./outbox.mjs";

test("a new outbox row is due immediately and carries no secret", () => {
  const row = newOutboxRecord({
    channel: "sms",
    to: "677124408",
    text: "Renew",
    walletPhone: "677124408",
    now: Date.parse("2026-11-08T10:00:00Z"),
  });
  assert.equal(row.status, "pending");
  assert.equal(row.attempts, 0);
  assert.equal(outboxIsDue(row, Date.parse("2026-11-08T10:00:01Z")), true);
  assert.equal(JSON.stringify(row).includes("codeHash"), false);
});

test("backoff grows exponentially and is capped", () => {
  assert.equal(outboxBackoffMs(1, () => 0.5), 30_000);
  assert.equal(outboxBackoffMs(2, () => 0.5), 60_000);
  assert.ok(outboxBackoffMs(20, () => 0.5) <= 60 * 60 * 1000);
  assert.notEqual(outboxBackoffMs(3, () => 0), outboxBackoffMs(3, () => 1));
});

test("only due pending rows are selected, oldest first", () => {
  const now = Date.parse("2026-11-08T10:00:00Z");
  const rows = [
    { ...newOutboxRecord({ channel: "sms", to: "1", text: "a", now: now - 1000 }), id: "a" },
    { ...newOutboxRecord({ channel: "sms", to: "2", text: "b", now: now + 60_000 }), id: "b" },
    { ...newOutboxRecord({ channel: "sms", to: "3", text: "c", now: now - 500 }), status: "sent", id: "c" },
  ];
  assert.deepEqual(dueOutboxRecords(rows, now).map((row) => row.id), ["a"]);
});

test("a failed send retries and a fifth failure dead-letters", async () => {
  const now = Date.parse("2026-11-08T10:00:00Z");
  const row = newOutboxRecord({ channel: "email", to: "a@b.co", subject: "s", text: "t", now });
  const first = await processOutbox({
    records: [row],
    now,
    send: async () => ({ ok: false, error: "provider down" }),
    random: () => 0.5,
    log: () => {},
  });
  assert.equal(first.retry, 1);
  assert.equal(row.status, "pending");
  assert.ok(Date.parse(row.nextAttemptAt) > now);

  row.attempts = 4;
  row.nextAttemptAt = new Date(now).toISOString();
  const last = await processOutbox({
    records: [row],
    now,
    send: async () => ({ ok: false, error: "still down" }),
    random: () => 0.5,
    log: () => {},
  });
  assert.equal(last.dead, 1);
  assert.equal(row.status, "dead");
});

test("a successful send is marked sent with the provider", async () => {
  const row = newOutboxRecord({ channel: "sms", to: "677", text: "t" });
  const result = await processOutbox({
    records: [row],
    send: async () => ({ ok: true, provider: "twilio" }),
  });
  assert.deepEqual(result, { attempted: 1, sent: 1, retry: 0, dead: 0 });
  assert.equal(row.status, "sent");
  assert.equal(row.provider, "twilio");
  assert.ok(row.sentAt);
});

test("a claim is persisted before the provider call", async () => {
  const row = newOutboxRecord({ channel: "sms", to: "677", text: "t" });
  let statusDuringFlush = "";
  await processOutbox({
    records: [row],
    beforeBatch: async (batch) => {
      statusDuringFlush = batch[0].status;
    },
    send: async () => {
      assert.equal(row.status, "sending");
      return { ok: true, provider: "test" };
    },
  });
  assert.equal(statusDuringFlush, "sending");
  assert.equal(row.status, "sent");
  assert.equal(row.leaseUntil, null);
});

test("a stale claim is retried, but a live lease is not", async () => {
  const now = Date.parse("2026-11-08T10:00:00Z");
  const row = newOutboxRecord({ channel: "sms", to: "677", text: "t", now });
  row.status = "sending";
  row.leaseUntil = new Date(now + 60_000).toISOString();
  assert.equal(outboxIsDue(row, now), false);
  row.leaseUntil = new Date(now - 1).toISOString();
  assert.equal(outboxIsDue(row, now), true);
  const result = await processOutbox({
    records: [row],
    now,
    send: async () => ({ ok: true, provider: "test" }),
  });
  assert.equal(result.sent, 1);
});

test("a failed claim flush does not call the provider", async () => {
  const row = newOutboxRecord({ channel: "sms", to: "677", text: "t" });
  let sent = false;
  const result = await processOutbox({
    records: [row],
    beforeBatch: async () => {
      throw new Error("mongo down");
    },
    send: async () => {
      sent = true;
      return { ok: true };
    },
  });
  assert.equal(sent, false);
  assert.equal(result.retry, 1);
  assert.equal(row.status, "pending");
  assert.match(row.lastError, /mongo down/);
});

test("a throwing sender is treated as a failed attempt, not a crash", async () => {
  const row = newOutboxRecord({ channel: "sms", to: "677", text: "t" });
  const result = await processOutbox({
    records: [row],
    send: async () => {
      throw new Error("boom");
    },
    log: () => {},
  });
  assert.equal(result.retry, 1);
  assert.match(row.lastError, /boom/);
});
