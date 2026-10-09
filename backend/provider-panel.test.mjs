/**
 * HTTP integration test for the WS-4 provider routes.
 *
 * `server.mjs` boots on import, so this test spawns it as a child process
 * against a throwaway JSON store and talks to it over HTTP. It covers the
 * availability read/write pair, the overview aggregate, and the admin gate.
 */

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 9713;
const BASE = `http://127.0.0.1:${PORT}`;
const BACKEND_DIR = new URL(".", import.meta.url);
const TMP = mkdtempSync(join(tmpdir(), "samba-ws4-"));

let child = null;
let doctorToken = "";
let adminToken = "";

function startServer() {
  return spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      STORE_PATH: join(TMP, "store.json"),
      // Point the static roots somewhere empty so nothing is served from disk.
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      MONGODB_URI: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error("server process exited early");
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("server did not become healthy in time");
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function login(username, pin) {
  const res = await call("POST", "/v1/auth/provider", { body: { username, pin } });
  assert.equal(res.status, 200, `login ${username} failed: ${JSON.stringify(res.json)}`);
  assert.ok(res.json.token, "login should return a token");
  return res.json.token;
}

before(async () => {
  child = startServer();
  child.stdout.on("data", () => {});
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForHealth();
  doctorToken = await login("nkomo", "123456");
  adminToken = await login("admin", "123456");
});

after(async () => {
  if (child) {
    await new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill();
      setTimeout(resolve, 3000).unref?.();
    });
  }
  rmSync(TMP, { recursive: true, force: true });
});

test("provider routes require a clinician token", async () => {
  const overview = await call("GET", "/v1/provider/overview");
  assert.equal(overview.status, 401);
  const availability = await call("GET", "/v1/provider/availability");
  assert.equal(availability.status, 401);
});

test("GET /v1/provider/overview returns the aggregate shape", async () => {
  const res = await call("GET", "/v1/provider/overview", { token: doctorToken });
  assert.equal(res.status, 200);
  const overview = res.json.overview;
  assert.ok(overview, "overview block missing");
  assert.equal(overview.timezone, "Africa/Douala");
  assert.equal(typeof overview.doctor.fullName, "string");
  for (const key of [
    "linkedPatients",
    "todayAppointments",
    "pendingRequests",
    "pendingRefills",
    "unreadMessages",
  ]) {
    assert.equal(typeof overview.counts[key], "number", `counts.${key} should be a number`);
  }
  assert.ok(Array.isArray(overview.today));
  assert.ok(Array.isArray(overview.pendingRequests));
  assert.ok(Array.isArray(overview.recentThreads));
});

test("availability round-trips and honours an explicitly empty week", async () => {
  const initial = await call("GET", "/v1/provider/availability", { token: doctorToken });
  assert.equal(initial.status, 200);
  assert.ok(Array.isArray(initial.json.availability.weekly));
  assert.ok(initial.json.availability.weekly.length > 0, "seeded doctor has a default week");

  const custom = {
    slotMinutes: 20,
    weekly: [{ day: 2, start: "08:00", end: "11:00" }],
    timeOff: [{ from: "2026-12-24T00:00:00.000Z", to: "2026-12-26T00:00:00.000Z", reason: "holiday" }],
  };
  const saved = await call("PUT", "/v1/provider/availability", { token: doctorToken, body: custom });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.availability.slotMinutes, 20);

  const reread = await call("GET", "/v1/provider/availability", { token: doctorToken });
  assert.deepEqual(reread.json.availability.weekly, [{ day: 2, start: "08:00", end: "11:00" }]);
  assert.equal(reread.json.availability.timeOff.length, 1);
  assert.equal(reread.json.availability.timeOff[0].reason, "holiday");

  const cleared = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { slotMinutes: 30, weekly: [], timeOff: [] },
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.json.availability.weekly, []);
});

test("availability rejects malformed windows and time-off blocks", async () => {
  const badWindow = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { weekly: [{ day: 1, start: "12:00", end: "09:00" }] },
  });
  assert.equal(badWindow.status, 400);

  const badTimeOff = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { weekly: [], timeOff: [{ from: "2026-12-26T00:00:00.000Z", to: "2026-12-24T00:00:00.000Z" }] },
  });
  assert.equal(badTimeOff.status, 400);
});

test("GET /v1/admin/ops is admin-only and returns the ops snapshot", async () => {
  const denied = await call("GET", "/v1/admin/ops", { token: doctorToken });
  assert.equal(denied.status, 403);

  const res = await call("GET", "/v1/admin/ops", { token: adminToken });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.json.consents));
  assert.ok(Array.isArray(res.json.logs));
  assert.ok(Array.isArray(res.json.ledger.entries));
});

test("a pharmacist cannot publish doctor availability", async () => {
  const token = await login("deido", "123456");
  const res = await call("PUT", "/v1/provider/availability", {
    token,
    body: { weekly: [{ day: 1, start: "09:00", end: "10:00" }] },
  });
  assert.equal(res.status, 403);
});
