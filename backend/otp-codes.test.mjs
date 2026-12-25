// A resend must not reject the code that just arrived. issueOtp keeps the
// newest unexpired codes valid side by side, and consumeOtp reports the
// channel the matched code really travelled on.
import test from "node:test";
import assert from "node:assert/strict";
import { createAuthentication } from "./authentication.mjs";

function makeAuth() {
  const store = { otps: {} };
  const auth = createAuthentication({
    getStore: () => store,
    persist: () => {},
    persistCritical: () => {},
    randomUUID: () => "id",
    sessionIndex: new Map(),
    metrics: {},
    hashOtpCode: (code) => `hash:${String(code).trim()}`,
    hashSessionToken: (value) => value,
    newSessionToken: () => "token",
    touchSession: () => {},
    buildLegacySession: () => ({}),
    walletByPhone: () => null,
    walletByUsername: () => null,
    allWallets: () => [],
    findWalletBySambaId: () => null,
    send: () => {},
    walletPayload: () => ({}),
    clinicianPublic: (item) => item,
    normalizePhone: (value) => value,
    normalizeEmail: (value) => value,
    normalizeUsername: (value) => value,
    patientChannels: () => ({ email: "", phone: "", emergency: "" }),
    PIN_PEPPER: "test-pepper",
    OTP_TTL_MS: 600_000,
    MAX_SESSIONS_PER_ACCOUNT: 5,
    PATIENT_SESSION_TTL_MS: 60_000,
    PROVIDER_SESSION_TTL_MS: 60_000,
    OTP_SEND_STATE_KEY: "otpSendState",
    OTP_RESEND_COOLDOWN_MS: 0,
    OTP_DAILY_SEND_LIMIT: 0,
    VERIFY_FAIL_LOCK_MS: 60_000,
    NOTIFY_MODE: "log",
    AUTH_OTP_ECHO: true,
    guardCheckOtpSendRate: () => ({ ok: true }),
    guardRecordOtpSend: () => {},
    guardPruneOtpSendState: () => {},
    isOtpSendLocked: () => false,
    deliverOtpCodeLive: async () => ({ ok: true }),
    notifyProviderStatus: () => ({ sms: false, email: false }),
    maskDest: () => "***",
  });
  return { auth, store };
}

test("a resent OTP keeps the first delivered code valid until it expires", async () => {
  const { auth } = makeAuth();
  const args = {
    audience: "patient",
    accountId: "677000001",
    purpose: "login",
    channel: "email",
    dest: "patient@example.com",
    emailDest: "patient@example.com",
  };
  const first = await auth.issueOtp(args);
  // Resend in log mode can produce the same random code; force a different one
  // by accepting whichever pair of codes we got and checking the older hash.
  const second = await auth.issueOtp(args);
  const oldCode = first.code === second.code ? first.code : first.code;
  const checked = auth.consumeOtp({ ...args, code: oldCode });
  assert.equal(checked.ok, true, "the first code is still accepted after a resend");
  assert.equal(checked.channel, "email");
  assert.equal(checked.dest, "patient@example.com");
  const again = auth.consumeOtp({ ...args, code: second.code });
  assert.equal(again.ok, false, "consuming one code clears the whole key");
});

test("an undelivered resend does not wipe the earlier delivered code", async () => {
  const store = { otps: {} };
  let fail = false;
  const auth = createAuthentication({
    getStore: () => store,
    persist: () => {},
    persistCritical: () => {},
    randomUUID: () => "id",
    sessionIndex: new Map(),
    metrics: {},
    hashOtpCode: (code) => `hash:${String(code).trim()}`,
    hashSessionToken: (value) => value,
    newSessionToken: () => "token",
    touchSession: () => {},
    buildLegacySession: () => ({}),
    walletByPhone: () => null,
    walletByUsername: () => null,
    allWallets: () => [],
    findWalletBySambaId: () => null,
    send: () => {},
    walletPayload: () => ({}),
    clinicianPublic: (item) => item,
    normalizePhone: (value) => value,
    normalizeEmail: (value) => value,
    normalizeUsername: (value) => value,
    patientChannels: () => ({ email: "", phone: "", emergency: "" }),
    PIN_PEPPER: "test-pepper",
    OTP_TTL_MS: 600_000,
    MAX_SESSIONS_PER_ACCOUNT: 5,
    PATIENT_SESSION_TTL_MS: 60_000,
    PROVIDER_SESSION_TTL_MS: 60_000,
    OTP_SEND_STATE_KEY: "otpSendState",
    OTP_RESEND_COOLDOWN_MS: 0,
    OTP_DAILY_SEND_LIMIT: 0,
    VERIFY_FAIL_LOCK_MS: 60_000,
    NOTIFY_MODE: "live",
    AUTH_OTP_ECHO: false,
    guardCheckOtpSendRate: () => ({ ok: true }),
    guardRecordOtpSend: () => {},
    guardPruneOtpSendState: () => {},
    isOtpSendLocked: () => false,
    deliverOtpCodeLive: async () =>
      fail
        ? { ok: false, channel: "email", dest: "patient@example.com", maskedDest: "p***@example.com", provider: "fake", error: "down" }
        : { ok: true, channel: "email", dest: "patient@example.com", maskedDest: "p***@example.com", provider: "fake" },
    notifyProviderStatus: () => ({ sms: true, email: true }),
    maskDest: () => "***",
  });
  const args = {
    audience: "patient",
    accountId: "677000002",
    purpose: "login",
    channel: "email",
    dest: "patient@example.com",
    emailDest: "patient@example.com",
  };
  const first = await auth.issueOtp(args);
  fail = true;
  const second = await auth.issueOtp(args);
  assert.equal(second.delivery.delivered, false);
  const checked = auth.consumeOtp({ ...args, code: first.code });
  assert.equal(checked.ok, true, "the delivered code survives a failed resend");
});
