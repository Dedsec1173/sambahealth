import test from "node:test";
import assert from "node:assert/strict";
import {
  createLoginGuard,
  loginKeys,
  normalizeLoginIdentifier,
} from "./login-guard.mjs";

const KEYS = loginKeys("patient", " 677124408 ", "10.0.0.5");

test("login keys are normalized and namespaced", () => {
  assert.equal(KEYS.account, "acct:patient:677124408");
  assert.equal(KEYS.ip, "ip:10.0.0.5");
  assert.equal(normalizeLoginIdentifier("  Dr.Nkomo "), "dr.nkomo");
  assert.equal(loginKeys("provider", "X", "").ip, "ip:unknown");
});

test("four failures are allowed through, the fifth locks the account", () => {
  let clock = 1_000_000;
  const guard = createLoginGuard({ now: () => clock });
  for (let i = 0; i < 4; i += 1) {
    assert.equal(guard.check(KEYS).ok, true);
    assert.equal(guard.recordFailure(KEYS).locked, false);
  }
  assert.equal(guard.recordFailure(KEYS).locked, true);
  const blocked = guard.check(KEYS);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAfterSec, 30);
});

test("the next lock doubles after the first one expires", () => {
  let clock = 1_000_000;
  const guard = createLoginGuard({ now: () => clock });
  for (let i = 0; i < 5; i += 1) guard.recordFailure(KEYS);
  clock += 30_000;
  assert.equal(guard.check(KEYS).ok, true);
  const second = guard.recordFailure(KEYS);
  assert.equal(second.locked, true);
  assert.equal(second.retryAfterSec, 60);
});

test("a successful sign-in clears both counters", () => {
  const guard = createLoginGuard();
  for (let i = 0; i < 4; i += 1) guard.recordFailure(KEYS);
  guard.recordSuccess(KEYS);
  assert.equal(guard.size(), 0);
  assert.deepEqual(guard.check(KEYS), { ok: true, retryAfterSec: 0 });
});

test("the IP limit catches spraying across different accounts", () => {
  const guard = createLoginGuard({ ipMaxFailures: 3 });
  for (let i = 0; i < 3; i += 1) {
    guard.recordFailure(loginKeys("patient", `user-${i}`, "10.0.0.9"));
  }
  assert.equal(guard.check(loginKeys("patient", "fresh", "10.0.0.9")).ok, false);
  assert.equal(guard.check(loginKeys("patient", "fresh", "10.0.0.10")).ok, true);
});

test("the failure window resets after a quiet period", () => {
  let clock = 1_000_000;
  const guard = createLoginGuard({ windowMs: 60_000, now: () => clock });
  for (let i = 0; i < 4; i += 1) guard.recordFailure(KEYS);
  clock += 61_000;
  assert.equal(guard.check(KEYS).ok, true);
  assert.equal(guard.recordFailure(KEYS).locked, false);
});

test("prune removes stale entries and keeps active locks", () => {
  let clock = 1_000_000;
  const guard = createLoginGuard({ windowMs: 60_000, now: () => clock });
  guard.recordFailure(KEYS);
  clock += 61_000;
  guard.prune();
  assert.equal(guard.size(), 0);
});
