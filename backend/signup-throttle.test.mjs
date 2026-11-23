import test from "node:test";
import assert from "node:assert/strict";

import { createSignupThrottle, SIGNUP_LIMITS } from "./signup-throttle.mjs";

test("an address may create accounts up to the burst limit, then must wait", () => {
  const throttle = createSignupThrottle();
  const at = Date.now();
  for (let i = 0; i < SIGNUP_LIMITS.burstMax; i += 1) {
    assert.equal(throttle.check("41.202.1.1", at).ok, true, `attempt ${i + 1} should pass`);
    throttle.record("41.202.1.1", at);
  }
  const blocked = throttle.check("41.202.1.1", at);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSec >= 1 && blocked.retryAfterSec <= 60, "wait is within the burst window");
});

test("the burst window clears while the hourly allowance still applies", () => {
  const throttle = createSignupThrottle();
  const start = Date.now();
  for (let i = 0; i < SIGNUP_LIMITS.burstMax; i += 1) throttle.record("41.202.1.2", start);

  const afterBurst = start + SIGNUP_LIMITS.burstMs + 1;
  assert.equal(throttle.check("41.202.1.2", afterBurst).ok, true, "one minute later the burst is over");

  // Fill the hourly allowance (the first five already counted).
  for (let i = 0; i < SIGNUP_LIMITS.max - SIGNUP_LIMITS.burstMax; i += 1) {
    throttle.record("41.202.1.2", afterBurst + i * (SIGNUP_LIMITS.burstMs + 1));
  }
  const hourly = throttle.check("41.202.1.2", afterBurst + 10 * SIGNUP_LIMITS.burstMs);
  assert.equal(hourly.ok, false, "the hourly cap still holds");
});

test("the hourly allowance frees up once the window passes", () => {
  const throttle = createSignupThrottle();
  const start = Date.now();
  for (let i = 0; i < SIGNUP_LIMITS.max; i += 1) throttle.record("41.202.1.3", start + i * 1000);
  assert.equal(throttle.check("41.202.1.3", start + 2 * 60 * 1000).ok, false);

  const later = start + SIGNUP_LIMITS.windowMs + 1000;
  assert.equal(throttle.check("41.202.1.3", later).ok, true);
});

test("addresses are throttled independently and missing addresses share one bucket", () => {
  const throttle = createSignupThrottle();
  const at = Date.now();
  for (let i = 0; i < SIGNUP_LIMITS.burstMax; i += 1) throttle.record("41.202.1.4", at);

  assert.equal(throttle.check("41.202.1.5", at).ok, true, "a different address is unaffected");
  assert.equal(throttle.check("", at).ok, true, "an unknown address is not throttled by another");
  for (let i = 0; i < SIGNUP_LIMITS.burstMax; i += 1) throttle.record("", at);
  assert.equal(throttle.check("", at).ok, false, "unknown addresses share one bucket");
});

test("the map stays bounded under many distinct addresses", () => {
  const throttle = createSignupThrottle({ maxKeys: 3 });
  const at = Date.now();
  for (let i = 0; i < 10; i += 1) throttle.record(`41.202.2.${i}`, at);
  assert.ok(throttle.size() <= 3, `size ${throttle.size()} must stay bounded`);
});
