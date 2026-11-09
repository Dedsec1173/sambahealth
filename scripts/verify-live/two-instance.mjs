#!/usr/bin/env node
/**
 * Live two-instance check (P0-06). Requires a scratch MongoDB replica set or
 * Atlas cluster: change streams do not work on a standalone mongod.
 *
 *   MONGODB_TEST_URI="mongodb+srv://..." node scripts/verify-live/two-instance.mjs
 *
 * Boots two API processes on the same database, writes a consent on A, and
 * polls B until the change stream (or document-level fallback) shows it. Then
 * revokes it and polls B again. Drops the scratch database at the end.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
// The driver lives in backend/node_modules; resolve it from there so this
// script runs from the repository root without a second install.
const { MongoClient } = createRequire(fileURLToPath(new URL("../../backend/package.json", import.meta.url)))("mongodb");

const uri = String(process.env.MONGODB_TEST_URI || "").trim();
if (!uri) {
  process.stdout.write("SKIP: set MONGODB_TEST_URI to a replica set/Atlas cluster.\n");
  process.exit(0);
}
const dbName = `samba_two_instance_${process.pid}_${Date.now()}`;
const portA = Number(process.env.TWO_INSTANCE_PORT_A || 9781);
const portB = Number(process.env.TWO_INSTANCE_PORT_B || 9782);
const children = [];
const baseEnv = {
  ...process.env,
  MONGODB_URI: uri,
  MONGODB_DB: dbName,
  PIN_PEPPER: "two-instance-check-pepper-at-least-32-chars",
  SEED_DEMO: "false",
  DEMO_CLINICIANS: "false",
  NOTIFY_MODE: "log",
  REQUIRE_VERIFIED: "false",
  REMINDER_SWEEP_MINUTES: "0",
  OUTBOX_INTERVAL_MS: "0",
  BACKUP_INTERVAL_HOURS: "0",
  HEALTH_TOKEN: "",
};

function start(port) {
  const child = spawn(process.execPath, ["backend/server.mjs"], {
    cwd: repoRoot,
    env: { ...baseEnv, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  child.stdout.on("data", (chunk) => process.stdout.write(`[${port}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${port}] ${chunk}`));
  child.on("error", (error) => process.stderr.write(`[${port}] spawn failed: ${error?.message || error}\n`));
  child.on("exit", (code, signal) =>
    process.stderr.write(`[${port}] exited code=${code} signal=${signal}\n`),
  );
  return child;
}

async function waitFor(port, path, options = {}, predicate = (response) => response.ok) {
  const deadline = Date.now() + Number(process.env.TWO_INSTANCE_READY_MS || 120_000);
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, options);
      if (await predicate(response)) return response;
      last = `${response.status}`;
    } catch (error) {
      last = error?.message || String(error);
    }
    await delay(250);
  }
  throw new Error(`${port}${path} did not become ready (${last}).`);
}

const stamp = String(Date.now()).slice(-6);
const phone = `699${stamp}`;
const username = `twocheck_${stamp}`;
const email = `two-instance-${stamp}@example.com`;
const json = (body, token = "") => ({
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

try {
  // Boot A first so Atlas only has one cold handshake and one index build at a
  // time; B still runs as a second process against the same database.
  start(portA);
  await waitFor(portA, "/health");
  start(portB);
  await waitFor(portB, "/health");

  const register = await waitFor(
    portA,
    "/v1/auth/register",
    json({
      fullName: "Two Instance Check",
      username,
      email,
      phone,
      pin: "123456",
      birthDate: "1990-01-01",
      city: "Douala",
      bloodType: "O+",
      emergencyContactName: "Two Instance Contact",
      emergencyContactPhone: `677${stamp}`,
    }),
    (response) => response.ok,
  );
  const token = (await register.json()).token;

  await waitFor(portA, "/v1/consents", json({ providerName: "Dr. Change Stream", role: "Doctor", scope: "Record", days: 30 }, token));
  const seen = await waitFor(
    portB,
    "/v1/wallet",
    { headers: { Authorization: `Bearer ${token}` } },
    async (response) => {
      if (!response.ok) return false;
      const body = await response.clone().json();
      return (body.consents || []).some((item) => item.providerName === "Dr. Change Stream");
    },
  );
  process.stdout.write(`PASS: instance B saw the consent written by A (${seen.status}).\n`);

  const grantId = (await seen.json()).consents.find((item) => item.providerName === "Dr. Change Stream").id;
  await waitFor(portA, `/v1/consents/${grantId}/revoke`, json({}, token));
  await waitFor(
    portB,
    "/v1/wallet",
    { headers: { Authorization: `Bearer ${token}` } },
    async (response) => {
      if (!response.ok) return false;
      const body = await response.clone().json();
      return (body.consents || []).some((item) => item.id === grantId && item.status === "revoked");
    },
  );
  process.stdout.write("PASS: instance B saw the revocation written by A.\n");
} finally {
  for (const child of children) child.kill();
  const client = new MongoClient(uri);
  try {
    await client.connect();
    await client.db(dbName).dropDatabase();
  } catch (error) {
    process.stderr.write(`cleanup: ${error?.message || error}\n`);
  } finally {
    await client.close();
  }
}
