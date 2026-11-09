import test from "node:test";
import assert from "node:assert/strict";

import { legacyHashPin, hashPinSync } from "./auth.mjs";
import {
  clearPinReset,
  flagPinReset,
  isDormantLegacy,
  lastActivityAt,
} from "./dormant-reset.mjs";

const PEPPER = "dormant-test-pepper-at-least-32-characters";
const NOW = Date.UTC(2026, 10, 9, 12, 0, 0);
const DAY = 86_400_000;

function wallet({ legacy = true, logs = [], createdAt = new Date(NOW - 400 * DAY).toISOString() } = {}) {
  return {
    patient: { fullName: "Test", createdAt },
    auth: {
      phone: "677000001",
      pinHash: legacy ? legacyHashPin("123456", PEPPER) : hashPinSync("123456", PEPPER),
    },
    logs,
  };
}

test("a legacy hash with no activity is dormant", () => {
  assert.equal(isDormantLegacy(wallet(), { now: NOW }), true);
});

test("a recent activity log keeps a legacy account out of the dormant set", () => {
  const recent = wallet({ logs: [{ at: new Date(NOW - 10 * DAY).toISOString() }] });
  assert.equal(isDormantLegacy(recent, { now: NOW }), false);
});

test("an old activity log makes the account dormant", () => {
  const old = wallet({ logs: [{ at: new Date(NOW - 200 * DAY).toISOString() }] });
  assert.equal(isDormantLegacy(old, { now: NOW }), true);
});

test("a recent session lastUsedAt is activity too", () => {
  assert.equal(
    isDormantLegacy(wallet(), { now: NOW, sessionLastUsedAt: new Date(NOW - 2 * DAY).toISOString() }),
    false,
  );
});

test("scrypt accounts are never selected", () => {
  assert.equal(isDormantLegacy(wallet({ legacy: false }), { now: NOW }), false);
});

test("the inactivity window is configurable", () => {
  const active = wallet({ logs: [{ at: new Date(NOW - 30 * DAY).toISOString() }] });
  assert.equal(isDormantLegacy(active, { now: NOW, inactiveDays: 10 }), true);
  assert.equal(isDormantLegacy(active, { now: NOW, inactiveDays: 90 }), false);
});

test("lastActivityAt takes the newest of createdAt, logs and session use", () => {
  const value = wallet({
    createdAt: new Date(NOW - 100 * DAY).toISOString(),
    logs: [
      { at: new Date(NOW - 50 * DAY).toISOString() },
      { at: new Date(NOW - 20 * DAY).toISOString() },
    ],
  });
  assert.equal(lastActivityAt(value), new Date(NOW - 20 * DAY).toISOString());
  assert.equal(lastActivityAt(value, new Date(NOW - 1 * DAY).toISOString()), new Date(NOW - 1 * DAY).toISOString());
});

test("flagging and clearing the reset requirement is reversible", () => {
  const value = wallet();
  assert.equal(flagPinReset(value, NOW), true);
  assert.equal(value.auth.pinResetRequired, true);
  assert.equal(value.auth.pinResetRequiredAt, new Date(NOW).toISOString());

  assert.equal(clearPinReset(value), true);
  assert.equal("pinResetRequired" in value.auth, false);
  assert.equal("pinResetRequiredAt" in value.auth, false);
});
