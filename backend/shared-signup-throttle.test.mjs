import assert from "node:assert/strict";
import test from "node:test";
import { createSharedSignupThrottle } from "./shared-signup-throttle.mjs";

/**
 * Minimal stand-in for the Redis commands the throttle uses (sorted sets with
 * timestamps as scores), so the shared path is exercised without a server.
 */
function fakeRedis() {
  const sets = new Map();
  const expiries = new Map();
  const state = { failing: false, quit: false };
  const guard = () => {
    if (state.failing) throw new Error("redis is down");
  };
  const sorted = (key) =>
    [...(sets.get(key)?.entries() || [])]
      .map(([value, score]) => ({ value, score }))
      .sort((a, b) => a.score - b.score);

  return {
    state,
    expiries,
    async zAdd(key, members) {
      guard();
      const set = sets.get(key) || new Map();
      for (const member of members) set.set(member.value, Number(member.score));
      sets.set(key, set);
      return members.length;
    },
    async zRemRangeByScore(key, min, max) {
      guard();
      const set = sets.get(key);
      if (!set) return 0;
      let removed = 0;
      for (const [value, score] of [...set]) {
        if (score >= Number(min) && score <= Number(max)) {
          set.delete(value);
          removed += 1;
        }
      }
      return removed;
    },
    async zCount(key, min, max) {
      guard();
      return sorted(key).filter((entry) => entry.score >= Number(min) && entry.score <= Number(max)).length;
    },
    async zRangeWithScores(key, start, stop) {
      guard();
      const list = sorted(key);
      const from = start < 0 ? list.length + start : start;
      const to = stop < 0 ? list.length + stop : stop;
      return list.slice(from, to + 1);
    },
    async expire(key, seconds) {
      guard();
      expiries.set(key, seconds);
      return 1;
    },
    async quit() {
      state.quit = true;
      return "OK";
    },
  };
}

const LIMITS = { windowMs: 60_000, max: 20, burstMs: 5_000, burstMax: 3 };

test("two instances sharing one Redis enforce a single signup window", async () => {
  const client = fakeRedis();
  let now = 1_000_000;
  const options = { client, limits: LIMITS, now: () => now };
  const first = createSharedSignupThrottle(options);
  const second = createSharedSignupThrottle(options);

  for (let i = 0; i < 3; i += 1) await first.record("41.0.0.1");

  // The point of the shared store: the instance that saw none of those
  // sign-ups must refuse too.
  const fromSecond = await second.check("41.0.0.1");
  assert.equal(fromSecond.ok, false);
  assert.ok(fromSecond.retryAfterSec > 0 && fromSecond.retryAfterSec <= 5);

  now += 5_001;
  assert.equal((await second.check("41.0.0.1")).ok, true);
});

test("the shared window is per address", async () => {
  const client = fakeRedis();
  const now = 2_000_000;
  const throttle = createSharedSignupThrottle({ client, limits: LIMITS, now: () => now });

  for (let i = 0; i < 3; i += 1) await throttle.record("41.0.0.2");

  assert.equal((await throttle.check("41.0.0.2")).ok, false);
  assert.equal((await throttle.check("41.0.0.3")).ok, true);
});

test("recorded addresses expire on their own", async () => {
  const client = fakeRedis();
  const throttle = createSharedSignupThrottle({ client, limits: LIMITS, now: () => 3_000_000 });

  await throttle.record("41.0.0.4");

  assert.equal(client.expiries.get("samba:signup:41.0.0.4"), 60);
});

test("a broken Redis falls back to the in-process window and never throws", async () => {
  const client = fakeRedis();
  const now = 4_000_000;
  const throttle = createSharedSignupThrottle({ client, limits: LIMITS, now: () => now });
  client.state.failing = true;

  assert.equal((await throttle.check("41.0.0.5")).ok, true);
  for (let i = 0; i < 3; i += 1) await throttle.record("41.0.0.5");

  const refused = await throttle.check("41.0.0.5");
  assert.equal(refused.ok, false);
  assert.equal(throttle.currentMode(), "memory");
});

test("without REDIS_URL the throttle never touches Redis", async () => {
  const throttle = createSharedSignupThrottle({ limits: LIMITS, now: () => 5_000_000 });

  assert.equal(throttle.currentMode(), "memory");
  for (let i = 0; i < 3; i += 1) await throttle.record("41.0.0.6");
  assert.equal((await throttle.check("41.0.0.6")).ok, false);
});

test("close() releases the client and is safe to call twice", async () => {
  const client = fakeRedis();
  const throttle = createSharedSignupThrottle({ client });

  await throttle.close();
  await throttle.close();

  assert.equal(client.state.quit, true);
});
