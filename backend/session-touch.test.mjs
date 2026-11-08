import test from "node:test";
import assert from "node:assert/strict";

import { SESSION_TOUCH_MS, touchSession } from "./session-touch.mjs";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function sessionAt(now, overrides = {}) {
  return {
    id: "s-1",
    createdAt: new Date(now - 2 * HOUR).toISOString(),
    lastUsedAt: new Date(now).toISOString(),
    ...overrides,
  };
}

test("a session used inside the touch window is left alone", () => {
  const now = Date.now();
  const session = sessionAt(now);
  let flushes = 0;

  const flushed = touchSession(session, now, () => {
    flushes += 1;
  });

  assert.equal(flushed, false);
  assert.equal(flushes, 0);
  assert.equal(session.lastUsedPersistedAt, undefined);
});

test("the first touch after the window persists the activity", () => {
  const now = Date.now();
  const session = sessionAt(now - SESSION_TOUCH_MS - MINUTE);
  let flushes = 0;

  const flushed = touchSession(session, now, () => {
    flushes += 1;
  });

  assert.equal(flushed, true);
  assert.equal(flushes, 1);
  assert.equal(session.lastUsedAt, new Date(now).toISOString());
  assert.equal(session.lastUsedPersistedAt, session.lastUsedAt);
});

test("later touches move lastUsedAt but wait an hour before persisting again", () => {
  const now = Date.now();
  const session = sessionAt(now - 2 * SESSION_TOUCH_MS, {
    lastUsedPersistedAt: new Date(now - 30 * MINUTE).toISOString(),
  });
  let flushes = 0;

  assert.equal(touchSession(session, now, () => (flushes += 1)), false);
  assert.equal(flushes, 0);
  assert.equal(session.lastUsedAt, new Date(now).toISOString());

  const later = now + 40 * MINUTE;
  session.lastUsedAt = new Date(now - SESSION_TOUCH_MS - MINUTE).toISOString();
  assert.equal(touchSession(session, later, () => (flushes += 1)), true);
  assert.equal(flushes, 1);
  assert.equal(session.lastUsedPersistedAt, session.lastUsedAt);
});

test("a missing session is ignored", () => {
  assert.equal(touchSession(null, Date.now()), false);
});
