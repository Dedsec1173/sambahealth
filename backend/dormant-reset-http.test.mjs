import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "dormant-http-pepper-at-least-32-characters";
const PORT = 9821;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-dormant-"));
let child = null;
let childLog = "";

function legacy(pin) {
  return createHash("sha256").update(`${PEPPER}:${pin}`).digest("hex");
}

function seedStore() {
  writeFileSync(
    join(TMP, "store.json"),
    JSON.stringify({
      wallets: {},
      clinicians: {
        legacy: {
          id: "clin-legacy",
          username: "legacy",
          pinHash: legacy("123456"),
          pinResetRequired: true,
          fullName: "Dr. Legacy",
          role: "doctor",
          facility: "Legacy Clinic",
          phone: "677000500",
          email: "legacy@example.com",
        },
      },
      careLinks: [],
      messages: [],
      appointments: [],
      refillRequests: [],
      otps: {},
      sessions: [],
      billing: { accounts: [], payments: [], preferences: {} },
    }),
  );
}

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      STORE_PATH: join(TMP, "store.json"),
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      NODE_ENV: "test",
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "false",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      MONGODB_URI: "",
      REMINDER_SWEEP_MINUTES: "0",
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

async function call(method, path, { body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

before(async () => {
  seedStore();
  child = startServer();
  await waitFor(PORT);
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("a flagged legacy account cannot sign in until it resets its PIN", async () => {
  const blocked = await call("POST", "/v1/auth/provider", {
    body: { username: "legacy", pin: "123456" },
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.code, "PIN_RESET_REQUIRED");
  assert.equal(blocked.json.token, undefined);
});

test("the OTP reset clears the flag and issues a working session", async () => {
  const requested = await call("POST", "/v1/auth/otp/request", {
    body: { identifier: "legacy", audience: "provider", purpose: "reset" },
  });
  assert.equal(requested.status, 200, JSON.stringify(requested.json));
  assert.match(String(requested.json.devOtp || ""), /^\d{6}$/);

  const verified = await call("POST", "/v1/auth/otp/verify", {
    body: {
      identifier: "legacy",
      audience: "provider",
      purpose: "reset",
      code: requested.json.devOtp,
    },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.json));
  assert.ok(verified.json.resetTicket);

  const reset = await call("POST", "/v1/auth/pin/reset", {
    body: { resetTicket: verified.json.resetTicket, newPin: "654321" },
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.json));
  assert.ok(reset.json.token);

  const oldPin = await call("POST", "/v1/auth/provider", {
    body: { username: "legacy", pin: "123456" },
  });
  assert.equal(oldPin.status, 401);

  const newPin = await call("POST", "/v1/auth/provider", {
    body: { username: "legacy", pin: "654321" },
  });
  assert.equal(newPin.status, 200, JSON.stringify(newPin.json));
  assert.ok(newPin.json.token);

  const raw = JSON.parse(readFileSync(join(TMP, "store.json"), "utf8"));
  assert.equal("pinResetRequired" in raw.clinicians.legacy, false);
  assert.match(raw.clinicians.legacy.pinHash, /^scrypt\$1\$/);
});
