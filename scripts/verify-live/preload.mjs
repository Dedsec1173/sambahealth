// Probe-only preload (temporary, deleted after the run).
//
// Loaded with `node --import ./_probe/preload.mjs server.mjs` so the API process
// itself makes "real" outbound calls that we can observe. Provider hosts are
// emulated locally (no network, no credentials needed); every other host is
// passed through to the real fetch, so the AI mock server on 127.0.0.1 is still
// reached over a real socket.
import { appendFileSync } from "node:fs";

const REAL_FETCH = globalThis.fetch;
const LOG = process.env.PROBE_LOG || "";
const FAIL_EMAIL = process.env.PROBE_FAIL_EMAIL === "1";
const FAIL_SMS = process.env.PROBE_FAIL_SMS === "1";

const PROVIDER_RESPONSES = {
  "api.brevo.com": () =>
    FAIL_EMAIL
      ? { status: 401, body: { message: "Key not found" }, json: true }
      : { status: 201, body: { messageId: "<probe@brevo>" }, json: true },
  "api.resend.com": () =>
    FAIL_EMAIL
      ? { status: 403, body: { message: "Invalid API key" }, json: true }
      : { status: 200, body: { id: "probe-resend-id" }, json: true },
  "api.twilio.com": () =>
    FAIL_SMS
      ? { status: 401, body: { code: 20003, message: "Authenticate" }, json: true }
      : { status: 201, body: { sid: "SMprobe", status: "queued" }, json: true },
  "api.africastalking.com": () =>
    FAIL_SMS
      ? { status: 401, body: { message: "Invalid API key" }, json: true }
      : {
          status: 201,
          body: { SMSMessageData: { Recipients: [{ status: "Success", number: "+237677000111" }] } },
          json: true,
        },
};

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    host = "";
  }

  const record = {
    url,
    method: init.method || "GET",
    headers: init.headers || {},
    body: typeof init.body === "string" ? init.body : null,
    at: new Date().toISOString(),
  };

  const emulate = PROVIDER_RESPONSES[host];
  if (!emulate) {
    if (LOG) appendFileSync(LOG, `${JSON.stringify({ ...record, passthrough: true })}\n`);
    return REAL_FETCH(input, init);
  }

  const { status, body } = emulate();
  const text = JSON.stringify(body);
  if (LOG) appendFileSync(LOG, `${JSON.stringify({ ...record, passthrough: false, status })}\n`);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
};
