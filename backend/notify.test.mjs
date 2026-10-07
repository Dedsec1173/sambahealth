// Unit tests for the WS-1 verification support modules.
// Run: node --test backend/
//
// notify.mjs and otp-guards.mjs are dependency-free ES modules, so they can be
// imported directly. server.mjs is NOT imported here on purpose: importing it
// boots the HTTP server (see the integration note in the final report).

import test from "node:test";
import assert from "node:assert/strict";

import {
  toE164,
  maskDestination,
  buildOtpMessage,
  buildOtpEmail,
  providerStatus,
  sendSms,
  sendEmail,
  deliverOtpCode,
} from "./notify.mjs";
import {
  pruneOtpSendState,
  checkOtpSendRate,
  recordOtpSend,
  isOtpSendLocked,
} from "./otp-guards.mjs";

// ---------------------------------------------------------------------------
// notify.mjs — pure helpers
// ---------------------------------------------------------------------------

test("toE164 builds a Cameroon E.164 number from local digits", () => {
  assert.equal(toE164("677124408"), "+237677124408");
  assert.equal(toE164("6 77 12 44 08"), "+237677124408");
});

test("toE164 keeps an explicit country code instead of doubling it", () => {
  assert.equal(toE164("237677124408"), "+237677124408");
  assert.equal(toE164("+237 677 124 408"), "+237677124408");
});

test("toE164 returns empty for empty or non-numeric input", () => {
  assert.equal(toE164(""), "");
  assert.equal(toE164(null), "");
  assert.equal(toE164("abc"), "");
});

test("maskDestination masks emails keeping first letter and domain", () => {
  assert.equal(maskDestination("email", "amina@samba.health"), "am***@samba.health");
  assert.equal(maskDestination("email", "a@x.io"), "a*@x.io");
  assert.equal(maskDestination("email", "broken-email"), "***");
});

test("maskDestination masks phones keeping last 4 digits", () => {
  assert.equal(maskDestination("phone", "677124408"), "***4408");
  assert.equal(maskDestination("phone", "12"), "***");
});

test("buildOtpMessage includes code, purpose label and expiry", () => {
  const text = buildOtpMessage({ purpose: "login", code: "123456" });
  assert.match(text, /123456/);
  assert.match(text, /sign-in/);
  assert.match(text, /10 minutes/);
  assert.match(text, /Never share/);
});

test("buildOtpMessage falls back for unknown purpose", () => {
  const text = buildOtpMessage({ purpose: "unknown_purpose", code: "654321" });
  assert.match(text, /verification/);
  assert.match(text, /654321/);
});

test("buildOtpEmail returns subject with code and non-empty text", () => {
  const { subject, text } = buildOtpEmail({ purpose: "verify_email", code: "111222" });
  assert.match(subject, /111222/);
  assert.ok(text.includes("email verification"));
  assert.ok(text.length > 40);
});

// ---------------------------------------------------------------------------
// notify.mjs — log-mode sending (no credentials in test env)
// ---------------------------------------------------------------------------

test("providerStatus reports log mode when no credentials are set", () => {
  const status = providerStatus();
  // The test process intentionally has no provider env vars configured.
  assert.equal(status.sms, null);
  assert.equal(status.email, null);
});

test("sendSms log mode succeeds without network", async () => {
  const result = await sendSms({ to: "677124408", message: "Test code 123456" });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "log");
});

test("sendSms rejects empty or missing message", async () => {
  const result = await sendSms({ to: "677124408", message: "  " });
  assert.equal(result.ok, false);
  assert.match(result.error, /Missing destination or message/);
});

test("sendSms rejects structurally impossible destinations", async () => {
  // With no provider configured this never reaches validation, so force the
  // E.164 check by using a destination that cannot produce a valid number.
  const previousCountry = process.env.NOTIFY_DEFAULT_COUNTRY;
  process.env.NOTIFY_DEFAULT_COUNTRY = "";
  const mod = await import(`./notify.mjs?case=${Date.now()}`);
  const result = await mod.sendSms({ to: "12", message: "hi" });
  assert.equal(result.ok, false);
  assert.match(result.error, /not a valid E\.164/);
  if (previousCountry === undefined) delete process.env.NOTIFY_DEFAULT_COUNTRY;
  else process.env.NOTIFY_DEFAULT_COUNTRY = previousCountry;
});

test("sendEmail log mode succeeds without network", async () => {
  const result = await sendEmail({ to: "amina@samba.health", subject: "Code", text: "Your code is 123456" });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "log");
});

test("sendEmail rejects invalid destination and missing body", async () => {
  const badDest = await sendEmail({ to: "not-an-email", subject: "s", text: "b" });
  assert.equal(badDest.ok, false);
  const badBody = await sendEmail({ to: "a@b.co", subject: "s", text: "" });
  assert.equal(badBody.ok, false);
});

test("deliverOtpCode never throws and reports a channel", async () => {
  const result = await deliverOtpCode({ channel: "phone", dest: "677124408", purpose: "login", code: "123456" });
  assert.equal(result.ok, true);
  assert.equal(result.channel, "phone");
  assert.equal(result.maskedDest, "***4408");
});

// ---------------------------------------------------------------------------
// otp-guards.mjs — cooldown, daily cap, lockout
// ---------------------------------------------------------------------------

test("first send passes the rate check", () => {
  const state = {};
  const result = checkOtpSendRate(state, "677124408", { cooldownMs: 60_000, dailyLimit: 10 });
  assert.equal(result.ok, true);
});

test("immediate resend is blocked with seconds remaining", () => {
  const state = {};
  recordOtpSend(state, "677124408");
  const result = checkOtpSendRate(state, "677124408", { cooldownMs: 60_000, dailyLimit: 10 });
  assert.equal(result.ok, false);
  assert.ok(result.retryAfterSec >= 1 && result.retryAfterSec <= 60);
  assert.match(result.error, /Please wait/);
});

test("resend is allowed after the cooldown elapses", () => {
  const state = { "677124408": { count: 1, lastSentAt: Date.now() - 61_000, dayStartAt: Date.now() } };
  const result = checkOtpSendRate(state, "677124408", { cooldownMs: 60_000, dailyLimit: 10 });
  assert.equal(result.ok, true);
});

test("daily cap blocks after the limit", () => {
  const state = {
    "677124408": { count: 10, lastSentAt: Date.now() - 120_000, dayStartAt: Date.now() },
  };
  const result = checkOtpSendRate(state, "677124408", { cooldownMs: 60_000, dailyLimit: 10 });
  assert.equal(result.ok, false);
  assert.match(result.error, /Too many codes/);
});

test("daily cap resets on a new day", () => {
  const yesterday = Date.now() - 25 * 60 * 60 * 1000;
  const state = {
    "677124408": { count: 10, lastSentAt: yesterday, dayStartAt: yesterday },
  };
  const result = checkOtpSendRate(state, "677124408", { cooldownMs: 60_000, dailyLimit: 10 });
  assert.equal(result.ok, true);
});

test("pruneOtpSendState drops stale destinations and keeps fresh ones", () => {
  const now = Date.now();
  const state = {
    fresh: { count: 1, lastSentAt: now, dayStartAt: now },
    stale: { count: 9, lastSentAt: now - 25 * 60 * 60 * 1000, dayStartAt: now - 25 * 60 * 60 * 1000 },
  };
  pruneOtpSendState(state, now);
  assert.ok(state.fresh);
  assert.equal(state.stale, undefined);
});

test("recordOtpSend increments count and resets on a new day", () => {
  const yesterday = Date.now() - 25 * 60 * 60 * 1000;
  const state = { "677124408": { count: 5, lastSentAt: yesterday, dayStartAt: yesterday } };
  const entry = recordOtpSend(state, "677124408");
  assert.equal(entry.count, 1);
  assert.equal(state["677124408"].count, 1);
});

test("recordOtpSend tracks separate destinations independently", () => {
  const state = {};
  recordOtpSend(state, "a@samba.health");
  recordOtpSend(state, "a@samba.health");
  recordOtpSend(state, "677124408");
  assert.equal(state["a@samba.health"].count, 2);
  assert.equal(state["677124408"].count, 1);
});

test("isOtpSendLocked is false without lock and after expiry", () => {
  assert.equal(isOtpSendLocked({}, Date.now()), false);
  assert.equal(isOtpSendLocked(undefined, Date.now()), false);
  const expired = { lockUntil: new Date(Date.now() - 1000).toISOString() };
  assert.equal(isOtpSendLocked(expired, Date.now()), false);
  const active = { lockUntil: new Date(Date.now() + 60_000).toISOString() };
  assert.equal(isOtpSendLocked(active, Date.now()), true);
});
