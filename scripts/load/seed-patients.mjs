#!/usr/bin/env node
/**
 * Phase 3 / P1-12: seed synthetic patients for the k6 scenario.
 *
 * Run this only against a scratch staging database. It creates wallets and
 * writes their bearer tokens to a gitignored file for k6. Never point it at
 * production: the file contains live credentials for those synthetic accounts.
 *
 *   LOAD_BASE_URL=https://staging.example.com LOAD_COUNT=500 \
 *     node scripts/load/seed-patients.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE_URL = String(process.env.LOAD_BASE_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");
const COUNT = Math.min(Math.max(Number(process.env.LOAD_COUNT || 500), 1), 2000);
const CONCURRENCY = Math.min(Math.max(Number(process.env.LOAD_CONCURRENCY || 8), 1), 32);
const PIN = String(process.env.LOAD_PIN || "246810");
const OUTPUT =
  process.env.LOAD_PATIENTS_FILE ||
  fileURLToPath(new URL("./work/patients.json", import.meta.url));

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Keep the status; the caller reports a concise provider-independent error.
  }
  return { status: response.status, json, text };
}

function registration(index) {
  const sequence = 670_000_000 + index;
  const phone = String(sequence);
  return {
    phone,
    username: `load.patient.${index}`,
    body: {
      fullName: `Load Patient ${index}`,
      username: `load.patient.${index}`,
      phone,
      email: `load.patient.${index}@example.invalid`,
      pin: PIN,
      city: "Douala",
      birthDate: "1990-01-01",
      bloodType: "O+",
      emergencyContactName: "Load Contact",
      emergencyContactPhone: String(670_100_000 + index),
      language: "en",
    },
  };
}

async function registerOrLogin(index) {
  const account = registration(index);
  const registered = await request("/v1/auth/register", {
    method: "POST",
    body: account.body,
  });
  if (registered.status === 201 && registered.json?.token) {
    return { index, phone: account.phone, username: account.username, token: registered.json.token };
  }
  if (registered.status !== 409) {
    throw new Error(
      `patient ${index} registration failed: HTTP ${registered.status} ${registered.json?.error || ""}`.trim(),
    );
  }

  // Re-running the seeder reuses the same synthetic accounts.
  const signedIn = await request("/v1/auth/patient", {
    method: "POST",
    body: { identifier: account.phone, pin: PIN },
  });
  if (signedIn.status !== 200 || !signedIn.json?.token) {
    throw new Error(
      `patient ${index} sign-in failed: HTTP ${signedIn.status} ${signedIn.json?.error || ""}`.trim(),
    );
  }
  return { index, phone: account.phone, username: account.username, token: signedIn.json.token };
}

async function main() {
  const health = await request("/health");
  if (health.status !== 200 || health.json?.ok !== true) {
    throw new Error(`API is not healthy at ${BASE_URL}: HTTP ${health.status}`);
  }

  const patients = new Array(COUNT);
  let next = 0;
  let completed = 0;
  const worker = async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= COUNT) return;
      patients[index] = await registerOrLogin(index);
      completed += 1;
      if (completed % 50 === 0 || completed === COUNT) {
        process.stdout.write(`seeded ${completed}/${COUNT}\n`);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, COUNT) }, () => worker()),
  );

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(
    OUTPUT,
    JSON.stringify(
      {
        baseUrl: BASE_URL,
        createdAt: new Date().toISOString(),
        pin: PIN,
        patients,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  process.stdout.write(`SEED_OK count=${COUNT} file=${OUTPUT}\n`);
}

main().catch((error) => {
  process.stderr.write(`SEED_FAILED ${error?.message || error}\n`);
  process.exit(1);
});
