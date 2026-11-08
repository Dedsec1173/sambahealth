import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "patient-rights-test-pepper-at-least-32-characters";
const PORT = 9818;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-rights-"));
const STORE_PATH = join(TMP, "store.json");
let child = null;
let childLog = "";
let patientToken = "";
let adminToken = "";
const PHONE = "677000999";
const PATIENT_NAME = "Rights Test Patient";
const AVATAR_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(PORT),
      STORE_PATH,
      SAMBA_MEDIA_ROOT: join(TMP, "media"),
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "true",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      OUTBOX_INTERVAL_MS: "0",
      RETENTION_SWEEP_MINUTES: "0",
      RETENTION_INACTIVE_DAYS: "0.000001",
      APPOINTMENT_REMINDER_MINUTES: "0",
      MEDIA_ERASURE_SWEEP_MINUTES: "0",
      MONGODB_URI: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout.on("data", (chunk) => {
    childLog += String(chunk);
  });
  proc.stderr.on("data", (chunk) => {
    childLog += String(chunk);
  });
  return proc;
}

async function waitForServer(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child?.exitCode != null) throw new Error(`server exited early:\n${childLog}`);
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start:\n${childLog}`);
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Downloads are not JSON.
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function registerPatient({ phone, username, fullName }) {
  const res = await call("POST", "/v1/auth/register", {
    body: {
      fullName,
      username,
      phone,
      email: `${username}@example.com`,
      pin: "246810",
      city: "Douala",
      birthDate: "1990-01-01",
      bloodType: "O+",
      sex: "female",
      emergencyContactName: "Test Contact",
      emergencyContactPhone: "677000111",
      language: "en",
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.ok(res.json.token);
  return res.json.token;
}

before(async () => {
  child = startServer();
  await waitForServer();
  patientToken = await registerPatient({
    phone: PHONE,
    username: "rightstest",
    fullName: PATIENT_NAME,
  });
  const admin = await call("POST", "/v1/auth/provider", {
    body: { username: "admin", pin: "123456" },
  });
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  adminToken = admin.json.token;
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("a patient can download JSON and text exports without credentials", async () => {
  const json = await call("GET", "/v1/patient/export", { token: patientToken });
  assert.equal(json.status, 200, json.text);
  assert.match(json.headers.get("content-disposition") || "", /samba-health-export-.*\.json/);
  assert.ok(json.json);
  assert.equal(json.json.schemaVersion, "samba.patient-export.v1");
  assert.equal(json.json.patient.fullName, PATIENT_NAME);
  assert.equal(json.json.audit.verification.ok, true);
  assert.ok(json.json.audit.chain.some((event) => event.category === "data-export"));
  assert.equal(JSON.stringify(json.json).includes("pinHash"), false);
  assert.equal(JSON.stringify(json.json).includes("token"), false);

  const text = await call("GET", "/v1/patient/export?format=text", { token: patientToken });
  assert.equal(text.status, 200, text.text);
  assert.match(text.headers.get("content-disposition") || "", /\.txt/);
  assert.match(text.text, /Samba Health — patient data export/);
  assert.match(text.text, new RegExp(PATIENT_NAME));
});

test("the patient can read and verify their audit chain", async () => {
  const res = await call("GET", "/v1/patient/audit", { token: patientToken });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.verification.ok, true);
  assert.ok(res.json.chain.length >= 2);
  assert.ok(res.json.chain.every((event) => event.hash && event.prevHash));
  assert.ok(res.json.chain.some((event) => event.category === "account-created" || event.category === "profile"));
  assert.ok(Array.isArray(res.json.logs));
});

test("a legal hold blocks deletion, then release allows a PIN-confirmed delete", async () => {
  const upload = await call("PUT", "/v1/patient/profile", {
    token: patientToken,
    body: { photoBase64: `data:image/png;base64,${AVATAR_PNG}` },
  });
  assert.equal(upload.status, 200, JSON.stringify(upload.json));
  assert.match(upload.json.patient.photoUrl, /avatars\/patient\/677000999\.png/);
  const mediaFile = join(TMP, "media", "avatars", "patient", `${PHONE}.png`);
  assert.equal(existsSync(mediaFile), true, "the avatar should be on disk before deletion");

  const pushToken = await call("POST", "/v1/patient/push-tokens", {
    token: patientToken,
    body: { token: "rights-device-token-123456", platform: "android" },
  });
  assert.equal(pushToken.status, 201, JSON.stringify(pushToken.json));

  const hold = await call("POST", "/v1/admin/legal-holds", {
    token: adminToken,
    body: { phone: PHONE, active: true, reason: "Court order" },
  });
  assert.equal(hold.status, 200, JSON.stringify(hold.json));
  assert.equal(hold.json.hold.active, true);

  const blocked = await call("DELETE", "/v1/patient/account", {
    token: patientToken,
    body: { confirm: "DELETE", pin: "246810" },
  });
  assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
  assert.equal(blocked.json.code, "LEGAL_HOLD");

  const released = await call("POST", "/v1/admin/legal-holds", {
    token: adminToken,
    body: { phone: PHONE, active: false },
  });
  assert.equal(released.status, 200, JSON.stringify(released.json));
  assert.equal(released.json.hold.active, false);

  const wrongPin = await call("DELETE", "/v1/patient/account", {
    token: patientToken,
    body: { confirm: "DELETE", pin: "000000" },
  });
  assert.equal(wrongPin.status, 401, JSON.stringify(wrongPin.json));

  const deleted = await call("DELETE", "/v1/patient/account", {
    token: patientToken,
    body: { confirm: "DELETE", pin: "246810" },
  });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(deleted.json.deleted, true);
  assert.ok(deleted.json.patientRef.startsWith("pr_"));
  assert.ok(deleted.json.auditEvents >= 3);
  assert.equal(deleted.json.media.erased, true);
  assert.equal(deleted.json.media.key, `avatars/patient/${PHONE}.png`);
  assert.equal(existsSync(mediaFile), false, "deletion must remove the avatar file");
  assert.equal(deleted.json.pushTokensRemoved, 1);

  const afterDelete = await call("GET", "/v1/patient/audit", { token: patientToken });
  assert.equal(afterDelete.status, 401);

  const raw = JSON.parse(readFileSync(STORE_PATH, "utf8"));
  assert.equal(raw.wallets[PHONE], undefined);
  assert.equal(JSON.stringify(raw.wallets).includes(PATIENT_NAME), false);
  assert.equal(JSON.stringify(raw.messages || []).includes(PHONE), false);
  assert.ok(raw.auditArchive[deleted.json.patientRef]);
  assert.ok(raw.auditArchive[deleted.json.patientRef].chains.length >= 1);
  const archive = raw.auditArchive[deleted.json.patientRef].chains[0].chain;
  assert.ok(archive.some((event) => event.category === "account-deleted"));
  assert.equal(JSON.stringify(archive).includes(PATIENT_NAME), false);

  const verify = await call("GET", "/v1/admin/audit/verify", { token: adminToken });
  assert.equal(verify.status, 200, JSON.stringify(verify.json));
  assert.equal(verify.json.ok, true);
  assert.ok(verify.json.archives >= 1);
});

test("the retention sweep removes an inactive wallet but keeps the audit archive", async () => {
  const secondPhone = "677000998";
  const secondToken = await registerPatient({
    phone: secondPhone,
    username: "rightstest2",
    fullName: "Retention Test Patient",
  });
  assert.ok(secondToken);
  // RETENTION_INACTIVE_DAYS is tiny in this test server; wait past it.
  await new Promise((resolve) => setTimeout(resolve, 300));

  const sweep = await call("POST", "/v1/admin/retention/sweep", {
    token: adminToken,
    body: { days: 0.000001 },
  });
  assert.equal(sweep.status, 200, JSON.stringify(sweep.json));
  assert.ok(sweep.json.deleted >= 1, JSON.stringify(sweep.json));

  const raw = JSON.parse(readFileSync(STORE_PATH, "utf8"));
  assert.equal(raw.wallets[secondPhone], undefined);
  assert.ok(Object.values(raw.auditArchive || {}).length >= 2);
});
