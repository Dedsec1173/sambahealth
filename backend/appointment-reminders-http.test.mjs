import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "appointment-reminder-test-pepper-32-chars";
const PORT = 9819;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-reminders-"));
let child = null;
let childLog = "";
let patientToken = "";
let adminToken = "";
const PHONE = "677000998";

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(PORT),
      STORE_PATH: join(TMP, "store.json"),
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
    // not JSON
  }
  return { status: res.status, json, text };
}

before(async () => {
  child = startServer();
  await waitForServer();
  const registered = await call("POST", "/v1/auth/register", {
    body: {
      fullName: "Reminder Test Patient",
      username: "remindertest",
      phone: PHONE,
      email: "remindertest@example.com",
      pin: "246810",
      city: "Douala",
      birthDate: "1990-01-01",
      bloodType: "O+",
      sex: "female",
      emergencyContactName: "Test Contact",
      emergencyContactPhone: "677000111",
      language: "fr",
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  patientToken = registered.json.token;

  const admin = await call("POST", "/v1/auth/provider", {
    body: { username: "admin", pin: "123456" },
  });
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  adminToken = admin.json.token;
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("preferences default to reminders on and a quiet window", async () => {
  const res = await call("GET", "/v1/patient/notification-preferences", {
    token: patientToken,
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.deepEqual(res.json.preferences, {
    appointmentReminders: true,
    quietHours: { start: "21:00", end: "08:00" },
    timeZone: "Africa/Douala",
    reminderLeads: ["14d", "7d", "1d", "2h"],
  });

  const anonymous = await call("GET", "/v1/patient/notification-preferences");
  assert.equal(anonymous.status, 401);
});

test("a patient can change quiet hours and opt out, and bad input is rejected", async () => {
  const updated = await call("PUT", "/v1/patient/notification-preferences", {
    token: patientToken,
    body: { quietStart: "22:00", quietEnd: "07:00", appointmentReminders: false },
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.deepEqual(updated.json.preferences.quietHours, { start: "22:00", end: "07:00" });
  assert.equal(updated.json.preferences.appointmentReminders, false);

  const invalid = await call("PUT", "/v1/patient/notification-preferences", {
    token: patientToken,
    body: { quietStart: "07:00", quietEnd: "07:00" },
  });
  assert.equal(invalid.status, 400, JSON.stringify(invalid.json));

  const stored = await call("GET", "/v1/patient/notification-preferences", {
    token: patientToken,
  });
  assert.deepEqual(stored.json.preferences.quietHours, { start: "22:00", end: "07:00" });
  assert.equal(stored.json.preferences.appointmentReminders, false);

  const backOn = await call("PUT", "/v1/patient/notification-preferences", {
    token: patientToken,
    body: { appointmentReminders: true },
  });
  assert.equal(backOn.json.preferences.appointmentReminders, true);
});

test("push devices register once per token and can be removed", async () => {
  const device = "device-token-1234567890";
  const first = await call("POST", "/v1/patient/push-tokens", {
    token: patientToken,
    body: { token: device, platform: "android" },
  });
  assert.equal(first.status, 201, JSON.stringify(first.json));

  const second = await call("POST", "/v1/patient/push-tokens", {
    token: patientToken,
    body: { token: device, platform: "ios" },
  });
  assert.equal(second.status, 201, JSON.stringify(second.json));
  assert.equal(second.json.token.platform, "ios");

  const listed = await call("GET", "/v1/patient/push-tokens", { token: patientToken });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  assert.equal(listed.json.tokens.length, 1);
  assert.equal(listed.json.tokens[0].token, device);

  const bad = await call("POST", "/v1/patient/push-tokens", {
    token: patientToken,
    body: { token: device, platform: "smart-fridge" },
  });
  assert.equal(bad.status, 400);

  const removed = await call("DELETE", "/v1/patient/push-tokens", {
    token: patientToken,
    body: { token: device },
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.equal(removed.json.removed, 1);
  const empty = await call("GET", "/v1/patient/push-tokens", { token: patientToken });
  assert.equal(empty.json.tokens.length, 0);
});

test("admin sweeps run on demand and are admin-only", async () => {
  const appointment = await call("POST", "/v1/admin/appointment-reminders/sweep", {
    token: adminToken,
  });
  assert.equal(appointment.status, 200, JSON.stringify(appointment.json));
  assert.equal(appointment.json.checked, 0);
  assert.equal(appointment.json.queued, 0);

  const media = await call("POST", "/v1/admin/media-erasures/sweep", {
    token: adminToken,
  });
  assert.equal(media.status, 200, JSON.stringify(media.json));
  assert.equal(media.json.attempted, 0);
  assert.equal(media.json.pending, 0);

  const patient = await call("POST", "/v1/admin/appointment-reminders/sweep", {
    token: patientToken,
  });
  assert.equal(patient.status, 401);
});
