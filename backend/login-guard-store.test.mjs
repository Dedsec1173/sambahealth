import test from "node:test";
import assert from "node:assert/strict";
import { createSharedLoginGuard } from "./login-guard-store.mjs";

function memoryBackend() {
  const entries = new Map();
  return {
    entries,
    load: async (key) => entries.get(key) || null,
    save: async (key, entry) => entries.set(key, structuredClone(entry)),
    remove: async (key) => entries.delete(key),
    list: async () => [...entries].map(([key, entry]) => ({ key, entry })),
  };
}

const ACCOUNT = "acct:patient:677000999";

test("two instances share a lockout recorded by one of them", async () => {
  const backend = memoryBackend();
  const first = createSharedLoginGuard(backend);
  const second = createSharedLoginGuard(backend);
  const keys = { account: ACCOUNT, ip: "ip:10.0.0.1" };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failure = await first.recordFailure(keys);
    assert.equal(failure.locked, attempt === 4);
  }

  const gate = await second.check(keys);
  assert.equal(gate.ok, false, "the second instance must honour the first instance's lockout");
  assert.ok(gate.retryAfterSec >= 30);

  // A success clears both keys for every instance.
  await second.recordSuccess(keys);
  assert.equal((await first.check(keys)).ok, true);
  assert.equal(backend.entries.size, 0);
});

test("a restart keeps the failure count, so the next lockout is longer", async () => {
  const backend = memoryBackend();
  const keys = { account: ACCOUNT, ip: "" };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await createSharedLoginGuard(backend).recordFailure(keys);
  }
  const firstLock = backend.entries.get(ACCOUNT).lockedUntil;

  // New process, same store: the sixth failure extends the backoff.
  const afterRestart = createSharedLoginGuard(backend);
  const failure = await afterRestart.recordFailure(keys);
  assert.equal(failure.locked, true);
  assert.equal(failure.scope, "account");
  assert.ok(backend.entries.get(ACCOUNT).lockedUntil > firstLock);
  assert.ok(failure.retryAfterSec >= 60);
});

test("a quiet window drops stale entries and prune removes expired ones", async () => {
  let clock = 1_000_000;
  const backend = memoryBackend();
  const guard = createSharedLoginGuard({ ...backend, now: () => clock });

  await guard.recordFailure({ account: ACCOUNT, ip: "" });
  assert.equal((await guard.size()), 1);
  clock += 16 * 60_000;
  assert.equal((await guard.check({ account: ACCOUNT, ip: "" })).ok, true);
  assert.equal(await guard.prune(), 1);
  assert.equal((await guard.size()), 0);
});
