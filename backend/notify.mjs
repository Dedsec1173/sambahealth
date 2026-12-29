// Samba Health notifier: SMS + email delivery for OTP codes and care reminders
// (the renewal reminder in `access-reminders.mjs` uses the same providers).
//
// Provider selection is env-driven and provider-agnostic:
//   SMS   → eSMS Africa, Africa's Talking or Twilio
//   Email → Brevo (default) or Resend
//
// Cameroon note: Africa's Talking does not operate locally in Cameroon (it can
// only reach +237 as an international destination). eSMS Africa has direct MTN,
// Orange and Nexttel routes and a free test key, so it is the first choice when
// ESMS_API_KEY is set; Twilio remains the international fallback. See
// docs/sms-email-setup.md.
// When no credentials are configured the notifier runs in "log" mode and
// only prints the message (previous dev behaviour, preserved).
//
// Contract: exported functions NEVER throw. Every send returns
// { ok, provider, error?, detail? } so callers can decide how to respond.
// All outbound calls use fetch with a hard timeout (no SDK dependencies).

const NOTIFY_TIMEOUT_MS = Number(process.env.NOTIFY_TIMEOUT_MS || 10_000);

const BREVO_API_KEY = process.env.BREVO_API_KEY || "";
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "";
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || "Samba Health";
// Set this to the Sender ID registered in Brevo for the destination country
// (Cameroon: letters only, no spaces). Until it exists Brevo SMS stays unused.
const BREVO_SMS_SENDER = process.env.BREVO_SMS_SENDER || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM = process.env.RESEND_FROM || "";

const ESMS_API_KEY = process.env.ESMS_API_KEY || "";
const ESMS_SENDER_ID = process.env.ESMS_SENDER_ID || "";
const AT_USERNAME = process.env.AFRICASTALKING_USERNAME || "";
const AT_API_KEY = process.env.AFRICASTALKING_API_KEY || "";
const AT_SENDER_ID = process.env.AFRICASTALKING_SENDER_ID || "";
const TWILIO_SID = process.env.TWILIO_ACCOUNT_SID || "";
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || "";
const TWILIO_FROM = process.env.TWILIO_FROM || "";

// Default country code used to build E.164 numbers from local digits
// (Samba stores Cameroon numbers without the country code).
const DEFAULT_COUNTRY_CODE = String(process.env.NOTIFY_DEFAULT_COUNTRY || "237").replace(/\D/g, "");

const PURPOSE_LABELS = {
  login: "sign-in",
  reset: "PIN reset",
  verify_phone: "phone verification",
  verify_email: "email verification",
};

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in backend/notify.test.mjs)
// ---------------------------------------------------------------------------

/** Build an E.164 number from the digits the app stores (no country code). */
export function toE164(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith(DEFAULT_COUNTRY_CODE) && digits.length > 9) {
    return `+${digits}`;
  }
  return `+${DEFAULT_COUNTRY_CODE}${digits}`;
}

/** Mask a destination for API responses and logs. */
export function maskDestination(channel, dest) {
  const value = String(dest || "");
  if (channel === "email") {
    const [user, domain] = value.split("@");
    if (!domain) return "***";
    const safeUser = user.length <= 2 ? `${user[0] || "*"}*` : `${user.slice(0, 2)}***`;
    return `${safeUser}@${domain}`;
  }
  if (value.length < 4) return "***";
  return `***${value.slice(-4)}`;
}

/** Plain-text body for an OTP message. Kept short enough for one SMS segment. */
export function buildOtpMessage({ purpose, code }) {
  const label = PURPOSE_LABELS[purpose] || "verification";
  return `Samba Health: your ${label} code is ${code}. It expires in 10 minutes. Never share this code.`;
}

export function buildOtpEmail({ purpose, code }) {
  const label = PURPOSE_LABELS[purpose] || "verification";
  const subject = `Samba Health code: ${code}`;
  const text =
    `Your Samba Health ${label} code is ${code}.\n\n` +
    `This code expires in 10 minutes and allows 5 attempts.\n` +
    `If you did not request it, ignore this email and your account stays safe.\n\n` +
    `Samba Health - I am because we are.`;
  return { subject, text };
}

function firstConfigured(pairs) {
  for (const [name, ready] of pairs) {
    if (ready()) return name;
  }
  return null;
}

const smsReady = {
  // First when configured: the same Brevo account already sends the OTP emails,
  // so a country with a registered Sender ID needs no second vendor.
  "brevo": () => Boolean(BREVO_API_KEY && BREVO_SMS_SENDER),
  "esms": () => Boolean(ESMS_API_KEY),
  "africastalking": () => Boolean(AT_USERNAME && AT_API_KEY),
  "twilio": () => Boolean(TWILIO_SID && TWILIO_AUTH_TOKEN && TWILIO_FROM),
};
const emailReady = {
  "brevo": () => Boolean(BREVO_API_KEY && BREVO_SENDER_EMAIL),
  "resend": () => Boolean(RESEND_API_KEY && RESEND_FROM),
};

/** Which SMS/email providers are configured right now (null = log mode). */
export function providerStatus() {
  return {
    sms: firstConfigured(Object.entries(smsReady)),
    email: firstConfigured(Object.entries(emailReady)),
  };
}

/**
 * Provider error bodies are not always strings: eSMS answers with an object such
 * as { code: "country_not_enabled", message: "..." }. Interpolating that gives
 * "[object Object]", which hides the one word that explains the failure.
 */
function detailText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

async function postJson(url, headers, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NOTIFY_TIMEOUT_MS);
  // Twilio and Africa's Talking take an application/x-www-form-urlencoded body
  // that the caller has already serialised. Stringifying that string again would
  // wrap it in quotes and turn the first parameter name into `"To` / `"username`,
  // so every live SMS would be rejected. Only real objects get JSON-encoded.
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: payload,
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      // "sender_not_approved: Sender ID 'SambaHealth' is not approved for Cameroon."
      // reads in a log and in an API response; raw JSON does not. Providers nest
      // the pair either at the top level or under "error", so read both.
      const nested = parsed?.error && typeof parsed.error === "object" ? parsed.error : null;
      const nestedMessage =
        detailText(nested?.message) || detailText(nested?.detail) || detailText(nested?.code);
      const rawCode = detailText(parsed?.code) || detailText(nested?.code);
      // A word like "sender_not_approved" explains the rejection; a number like
      // Twilio's 21608 is noise in front of an already clear sentence.
      const providerCode = /^[a-z][a-z0-9_]+$/i.test(rawCode) ? rawCode : "";
      const providerMessage =
        detailText(parsed?.message) ||
        detailText(nested?.message) ||
        nestedMessage ||
        detailText(parsed?.detail);
      const detail = (
        providerCode && providerMessage && !providerMessage.startsWith(providerCode)
          ? `${providerCode}: ${providerMessage}`
          : providerMessage || providerCode || detailText(parsed?.error) || text
      ).slice(0, 240);
      return { ok: false, status: response.status, detail };
    }
    return { ok: true, status: response.status, body: parsed };
  } catch (error) {
    const reason = error?.name === "AbortError" ? `timed out after ${NOTIFY_TIMEOUT_MS}ms` : error?.message;
    return { ok: false, status: 0, detail: reason };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Channel senders
// ---------------------------------------------------------------------------

async function sendViaBrevoSms({ toE164: to, message }) {
  const result = await postJson(
    "https://api.brevo.com/v3/transactionalSMS/sms",
    {
      "api-key": BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    {
      sender: BREVO_SMS_SENDER,
      recipient: to,
      content: message,
      type: "transactional",
    },
  );
  if (result.ok) return { ok: true, provider: "brevo" };
  return { ok: false, provider: "brevo", error: result.detail };
}

async function sendViaEsms({ toE164: to, message }) {
  const result = await postJson(
    "https://sms.esmsafrica.io/api/messages/send",
    {
      Authorization: `Bearer ${ESMS_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    {
      to,
      text: message,
      ...(ESMS_SENDER_ID ? { sender_id: ESMS_SENDER_ID } : {}),
    },
  );
  if (result.ok) {
    const status = String(result.body?.status || "").toLowerCase();
    const ok = !["failed", "rejected", "undelivered"].includes(status);
    return { ok, provider: "esms", error: ok ? undefined : `message status: ${status}` };
  }
  return { ok: false, provider: "esms", error: result.detail };
}

async function sendViaAfricastalking({ toE164: to, message }) {
  const params = new URLSearchParams({
    username: AT_USERNAME,
    to,
    message,
  });
  if (AT_SENDER_ID) params.set("from", AT_SENDER_ID);
  const host = AT_USERNAME === "sandbox" ? "api.sandbox.africastalking.com" : "api.africastalking.com";
  const result = await postJson(
    `https://${host}/version1/messaging`,
    {
      apiKey: AT_API_KEY,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    params.toString(),
  );
  // Africa's Talking returns HTTP 201 with per-recipient status in the body.
  if (result.ok && result.body?.SMSMessageData?.Recipients?.length) {
    const status = String(result.body.SMSMessageData.Recipients[0].status || "").toLowerCase();
    const ok = status !== "failed" && status !== "rejected";
    return { ok, provider: "africastalking", error: ok ? undefined : `recipients status: ${status}` };
  }
  if (result.ok) return { ok: true, provider: "africastalking" };
  return { ok: false, provider: "africastalking", error: result.detail };
}

async function sendViaTwilio({ toE164: to, message }) {
  const params = new URLSearchParams({ To: to, From: TWILIO_FROM, Body: message });
  const auth = Buffer.from(`${TWILIO_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const result = await postJson(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`,
    {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    params.toString(),
  );
  if (result.ok) return { ok: true, provider: "twilio" };
  return { ok: false, provider: "twilio", error: result.detail };
}

async function sendViaBrevo({ toEmail, subject, text }) {
  const result = await postJson(
    "https://api.brevo.com/v3/smtp/email",
    {
      "api-key": BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    {
      sender: { email: BREVO_SENDER_EMAIL, name: BREVO_SENDER_NAME },
      to: [{ email: toEmail }],
      subject,
      textContent: text,
    },
  );
  if (result.ok) return { ok: true, provider: "brevo" };
  return { ok: false, provider: "brevo", error: result.detail };
}

async function sendViaResend({ toEmail, subject, text }) {
  const result = await postJson(
    "https://api.resend.com/emails",
    {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    { from: RESEND_FROM, to: [toEmail], subject, text },
  );
  if (result.ok) return { ok: true, provider: "resend" };
  return { ok: false, provider: "resend", error: result.detail };
}

// ---------------------------------------------------------------------------
// Public send API
// ---------------------------------------------------------------------------

/**
 * Send an SMS. Returns { ok, provider, error? }; never throws.
 * Log mode (no provider configured) always reports ok with provider "log".
 */
export async function sendSms({ to, message }) {
  const provider = providerStatus().sms;
  const text = String(message || "").trim();
  if (!to || !text) return { ok: false, provider, error: "Missing destination or message." };
  // Validate the destination in every mode so log mode behaves like live mode.
  const toE164Value = toE164(to);
  if (!/^\+\d{8,15}$/.test(toE164Value)) {
    return { ok: false, provider, error: `Phone number "${maskDestination("phone", to)}" is not a valid E.164 destination.` };
  }
  if (!provider) {
    process.stdout.write(`[NOTIFY:sms] (log mode) to=${maskDestination("phone", toE164Value)} text=${text}\n`);
    return { ok: true, provider: "log" };
  }
  const payload = { toE164: toE164Value, message: text };
  if (provider === "brevo") return sendViaBrevoSms(payload);
  if (provider === "esms") return sendViaEsms(payload);
  if (provider === "africastalking") return sendViaAfricastalking(payload);
  return sendViaTwilio(payload);
}

/**
 * Send an email. Returns { ok, provider, error? }; never throws.
 * Log mode (no provider configured) always reports ok with provider "log".
 */
export async function sendEmail({ to, subject, text }) {
  const provider = providerStatus().email;
  const title = String(subject || "").trim();
  const body = String(text || "").trim();
  if (!to || !title || !body) return { ok: false, provider, error: "Missing destination, subject or body." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, provider, error: "Destination email is not valid." };
  }
  if (!provider) {
    process.stdout.write(`[NOTIFY:email] (log mode) to=${maskDestination("email", to)} subject=${title}\n`);
    return { ok: true, provider: "log" };
  }
  const payload = { toEmail: to, subject: title, text: body };
  return provider === "brevo" ? sendViaBrevo(payload) : sendViaResend(payload);
}

/**
 * Deliver an OTP over the requested channel, switching automatically when the
 * channel is "phone" but no SMS provider is configured while an email provider is.
 * Returns { ok, provider, channel, dest, maskedDest, error? }.
 */
export async function deliverOtpCode({ channel, dest, purpose, code, emailDest }) {
  const status = providerStatus();
  let effectiveChannel = channel === "email" ? "email" : "phone";
  let effectiveDest = dest;
  const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
  // If the wanted channel has no provider but the other one does, switch.
  // Email needs an email address: switching the channel but keeping the phone
  // string would make Brevo reject the send, and refusing is safer than
  // falling through to log mode with a live provider configured.
  if (effectiveChannel === "phone" && !status.sms && status.email) {
    const fallback = isEmail(emailDest) ? emailDest : isEmail(dest) ? dest : "";
    if (!fallback) {
      return {
        ok: false,
        provider: status.email,
        channel: "phone",
        dest,
        maskedDest: maskDestination("phone", dest),
        error: "No email address is on file for this account.",
      };
    }
    effectiveChannel = "email";
    effectiveDest = fallback;
  }
  if (effectiveChannel === "email" && !status.email && status.sms) {
    effectiveChannel = "phone";
    effectiveDest = dest;
  }

  let result;
  let smsFailure = null;
  if (effectiveChannel === "email") {
    const { subject, text } = buildOtpEmail({ purpose, code });
    result = await sendEmail({ to: effectiveDest, subject, text });
  } else {
    result = await sendSms({ to: effectiveDest, message: buildOtpMessage({ purpose, code }) });
    // A dead SMS route (country switched off, no credit, unapproved sender) is an
    // account setting that takes hours of dashboard work to fix. The person
    // signing in should still get in, so fall back to the email already on file
    // and report why the SMS leg failed.
    if (!result.ok && status.email && isEmail(emailDest)) {
      smsFailure = { provider: result.provider || status.sms || "sms", error: result.error };
      const { subject, text } = buildOtpEmail({ purpose, code });
      const fallback = await sendEmail({ to: emailDest, subject, text });
      if (fallback.ok) {
        effectiveChannel = "email";
        effectiveDest = emailDest;
        result = fallback;
      } else {
        result = {
          ok: false,
          provider: fallback.provider || status.email,
          error: `${smsFailure.provider}: ${smsFailure.error || "failed"} | email: ${fallback.error || "failed"}`,
        };
      }
    }
  }
  return {
    ok: Boolean(result.ok),
    provider: result.provider || "log",
    channel: effectiveChannel,
    dest: effectiveDest,
    maskedDest: maskDestination(effectiveChannel, effectiveDest),
    error: result.error,
    ...(smsFailure
      ? { smsError: smsFailure.error || "SMS delivery failed", smsProvider: smsFailure.provider }
      : {}),
  };
}
