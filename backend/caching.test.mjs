import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "caching-test-pepper-at-least-32-characters";
const PORT = 9820;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-cache-"));
const STORE_PATH = join(TMP, "store.json");
const WEB_ROOT = join(TMP, "web");
const PHONE = "677000555";
let child = null;
let childLog = "";
let token = "";

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(PORT),
      STORE_PATH,
      SAMBA_WEB_ROOT: WEB_ROOT,
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "false",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      OUTBOX_INTERVAL_MS: "0",
      RETENTION_SWEEP_MINUTES: "0",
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

async function call(method, path, { auth, body, headers } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...(headers || {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Binary and empty bodies are expected in this suite.
  }
  return { status: res.status, json, text, headers: res.headers };
}

before(async () => {
  mkdirSync(WEB_ROOT, { recursive: true });
  writeFileSync(join(WEB_ROOT, "index.html"), "<!doctype html><title>Cache test</title>");
  writeFileSync(join(WEB_ROOT, "main.dart.js"), "console.log('cache test');");
  writeFileSync(join(WEB_ROOT, "favicon.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  child = startServer();
  await waitForServer();
  const registered = await call("POST", "/v1/auth/register", {
    body: {
      fullName: "Cache Test Patient",
      username: "cachetest",
      phone: PHONE,
      email: "cachetest@example.com",
      pin: "246810",
      city: "Douala",
      birthDate: "1990-01-01",
      bloodType: "O+",
      sex: "female",
      emergencyContactName: "Cache Contact",
      emergencyContactPhone: "677000111",
      language: "en",
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  token = registered.json.token;
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("the wallet snapshot carries a private ETag and revalidates with 304", async () => {
  const first = await call("GET", "/v1/wallet", { auth: token });
  assert.equal(first.status, 200, first.text);
  const etag = first.headers.get("etag");
  assert.match(etag, /^"[A-Za-z0-9_-]+"$/);
  assert.equal(first.headers.get("cache-control"), "private, no-cache");
  assert.equal(first.json.patient.fullName, "Cache Test Patient");

  const revalidated = await call("GET", "/v1/wallet", {
    auth: token,
    headers: { "If-None-Match": etag },
  });
  assert.equal(revalidated.status, 304);
  assert.equal(revalidated.text, "");
  assert.equal(revalidated.headers.get("etag"), etag);

  const weak = await call("GET", "/v1/wallet", {
    auth: token,
    headers: { "If-None-Match": `W/${etag}` },
  });
  assert.equal(weak.status, 304);

  const star = await call("GET", "/v1/wallet", {
    auth: token,
    headers: { "If-None-Match": "*" },
  });
  assert.equal(star.status, 304);
});

test("a write changes the ETag so the next read gets the new body", async () => {
  const before = await call("GET", "/v1/wallet", { auth: token });
  const beforeTag = before.headers.get("etag");

  const created = await call("POST", "/v1/consents", {
    auth: token,
    body: {
      providerName: "Cache Clinic",
      role: "Doctor",
      scope: "Record",
      days: 1,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));

  const stale = await call("GET", "/v1/wallet", {
    auth: token,
    headers: { "If-None-Match": beforeTag },
  });
  assert.equal(stale.status, 200);
  assert.notEqual(stale.headers.get("etag"), beforeTag);
  assert.equal(stale.json.consents.length, 1);
});

test("the wallet summary uses the same revalidation rules", async () => {
  const first = await call("GET", "/v1/wallet/summary", { auth: token });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.headers.get("cache-control"), "private, no-cache");
  const etag = first.headers.get("etag");
  assert.ok(etag);

  const revalidated = await call("GET", "/v1/wallet/summary", {
    auth: token,
    headers: { "If-None-Match": etag },
  });
  assert.equal(revalidated.status, 304);
  assert.equal(revalidated.text, "");
});

test("static assets send an ETag and answer If-None-Match with 304", async () => {
  const asset = await call("GET", "/favicon.png");
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get("cache-control"), /public, max-age=3600/);
  const etag = asset.headers.get("etag");
  assert.ok(etag);

  const revalidated = await call("GET", "/favicon.png", {
    headers: { "If-None-Match": etag },
  });
  assert.equal(revalidated.status, 304);
  assert.equal(revalidated.text, "");

  const versioned = await call("GET", "/main.dart.js?v=0123456789abcdef");
  assert.equal(versioned.status, 200);
  assert.match(versioned.headers.get("cache-control"), /public, max-age=31536000, immutable/);

  const entrypoint = await call("GET", "/main.dart.js");
  assert.equal(entrypoint.status, 200);
  assert.equal(entrypoint.headers.get("cache-control"), "no-cache");
  const entryTag = entrypoint.headers.get("etag");
  const entryRevalidated = await call("GET", "/main.dart.js", {
    headers: { "If-None-Match": entryTag },
  });
  assert.equal(entryRevalidated.status, 304);
});

test("PHI endpoints without an ETag stay no-store", async () => {
  const audit = await call("GET", "/v1/patient/audit", { auth: token });
  assert.equal(audit.status, 200, audit.text);
  assert.equal(audit.headers.get("cache-control"), "no-store");
  assert.equal(audit.headers.get("etag"), null);

  const missing = await call("GET", "/v1/wallet");
  assert.equal(missing.status, 401);
  assert.equal(missing.headers.get("cache-control"), "no-store");
});
