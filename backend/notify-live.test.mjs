// Live provider path tests for notify.mjs (WS-1 follow-up).
//
// The unit tests in notify.test.mjs only cover LOG mode — the branch that runs
// when no credentials are set. These tests cover the branch that runs once real
// credentials ARE set: the exact URL, method, auth header and payload sent to
// Twilio / Africa's Talking / Brevo / Resend, and how each provider response
// (success, soft failure, hard failure, timeout, non-JSON body) is translated.
//
// No network is used: globalThis.fetch is replaced with a recorder. That keeps
// the suite offline-friendly while still exercising the real request-building
// and response-parsing code paths that a live key would hit.
//
// Run: node --test "*.test.mjs"

import test from "node:test";
import assert from "node:assert/strict";

const REAL_FETCH = globalThis.fetch;

const PROVIDER_ENV_KEYS = [
  "NOTIFY_MODE",
  "NOTIFY_TIMEOUT_MS",
  "NOTIFY_DEFAULT_COUNTRY",
  "BREVO_API_KEY",
  "BREVO_SENDER_EMAIL",
  "BREVO_SENDER_NAME",
  "BREVO_SMS_SENDER",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "ESMS_API_KEY",
  "ESMS_SENDER_ID",
  "AFRICASTALKING_USERNAME",
  "AFRICASTALKING_API_KEY",
  "AFRICASTALKING_SENDER_ID",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_FROM",
];

function response(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof payload === "string" ? payload : JSON.stringify(payload)),
  };
}

/**
 * Replace globalThis.fetch with a recorder and import a fresh notify.mjs with
 * the given env applied (the module reads provider config at import time).
 */
async function withProviders(env, handler, run) {
  const saved = new Map();
  for (const key of PROVIDER_ENV_KEYS) saved.set(key, process.env[key]);
  for (const key of PROVIDER_ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(env)) process.env[key] = String(value);

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const call = {
      url: String(url),
      method: init.method,
      headers: init.headers,
      body: init.body,
    };
    calls.push(call);
    return handler(call);
  };

  try {
    const mod = await import(`./notify.mjs?live=${Math.random()}`);
    return await run(mod, calls);
  } finally {
    globalThis.fetch = REAL_FETCH;
    for (const key of PROVIDER_ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Parse an application/x-www-form-urlencoded body into a plain object. */
function form(body) {
  return Object.fromEntries(new URLSearchParams(String(body)));
}

// ---------------------------------------------------------------------------
// Brevo SMS (same account as the OTP email: one vendor for both channels)
// ---------------------------------------------------------------------------

test("Brevo SMS: live SMS posts the transactional payload with the account api-key", async () => {
  await withProviders(
    {
      BREVO_API_KEY: "brevo_test_key",
      BREVO_SMS_SENDER: "SambaHealth",
      NOTIFY_DEFAULT_COUNTRY: "237",
    },
    () => response(201, { reference: "ref-1", messageId: 151188 }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "brevo");
      const result = await notify.sendSms({ to: "677124408", message: "Samba Health code 123456" });

      assert.equal(result.ok, true);
      assert.equal(result.provider, "brevo");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://api.brevo.com/v3/transactionalSMS/sms");
      assert.equal(calls[0].method, "POST");
      assert.equal(calls[0].headers["api-key"], "brevo_test_key");
      assert.equal(calls[0].headers["Content-Type"], "application/json");
      assert.deepEqual(JSON.parse(calls[0].body), {
        sender: "SambaHealth",
        recipient: "+237677124408",
        content: "Samba Health code 123456",
        type: "transactional",
      });
    },
  );
});

test("Brevo SMS stays unused until a sender id is registered, so email still wins", async () => {
  await withProviders(
    { BREVO_API_KEY: "brevo_test_key", BREVO_SENDER_EMAIL: "otp@samba.health" },
    () => response(201, { messageId: 1 }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, null);
      // Phone channel falls back to the email provider instead of failing.
      const result = await notify.deliverOtpCode({
        channel: "phone",
        dest: "677124408",
        emailDest: "amina@example.com",
        purpose: "login",
        code: "123456",
      });
      assert.equal(result.ok, true);
      assert.equal(result.channel, "email");
      assert.equal(calls.length, 1);
      assert.match(calls[0].url, /api\.brevo\.com\/v3\/smtp\/email/);
    },
  );
});

test("Brevo SMS wins the SMS slot over eSMS when both are configured", async () => {
  await withProviders(
    {
      BREVO_API_KEY: "brevo_test_key",
      BREVO_SMS_SENDER: "SambaHealth",
      ESMS_API_KEY: "esms_live_key",
      ESMS_SENDER_ID: "SambaHealth",
      NOTIFY_DEFAULT_COUNTRY: "237",
    },
    () => response(201, { messageId: 2 }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "brevo");
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, true);
      assert.equal(calls.length, 1, "the eSMS branch must not also be called");
      assert.match(calls[0].url, /api\.brevo\.com/);
    },
  );
});

test("Brevo SMS: a rejected sender surfaces the provider detail", async () => {
  await withProviders(
    { BREVO_API_KEY: "brevo_test_key", BREVO_SMS_SENDER: "SambaHealth" },
    () =>
      response(400, {
        code: "invalid_parameter",
        message: "Sender not valid for the destination country",
      }),
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.equal(result.provider, "brevo");
      assert.match(result.error, /Sender not valid/);
    },
  );
});

// ---------------------------------------------------------------------------
// eSMS Africa (direct local routes)
// ---------------------------------------------------------------------------

test("eSMS Africa: live SMS posts JSON with Bearer auth and the sender id", async () => {
  await withProviders(
    {
      ESMS_API_KEY: "esms_test_key",
      ESMS_SENDER_ID: "SambaHealth",
      NOTIFY_DEFAULT_COUNTRY: "237",
    },
    () => response(200, { id: "msg_1", status: "queued" }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "esms");
      const result = await notify.sendSms({ to: "677124408", message: "Your code is 123456" });

      assert.equal(result.ok, true);
      assert.equal(result.provider, "esms");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://sms.esmsafrica.io/api/messages/send");
      assert.equal(calls[0].method, "POST");
      assert.equal(calls[0].headers.Authorization, "Bearer esms_test_key");
      assert.equal(calls[0].headers["Content-Type"], "application/json");
      assert.deepEqual(JSON.parse(calls[0].body), {
        to: "+237677124408",
        text: "Your code is 123456",
        sender_id: "SambaHealth",
      });
    },
  );
});

test("eSMS Africa wins the SMS slot when it is configured alongside Twilio", async () => {
  await withProviders(
    {
      ESMS_API_KEY: "esms_live_key",
      TWILIO_ACCOUNT_SID: "AC_x",
      TWILIO_AUTH_TOKEN: "t",
      TWILIO_FROM: "+1555",
    },
    () => response(200, { id: "msg_2", status: "sent" }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "esms");
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, true);
      assert.equal(calls.length, 1, "the Twilio branch must not also be called");
      assert.match(calls[0].url, /esmsafrica\.io/);
    },
  );
});

test("eSMS Africa: a rejected message surfaces the API detail", async () => {
  await withProviders(
    { ESMS_API_KEY: "esms_test_key" },
    () => response(403, { detail: "sender_id_required" }),
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.equal(result.provider, "esms");
      assert.equal(result.error, "sender_id_required");
    },
  );
});

// ---------------------------------------------------------------------------
// Twilio (international fallback)
// ---------------------------------------------------------------------------

test("Twilio: live SMS posts to the account Messages endpoint with Basic auth", async () => {
  await withProviders(
    {
      TWILIO_ACCOUNT_SID: "AC_test_sid",
      TWILIO_AUTH_TOKEN: "tok_test",
      TWILIO_FROM: "+15550001111",
      NOTIFY_DEFAULT_COUNTRY: "237",
    },
    () => response(201, { sid: "SM123", status: "queued" }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "twilio");
      const result = await notify.sendSms({ to: "677124408", message: "Your code is 123456" });

      assert.equal(result.ok, true);
      assert.equal(result.provider, "twilio");
      assert.equal(calls.length, 1);

      const call = calls[0];
      assert.equal(
        call.url,
        "https://api.twilio.com/2010-04-01/Accounts/AC_test_sid/Messages.json",
      );
      assert.equal(call.method, "POST");
      assert.equal(call.headers["Content-Type"], "application/x-www-form-urlencoded");
      assert.equal(
        call.headers.Authorization,
        `Basic ${Buffer.from("AC_test_sid:tok_test").toString("base64")}`,
      );

      // Regression guard: the form body must not be JSON-quoted (a quoted body
      // used to arrive as a parameter literally named `"To` on Twilio).
      assert.ok(!String(call.body).startsWith('"'), "the form body must not be JSON-stringified");
      const body = form(call.body);
      assert.equal(body.To, "+237677124408", "the stored local number becomes E.164");
      assert.equal(body.From, "+15550001111");
      assert.match(body.Body, /123456/);
    },
  );
});

test("Twilio: a rejected send surfaces the provider message and never throws", async () => {
  await withProviders(
    { TWILIO_ACCOUNT_SID: "AC_x", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1555" },
    () => response(401, { code: 20003, message: "Authenticate" }),
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.equal(result.provider, "twilio");
      assert.equal(result.error, "Authenticate");
    },
  );
});

test("Twilio: a non-JSON error body still yields a readable error", async () => {
  await withProviders(
    { TWILIO_ACCOUNT_SID: "AC_x", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1555" },
    () => response(500, "<html>upstream exploded</html>"),
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.match(result.error, /upstream exploded/);
    },
  );
});

test("Twilio: an aborted request reports the timeout instead of hanging", async () => {
  await withProviders(
    {
      TWILIO_ACCOUNT_SID: "AC_x",
      TWILIO_AUTH_TOKEN: "t",
      TWILIO_FROM: "+1555",
      NOTIFY_TIMEOUT_MS: "1234",
    },
    () => {
      const error = new Error("The operation was aborted");
      error.name = "AbortError";
      throw error;
    },
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.match(result.error, /timed out after 1234ms/);
    },
  );
});

test("Twilio: an unreachable host is reported, not thrown", async () => {
  await withProviders(
    { TWILIO_ACCOUNT_SID: "AC_x", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1555" },
    () => {
      throw new TypeError("fetch failed");
    },
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.equal(result.provider, "twilio");
      assert.match(result.error, /fetch failed/);
    },
  );
});

// ---------------------------------------------------------------------------
// Africa's Talking (auto-selected first when its credentials are present)
// ---------------------------------------------------------------------------

test("Africa's Talking wins the SMS slot when both providers are configured", async () => {
  await withProviders(
    {
      AFRICASTALKING_USERNAME: "sandbox",
      AFRICASTALKING_API_KEY: "at-key",
      AFRICASTALKING_SENDER_ID: "SAMBA",
      TWILIO_ACCOUNT_SID: "AC_x",
      TWILIO_AUTH_TOKEN: "t",
      TWILIO_FROM: "+1555",
    },
    () =>
      response(201, {
        SMSMessageData: { Recipients: [{ status: "Success", number: "+237677124408" }] },
      }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().sms, "africastalking");
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, true);
      assert.equal(result.provider, "africastalking");
      assert.equal(calls.length, 1, "the Twilio branch must not also be called");
      assert.equal(calls[0].url, "https://api.sandbox.africastalking.com/version1/messaging");
      assert.equal(calls[0].headers.apiKey, "at-key");
      const body = form(calls[0].body);
      assert.equal(body.username, "sandbox");
      assert.equal(body.to, "+237677124408");
      assert.equal(body.from, "SAMBA");
      assert.ok(!String(calls[0].body).startsWith('"'), "the form body must not be JSON-stringified");
    },
  );
});

test("Africa's Talking: a per-recipient Failed status is a failed send (HTTP 201)", async () => {
  await withProviders(
    { AFRICASTALKING_USERNAME: "sandbox", AFRICASTALKING_API_KEY: "at-key" },
    () => response(201, { SMSMessageData: { Recipients: [{ status: "Failed" }] } }),
    async (notify) => {
      const result = await notify.sendSms({ to: "677124408", message: "hi" });
      assert.equal(result.ok, false);
      assert.match(result.error, /failed/);
    },
  );
});

// ---------------------------------------------------------------------------
// Brevo + Resend (email)
// ---------------------------------------------------------------------------

test("Brevo: live email posts the api-key header and the verified sender", async () => {
  await withProviders(
    {
      BREVO_API_KEY: "xkeysib-test",
      BREVO_SENDER_EMAIL: "clinic@samba.health",
      BREVO_SENDER_NAME: "Samba Health",
    },
    () => response(201, { messageId: "<abc@brevo>" }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().email, "brevo");
      const { subject, text } = notify.buildOtpEmail({ purpose: "verify_email", code: "654321" });
      const result = await notify.sendEmail({ to: "amina@samba.health", subject, text });

      assert.equal(result.ok, true);
      assert.equal(result.provider, "brevo");
      assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
      assert.equal(calls[0].headers["api-key"], "xkeysib-test");
      assert.equal(calls[0].headers["Content-Type"], "application/json");

      const body = JSON.parse(calls[0].body);
      assert.deepEqual(body.sender, { email: "clinic@samba.health", name: "Samba Health" });
      assert.deepEqual(body.to, [{ email: "amina@samba.health" }]);
      assert.match(body.textContent, /654321/);
      assert.match(body.subject, /654321/);
    },
  );
});

test("Brevo: an invalid key surfaces the provider message", async () => {
  await withProviders(
    { BREVO_API_KEY: "bad", BREVO_SENDER_EMAIL: "clinic@samba.health" },
    () => response(401, { message: "Key not found" }),
    async (notify) => {
      const result = await notify.sendEmail({ to: "a@b.co", subject: "s", text: "b" });
      assert.equal(result.ok, false);
      assert.equal(result.error, "Key not found");
    },
  );
});

test("Resend is used when only Resend credentials are present", async () => {
  await withProviders(
    { RESEND_API_KEY: "re_test", RESEND_FROM: "clinic@samba.health" },
    () => response(200, { id: "email_1" }),
    async (notify, calls) => {
      assert.equal(notify.providerStatus().email, "resend");
      const result = await notify.sendEmail({ to: "amina@samba.health", subject: "Code", text: "123456" });
      assert.equal(result.ok, true);
      assert.equal(result.provider, "resend");
      assert.equal(calls[0].url, "https://api.resend.com/emails");
      assert.equal(calls[0].headers.Authorization, "Bearer re_test");
      assert.deepEqual(JSON.parse(calls[0].body), {
        from: "clinic@samba.health",
        to: ["amina@samba.health"],
        subject: "Code",
        text: "123456",
      });
    },
  );
});

// ---------------------------------------------------------------------------
// Deliver-time behaviour on the live branch
// ---------------------------------------------------------------------------

test("deliverOtpCode switches email -> phone when only SMS credentials exist", async () => {
  await withProviders(
    { TWILIO_ACCOUNT_SID: "AC_x", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1555" },
    () => response(201, { sid: "SM1" }),
    async (notify, calls) => {
      const result = await notify.deliverOtpCode({
        channel: "email",
        dest: "677124408",
        purpose: "login",
        code: "111111",
      });
      assert.equal(result.ok, true);
      assert.equal(result.channel, "phone");
      assert.equal(calls.length, 1);
      assert.match(form(calls[0].body).Body, /Samba Health/);
    },
  );
});

test("deliverOtpCode switches phone -> email when only email credentials exist", async () => {
  await withProviders(
    { BREVO_API_KEY: "xkeysib-live", BREVO_SENDER_EMAIL: "clinic@samba.health" },
    () => response(201, { messageId: "<abc@brevo>" }),
    async (notify, calls) => {
      const result = await notify.deliverOtpCode({
        channel: "phone",
        dest: "677124408",
        emailDest: "amina@samba.health",
        purpose: "login",
        code: "222222",
      });
      assert.equal(result.ok, true);
      assert.equal(result.channel, "email");
      assert.equal(result.maskedDest, "am***@samba.health");
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
      assert.deepEqual(JSON.parse(calls[0].body).to, [{ email: "amina@samba.health" }]);
    },
  );
});

test("a phone code with no SMS provider and no email on file fails instead of logging", async () => {
  await withProviders(
    { BREVO_API_KEY: "xkeysib-live", BREVO_SENDER_EMAIL: "clinic@samba.health" },
    () => response(201, { messageId: "<abc@brevo>" }),
    async (notify, calls) => {
      const result = await notify.deliverOtpCode({
        channel: "phone",
        dest: "677124408",
        purpose: "login",
        code: "333333",
      });
      assert.equal(result.ok, false);
      assert.match(result.error, /email address/i);
      assert.equal(calls.length, 0, "nothing is sent to the phone string as an email");
    },
  );
});

test("an invalid destination is rejected locally, without calling the provider", async () => {
  await withProviders(
    { TWILIO_ACCOUNT_SID: "AC_x", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1555" },
    () => response(201, { sid: "SM1" }),
    async (notify, calls) => {
      const result = await notify.sendSms({ to: "abc", message: "hi" });
      assert.equal(result.ok, false);
      assert.match(result.error, /not a valid E\.164/);
      assert.equal(calls.length, 0, "no request is made for an impossible destination");
    },
  );
});

test("the API key never appears in a result object or a masked log line", async () => {
  await withProviders(
    { BREVO_API_KEY: "xkeysib-super-secret", BREVO_SENDER_EMAIL: "clinic@samba.health" },
    () => response(401, { message: "Key not found" }),
    async (notify) => {
      const result = await notify.sendEmail({ to: "amina@samba.health", subject: "s", text: "b" });
      assert.ok(!JSON.stringify(result).includes("xkeysib-super-secret"));
      assert.equal(notify.maskDestination("email", "amina@samba.health"), "am***@samba.health");
    },
  );
});
