/**
 * P1-15: /health must be a minimal public liveness probe, readiness must expose
 * only a boolean, and diagnostics must require HEALTH_TOKEN.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 9814;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = "health-probe-token";
const BACKEND_DIR = new URL(".", import.meta.url);
const TMP = mkdtempSync(join(tmpdir(), "samba-health-"));

let child = null;

function startServer() {
  return spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "development",
      STORE_PATH: join(TMP, "store.json"),
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "false",
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      MONGODB_URI: "",
      HEALTH_TOKEN: TOKEN,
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

async function get(path, token) {
  const res = await fetch(`${BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

before(async () => {
  child = startServer();
  child.stdout.on("data", () => {});
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForHealth();
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  rmSync(TMP, { recursive: true, force: true });
});

test("public /health returns only liveness and the service name", async () => {
  const { status, json } = await get("/health");
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, service: "samba-health-api" });
  assert.equal("wallets" in json, false);
  assert.equal("store" in json, false);
  assert.equal("ai" in json, false);
  assert.equal("webRoot" in json, false);
});

test("readiness exposes only a boolean", async () => {
  const { status, json } = await get("/health/ready");
  assert.equal(status, 200);
  assert.deepEqual(json, { ready: true });
});

test("/health/details is hidden without a token", async () => {
  const { status, json } = await get("/health/details");
  assert.equal(status, 404);
  assert.deepEqual(json, { error: "Not found." });
});

test("/health/details rejects the wrong token", async () => {
  const { status } = await get("/health/details", "wrong-token");
  assert.equal(status, 404);
});

test("/openapi.json is public and returns an OpenAPI 3.1 contract", async () => {
  const { status, json } = await get("/openapi.json");
  assert.equal(status, 200);
  assert.equal(json.openapi, "3.1.0");
  assert.ok(json.paths["/v1/wallet"]);
  assert.ok(json.components.securitySchemes.patientAuth);
});

test("/health/details returns diagnostics to the token holder", async () => {
  const { status, json } = await get("/health/details", TOKEN);
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.service, "samba-health-api");
  assert.equal(json.store.mode, "json");
  assert.equal(typeof json.wallets, "number");
  assert.ok(json.ai && typeof json.ai.configured === "boolean");
  assert.equal(typeof json.metrics.requests, "number");
  assert.equal(typeof json.metrics.byStatus["200"], "number");
  assert.equal(typeof json.metrics.byRoute["/health/details"], "number");
  assert.equal(typeof json.metrics.latency.p95Ms, "number");
});
