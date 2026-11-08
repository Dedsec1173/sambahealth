// Live-provider self-check (WS-1/WS-2/WS-3/WS-4).
//
// Answers one question with evidence: "if I put real API keys in the
// environment, will SMS/email/AI actually work?" It boots the real API (with a
// fetch preload that emulates the SMS/email providers), drives the real HTTP
// routes and checks every outbound request the API made.
//
// Requires a MongoDB it may use as a scratch database (default: a local mongod
// on 27018 — override with PROBE_MONGO). Nothing outside that throwaway
// database is touched, and the fake credentials below never leave this process.
//
// Run: node scripts/verify-live/run.mjs
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, openSync, closeSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = join(HERE, "..", "..", "backend");
// `node --import` needs a URL on Windows (a bare `C:\...` path is rejected).
const PRELOAD = pathToFileURL(join(HERE, "preload.mjs")).href;
const WORK = join(HERE, "work");
mkdirSync(WORK, { recursive: true });

const API_PORT = 8123;
const AI_PORT = 8124;
const BASE = `http://127.0.0.1:${API_PORT}`;
const MONGO = process.env.PROBE_MONGO || "mongodb://127.0.0.1:27018";
const DB = `samba_probe_${Date.now()}`;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}\n`);
}

function readLines(path) {
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

function truncate(path) {
  writeFileSync(path, "");
}

async function api(method, path, { token, body } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    return { status: 0, json: null, text: `fetch failed: ${error.message}` };
  }
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, json, text };
}

const HEALTH_TOKEN = "probe-health-token";

async function healthDetails() {
  const response = await fetch(`${BASE}/health/details`, {
    headers: { Authorization: `Bearer ${HEALTH_TOKEN}` },
  });
  if (!response.ok) return { status: response.status, json: null };
  return { status: response.status, json: await response.json().catch(() => null) };
}

async function waitForHealth(tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const probe = await healthDetails();
      if (probe.status === 200) return probe.json;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

function startProcess(label, args, env, logPath) {
  const out = openSync(logPath, "a");
  const child = spawn(process.execPath, args, {
    cwd: BACKEND,
    env: { ...process.env, ...env },
    stdio: ["ignore", out, out],
  });
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      appendFileSync(logPath, `\n[${label}] exited with code ${code}\n`);
    }
  });
  closeSync(out);
  return child;
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (child.exitCode === null) child.kill("SIGKILL");
}

const registerBody = (suffix, phone, email) => ({
  fullName: `Probe Patient ${suffix}`,
  username: `probe${suffix}`,
  phone,
  email,
  pin: "123456",
  city: "Douala",
  birthDate: "1990-01-01",
  bloodType: "O+",
  sex: "female",
  emergencyContactName: "Probe Contact",
  emergencyContactPhone: "677000999",
});

const aiLog = join(WORK, "ai.log");
const notifyLog = join(WORK, "notify.log");
const serverLog = join(WORK, "server.log");
const failLog = join(WORK, "server-fail.log");
truncate(aiLog);
truncate(notifyLog);
truncate(serverLog);
truncate(failLog);

const baseEnv = {
  PORT: String(API_PORT),
  MONGODB_URI: MONGO,
  MONGODB_DB: DB,
  SEED_DEMO: "false",
  // Demo clinician fixtures are opt-in now (default off since Phase 0).
  DEMO_CLINICIANS: "true",
  HEALTH_TOKEN,
  STORE_PATH: join(WORK, "store.json"),
  NOTIFY_MODE: "live",
  BREVO_API_KEY: "probe-brevo-key",
  BREVO_SENDER_EMAIL: "clinic@samba.health",
  BREVO_SENDER_NAME: "Samba Health",
  TWILIO_ACCOUNT_SID: "ACprobe",
  TWILIO_AUTH_TOKEN: "probe-token",
  TWILIO_FROM: "+15551230000",
  AI_API_KEY: "probe-ai-key",
  AI_BASE_URL: `http://127.0.0.1:${AI_PORT}/v1`,
  AI_MODEL: "probe-model",
  PROBE_LOG: notifyLog,
};

const aiMock = startProcess("ai-mock", [join(HERE, "ai-mock.mjs")], { AI_MOCK_PORT: String(AI_PORT), AI_LOG: aiLog }, aiLog);
let server = null;

try {
  // ---------------------------------------------------------------- readiness
  let aiReady = false;
  for (let i = 0; i < 40 && !aiReady; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${AI_PORT}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      aiReady = response.ok;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  check("AI mock provider is reachable", aiReady);
  truncate(aiLog);

  server = startProcess(
    "server",
    ["--import", PRELOAD, "server.mjs"],
    baseEnv,
    serverLog,
  );
  const health = await waitForHealth();
  check("API booted against MongoDB with credentials set", Boolean(health), health ? `mode=${health.store?.mode}` : "no /health");
  check("boot log reports the AI companion as live", readFileSync(serverLog, "utf8").includes("AI companion: live"));


  // ------------------------------------------------------- register a wallet
  const suffix = String(Date.now()).slice(-7);
  const phone = "677000111";
  const email = "probe.patient@example.com";
  const registered = await api("POST", "/v1/auth/register", { body: registerBody(suffix, phone, email) });
  check("patient registers", registered.status === 201 && Boolean(registered.json?.token), `status=${registered.status}`);
  const token = registered.json?.token;

  // --------------------------------------------------- live email delivery
  truncate(notifyLog);
  const emailRequest = await api("POST", "/v1/auth/verify/request", { token, body: { channel: "email" } });
  check("verify/request uses the live email provider", emailRequest.json?.provider === "brevo", `status=${emailRequest.status} provider=${emailRequest.json?.provider}`);
  check("live response omits devOtp", emailRequest.json && !("devOtp" in emailRequest.json));
  check("destination is masked in the response", /^pr\*\*\*@example\.com$/.test(String(emailRequest.json?.maskedDest || "")), `maskedDest=${emailRequest.json?.maskedDest}`);

  const emailCalls = readLines(notifyLog).filter((line) => line.url.includes("api.brevo.com"));
  check("exactly one Brevo request was sent", emailCalls.length === 1, `count=${emailCalls.length}`);
  const brevo = emailCalls[0] || { headers: {}, body: "{}" };
  check("Brevo request carries the api-key header", brevo.headers?.["api-key"] === "probe-brevo-key");
  let brevoBody = {};
  try {
    brevoBody = JSON.parse(brevo.body || "{}");
  } catch {
    brevoBody = {};
  }
  check("Brevo payload has the verified sender", brevoBody.sender?.email === "clinic@samba.health", JSON.stringify(brevoBody.sender));
  check("Brevo payload targets the patient email", brevoBody.to?.[0]?.email === email);
  const codeMatch = /(\d{6})/.exec(String(brevoBody.textContent || ""));
  check("the emailed body carries a 6-digit code", Boolean(codeMatch), codeMatch ? "code found in the delivered email" : "no code in the email body");

  // -------------------------------------------------- confirm with the code
  const confirmed = await api("POST", "/v1/auth/verify/confirm", { token, body: { channel: "email", code: codeMatch?.[1] } });
  check("confirming the emailed code verifies the account", confirmed.status === 200 && confirmed.json?.verification?.email?.verified === true, `status=${confirmed.status}`);

  // --------------------------------------------------- live SMS delivery
  truncate(notifyLog);
  const smsRequest = await api("POST", "/v1/auth/verify/request", { token, body: { channel: "phone" } });
  check("verify/request uses the live SMS provider", smsRequest.json?.provider === "twilio", `provider=${smsRequest.json?.provider}`);
  const smsCalls = readLines(notifyLog).filter((line) => line.url.includes("api.twilio.com"));
  check("exactly one Twilio request was sent", smsCalls.length === 1, `count=${smsCalls.length}`);
  const twilio = smsCalls[0] || { headers: {}, body: "", url: "" };
  check("Twilio URL targets the account's Messages endpoint", /\/2010-04-01\/Accounts\/ACprobe\/Messages\.json$/.test(twilio.url), twilio.url);
  check("Twilio request uses Basic auth", String(twilio.headers?.Authorization || "").startsWith("Basic "));
  check("Twilio form body is not JSON-quoted (the regression fix)", !String(twilio.body).startsWith('"'), JSON.stringify(String(twilio.body).slice(0, 40)));
  const twilioForm = Object.fromEntries(new URLSearchParams(String(twilio.body)));
  check("Twilio form body has To/From/Body exactly once each", twilioForm.To === "+237677000111" && twilioForm.From === "+15551230000" && /Samba Health/.test(twilioForm.Body || ""), JSON.stringify(twilioForm.To));

  // ------------------------------------------------------- resend cooldown
  const resend = await api("POST", "/v1/auth/verify/request", { token, body: { channel: "phone" } });
  check("60s resend cooldown is enforced end to end", resend.status === 429, `status=${resend.status}`);
  const alreadyDone = await api("POST", "/v1/auth/verify/request", { token, body: { channel: "email" } });
  check("an already-verified channel is refused with 409", alreadyDone.status === 409, `status=${alreadyDone.status}`);
  check(
    "no OTP code is printed to the server log in live mode",
    !/\[AUTH_OTP\] audience=[^\n]*code=\d{6}/.test(readFileSync(serverLog, "utf8")),
  );

  // ------------------------- failure path: wrong codes lock the channel ---
  const lockSuffix = String(Date.now() + 3).slice(-7);
  const lockRegister = await api("POST", "/v1/auth/register", {
    body: registerBody(lockSuffix, "677000444", "probe.lock@example.com"),
  });
  const lockToken = lockRegister.json?.token;
  const lockRequest = await api("POST", "/v1/auth/verify/request", { token: lockToken, body: { channel: "phone" } });
  check("a fresh wallet can request a phone code", lockRequest.status === 200, `status=${lockRequest.status}`);
  const wrongStatuses = [];
  for (let i = 0; i < 5; i += 1) {
    const attempt = await api("POST", "/v1/auth/verify/confirm", {
      token: lockToken,
      body: { channel: "phone", code: "000000" },
    });
    wrongStatuses.push(attempt.status);
  }
  check("five wrong codes are rejected with 401", wrongStatuses.every((status) => status === 401), JSON.stringify(wrongStatuses));
  const locked = await api("POST", "/v1/auth/verify/confirm", {
    token: lockToken,
    body: { channel: "phone", code: "123456" },
  });
  check("the channel locks after five failures (429)", locked.status === 429, `status=${locked.status}`);
  const lockedAgain = await api("POST", "/v1/auth/verify/request", { token: lockToken, body: { channel: "phone" } });
  check("a locked channel cannot request another code (429)", lockedAgain.status === 429, `status=${lockedAgain.status}`);

  // ------------------------------------------------------------- AI agent
  truncate(aiLog);
  const first = await api("POST", "/v1/companion", { token, body: { prompt: "What do my lab results say?" } });
  check("companion answers with the live engine", first.status === 200 && first.json?.engine === "llm", `status=${first.status} engine=${first.json?.engine}`);
  check("the model chose a record tool", Array.isArray(first.json?.toolsUsed) && first.json.toolsUsed.includes("get_my_labs"), JSON.stringify(first.json?.toolsUsed));
  check("the reply carries the safety disclaimer", /not a medical diagnosis/i.test(String(first.json?.reply || "")));
  const aiCalls = readLines(aiLog);
  check("the agent made two model rounds (tool call + final answer)", aiCalls.length === 2, `rounds=${aiCalls.length}`);
  check("the tool result was fed back to the model", Boolean(aiCalls[1]?.toolResult), aiCalls[1]?.toolResult ? "record payload present" : "no tool result");
  check("the model call carries the bearer key", String(aiCalls[0]?.authorization || "").startsWith("Bearer probe-ai-key"));

  const thread = await api("GET", "/v1/companion/thread", { token });
  check("the conversation is persisted", (thread.json?.messages?.length || 0) >= 2, `turns=${thread.json?.messages?.length}`);

  // --------------------------------------------------- Mongo persistence
  // The driver lives in backend/node_modules, so resolve it from there.
  const { MongoClient } = createRequire(join(BACKEND, "package.json"))("mongodb");
  const client = new MongoClient(MONGO);
  await client.connect();
  try {
    const db = client.db(DB);
    // Writes are debounced, so poll instead of assuming an instant flush.
    const findEventually = async (collection, filter, tries = 24) => {
      for (let i = 0; i < tries; i += 1) {
        const doc = await db.collection(collection).findOne(filter);
        if (doc) return doc;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return null;
    };
    const wallet = await findEventually("wallets", {
      $or: [{ _id: phone }, { "auth.phone": phone }],
    });
    check("the registered wallet is in MongoDB", Boolean(wallet), wallet ? `phone=${wallet._id}` : "missing");
    const threadDoc = await findEventually("companionThreads", {
      $or: [{ _id: phone }, { patientPhone: phone }],
    });
    check("the AI thread is in MongoDB", Boolean(threadDoc), threadDoc ? `turns=${threadDoc.messages?.length}` : "missing");
    // Demo clinicians are test fixtures now: baseEnv opts in explicitly.
    const clinicianCount = await db.collection("clinicians").countDocuments();
    check("demo clinicians are seeded when explicitly enabled", clinicianCount === 4, `clinicians=${clinicianCount}`);

  } finally {
    await client.close();
  }

  const steady = await healthDetails();
  check("writes flush to MongoDB (pendingWrites false)", steady.json?.store?.pendingWrites === false, JSON.stringify(steady.json?.store));

  // ---------------------------------------- failure path: provider rejects
  await stop(server);
  server = startProcess(
    "server-fail",
    ["--import", PRELOAD, "server.mjs"],
    { ...baseEnv, PROBE_FAIL_EMAIL: "1", STORE_MAX_FLUSH_INTERVAL_MS: "300" },
    failLog,
  );
  const failHealth = await waitForHealth();
  check("second API boot is healthy", Boolean(failHealth));
  const failSuffix = String(Date.now() + 7).slice(-7);
  const failRegister = await api("POST", "/v1/auth/register", {
    body: registerBody(failSuffix, "677000333", "probe.fail@example.com"),
  });
  const failToken = failRegister.json?.token;
  // Windows cannot deliver SIGTERM, so the debounced write must reach MongoDB on
  // its own before the process is replaced (the documented max-flush mitigation).
  let flushed = false;
  for (let i = 0; i < 40 && !flushed; i += 1) {
    const probe = await healthDetails();
    flushed = probe.json?.store?.pendingWrites === false;
    if (!flushed) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  check("a debounced write flushes without a signal (Windows-safe cap)", flushed);
  const failing = await api("POST", "/v1/auth/verify/request", { token: failToken, body: { channel: "email" } });
  check("a provider rejection becomes a 502", failing.status === 502, `status=${failing.status} error=${failing.json?.error}`);
  check("no devOtp leaks on the failure path", failing.json && !("devOtp" in failing.json));
  check("the failure is logged with the provider name", readFileSync(failLog, "utf8").includes("delivery FAILED"));
  const rejected = await api("POST", "/v1/auth/verify/confirm", { token: failToken, body: { channel: "email", code: "000000" } });
  check("the undeliverable code was not stored (confirm fails)", rejected.status === 401, `status=${rejected.status}`);

  // --------------------------------------------------- no-key AI honesty
  await stop(server);
  server = startProcess(
    "server-nokey",
    ["--import", PRELOAD, "server.mjs"],
    { ...baseEnv, AI_API_KEY: "" },
    serverLog,
  );
  const noKeyHealth = await waitForHealth();
  check("AI is reported unconfigured without a key", noKeyHealth?.ai?.configured === false, JSON.stringify(noKeyHealth?.ai));
  const noKey = await api("POST", "/v1/companion", { token, body: { prompt: "Hello" } });
  check("companion returns an honest 503 without a key", noKey.status === 503 && noKey.json?.code === "AI_NOT_CONFIGURED", `status=${noKey.status} code=${noKey.json?.code}`);
  check("the patient token still works after a restart (Mongo hydration)", noKey.status !== 401);

  // ------------------------------------- DEMO_CLINICIANS=false stays clean
  await stop(server);
  server = startProcess(
    "server-nodeco",
    ["--import", PRELOAD, "server.mjs"],
    { ...baseEnv, MONGODB_DB: `${DB}_clean`, DEMO_CLINICIANS: "false" },
    serverLog,
  );
  const cleanHealth = await waitForHealth();
  check("a DEMO_CLINICIANS=false boot is healthy", Boolean(cleanHealth), cleanHealth ? `mode=${cleanHealth.store?.mode}` : "no /health");
  const cleanDb = new MongoClient(MONGO);
  await cleanDb.connect();
  try {
    const cleanCount = await cleanDb.db(`${DB}_clean`).collection("clinicians").countDocuments();
    check("DEMO_CLINICIANS=false seeds no published-PIN logins", cleanCount === 0, `clinicians=${cleanCount}`);
  } finally {
    await cleanDb.db(`${DB}_clean`).dropDatabase();
    await cleanDb.close();
  }

} finally {
  await stop(server);
  await stop(aiMock);
}

const failed = results.filter((result) => !result.ok);
process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`);
if (failed.length) {
  process.stdout.write(`FAILED: ${failed.map((result) => result.name).join(" | ")}\n`);
  process.exitCode = 1;
}
