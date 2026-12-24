import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "security-test-pepper-at-least-32-characters";
const PORT = 9815;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-security-"));
let child = null;
let childLog = "";

function legacy(pin) {
  return createHash("sha256").update(`${PEPPER}:${pin}`).digest("hex");
}

function seedLegacyStore() {
  writeFileSync(
    join(TMP, "store.json"),
    JSON.stringify({
      wallets: {},
      clinicians: {
        legacy: {
          id: "clin-legacy",
          username: "legacy",
          pinHash: legacy("123456"),
          token: "old-legacy-session-token",
          fullName: "Dr. Legacy",
          role: "doctor",
          facility: "Legacy Clinic",
        },
      },
      careLinks: [],
      messages: [],
      appointments: [],
      refillRequests: [],
      otps: {},
      billing: { accounts: [], payments: [], preferences: {} },
    }),
  );
}

function startServer(port, env = {}) {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      STORE_PATH: join(TMP, `store-${port}.json`),
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "true",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      ALLOWED_ORIGINS: "https://app.example",
      MAX_JSON_BYTES: "2048",
      MONGODB_URI: "",
      ...env,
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

async function waitFor(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child?.exitCode != null) throw new Error(`server exited early:\n${childLog}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start:\n${childLog}`);
}

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}

async function login(username, pin) {
  const res = await call("POST", "/v1/auth/provider", { body: { username, pin } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.ok(res.json.token);
  assert.ok(res.json.sessionExpiresAt);
  return res.json.token;
}

before(async () => {
  seedLegacyStore();
  child = startServer(PORT, { STORE_PATH: join(TMP, "store.json") });
  await waitFor(PORT);
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("public health is minimal and carries hardening headers", async () => {
  const res = await call("GET", "/health");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, service: "samba-health-api" });
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(res.headers.get("x-request-id"));
});

test("CORS reflects only the configured origin", async () => {
  const allowed = await call("OPTIONS", "/v1/auth/provider", {
    headers: { Origin: "https://app.example", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://app.example");
  assert.equal(allowed.headers.get("vary"), "Origin");

  const denied = await call("OPTIONS", "/v1/auth/provider", {
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("the boot migration hashes the old token and legacy PIN on first sign-in", async () => {
  const oldSession = await call("GET", "/v1/provider/me", { token: "old-legacy-session-token" });
  assert.equal(oldSession.status, 200, "the old session should be adopted as a hashed session");

  const signedIn = await call("POST", "/v1/auth/provider", {
    body: { username: "legacy", pin: "123456" },
  });
  assert.equal(signedIn.status, 200);

  const raw = JSON.parse(readFileSync(join(TMP, "store.json"), "utf8"));
  assert.match(raw.clinicians.legacy.pinHash, /^scrypt\$1\$/);
  assert.equal(raw.clinicians.legacy.token, undefined);
  assert.ok(Array.isArray(raw.sessions) && raw.sessions.length >= 1);
  assert.equal(raw.sessions.some((session) => session.tokenHash === "old-legacy-session-token"), false);
  assert.equal(JSON.stringify(raw).includes("old-legacy-session-token"), false);
});

test("a login returns a working session and logout revokes it", async () => {
  const token = await login("nkomo", "123456");
  const me = await call("GET", "/v1/provider/me", { token });
  assert.equal(me.status, 200);

  const out = await call("POST", "/v1/auth/logout", { token });
  assert.equal(out.status, 200);
  assert.equal(out.json.revoked, 1);

  const afterLogout = await call("GET", "/v1/provider/me", { token });
  assert.equal(afterLogout.status, 401);
});

test("revoke-all invalidates every session for the account", async () => {
  const first = await login("admin", "123456");
  const second = await login("admin", "123456");

  const revoked = await call("POST", "/v1/auth/sessions/revoke-all", { token: first });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.json.revoked, 2);

  assert.equal((await call("GET", "/v1/provider/me", { token: first })).status, 401);
  assert.equal((await call("GET", "/v1/provider/me", { token: second })).status, 401);
});

test("five wrong PINs lock the account with a Retry-After", async () => {
  for (let i = 0; i < 5; i += 1) {
    const res = await call("POST", "/v1/auth/provider", {
      body: { username: "deido", pin: "000000" },
    });
    assert.equal(res.status, 401);
  }
  const blocked = await call("POST", "/v1/auth/provider", {
    body: { username: "deido", pin: "123456" },
  });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.json.retryAfterSec >= 1);
  assert.ok(blocked.headers.get("retry-after"));
});

test("an oversized JSON body is rejected with 413", async () => {
  const res = await call("POST", "/v1/auth/provider", {
    body: { username: "nkomo", pin: "123456", padding: "x".repeat(4096) },
  });
  assert.equal(res.status, 413);
  assert.match(res.json.error, /too large/i);
});

test("malformed JSON is a 400, not a 500", async () => {
  const res = await call("POST", "/v1/auth/provider", { body: "{" });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /valid JSON/i);
});

test("a provider session expires", async () => {
  const port = 9816;
  const expiryChild = startServer(port, {
    STORE_PATH: join(TMP, "store-expiry.json"),
    PROVIDER_SESSION_HOURS: "0.0002", // 720 ms
  });
  try {
    const deadline = Date.now() + 15000;
    let up = false;
    while (Date.now() < deadline && !up) {
      if (expiryChild.exitCode != null) throw new Error(`expiry server exited:\n${childLog}`);
      try {
        up = (await fetch(`http://127.0.0.1:${port}/health`)).ok;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    assert.equal(up, true);

    const signedIn = await fetch(`http://127.0.0.1:${port}/v1/auth/provider`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "nkomo", pin: "123456" }),
    }).then((res) => res.json());
    assert.ok(signedIn.token);

    const before = await fetch(`http://127.0.0.1:${port}/v1/provider/me`, {
      headers: { Authorization: `Bearer ${signedIn.token}` },
    });
    assert.equal(before.status, 200);

    await new Promise((resolve) => setTimeout(resolve, 1000));
    const expired = await fetch(`http://127.0.0.1:${port}/v1/provider/me`, {
      headers: { Authorization: `Bearer ${signedIn.token}` },
    });
    assert.equal(expired.status, 401);
  } finally {
    if (expiryChild.exitCode == null) expiryChild.kill();
  }
});

test("five wrong patient PINs lock the wallet instead of falling back to a code", async () => {
  const identifier = "677124408"; // the seeded demo wallet
  for (let i = 0; i < 5; i += 1) {
    const res = await call("POST", "/v1/auth/patient", { body: { identifier, pin: "000000" } });
    assert.ok([401, 403].includes(res.status), `attempt ${i + 1}: ${res.status}`);
    assert.equal(res.json.token, undefined);
  }
  const blocked = await call("POST", "/v1/auth/patient", { body: { identifier, pin: "000000" } });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.json.retryAfterSec >= 1);
});
