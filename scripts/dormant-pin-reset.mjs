#!/usr/bin/env node
/**
 * L-10: flag dormant accounts with a legacy SHA-256 PIN hash so their next
 * sign-in must reset the PIN through the OTP flow.
 *
 * Safe by default: a dry run. Pass --apply to write.
 *
 *   node scripts/dormant-pin-reset.mjs
 *   node scripts/dormant-pin-reset.mjs --apply --inactive-days=180
 *
 * Uses MONGODB_URI when set, otherwise the JSON store at STORE_PATH (default
 * backend/store.json). Prints counts only, never names, phones or hashes.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_INACTIVE_DAYS,
  isDormantLegacy,
  flagPinReset,
  lastActivityAt,
} from "../backend/dormant-reset.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

function arg(name, fallback = "") {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const APPLY = process.argv.includes("--apply");
const INACTIVE_DAYS = Number(arg("inactive-days", String(DEFAULT_INACTIVE_DAYS)));
const STORE_PATH = arg("store", process.env.STORE_PATH || join(ROOT, "backend", "store.json"));
const MONGO_URI = String(process.env.MONGODB_URI || "").trim();
const MONGO_DB = process.env.MONGODB_DB || "samba";

function sessionLastUsedByAccount(sessions) {
  const map = new Map();
  for (const session of sessions || []) {
    const account = String(session?.accountId || "");
    if (!account) continue;
    const current = map.get(account) || 0;
    const value = Date.parse(String(session?.lastUsedAt || session?.createdAt || ""));
    if (Number.isFinite(value) && value > current) map.set(account, value);
  }
  return map;
}

function report({ scanned, legacy, dormant, applied, source }) {
  console.log(`L-10 dormant PIN reset campaign`);
  console.log(`source:        ${source}`);
  console.log(`mode:          ${APPLY ? "APPLY" : "dry run (pass --apply to write)"}`);
  console.log(`inactive days: ${INACTIVE_DAYS}`);
  console.log(`wallets:       ${scanned}`);
  console.log(`legacy hashes: ${legacy}`);
  console.log(`dormant:       ${dormant}`);
  console.log(`flagged:       ${applied}`);
  if (!APPLY && dormant > 0) {
    console.log(`Re-run with --apply to set pinResetRequired on ${dormant} account(s).`);
  }
}

async function runJson() {
  const raw = JSON.parse(readFileSync(STORE_PATH, "utf8"));
  const wallets = raw.wallets && typeof raw.wallets === "object" ? raw.wallets : {};
  const sessionsByPhone = sessionLastUsedByAccount(Array.isArray(raw.sessions) ? raw.sessions : []);
  let scanned = 0;
  let legacy = 0;
  let dormant = 0;
  let applied = 0;

  for (const [phone, wallet] of Object.entries(wallets)) {
    scanned += 1;
    if (!wallet?.auth) continue;
    if (String(wallet.auth.pinHash || "").length === 64) legacy += 1;
    const lastUsed = sessionsByPhone.get(phone);
    if (!isDormantLegacy(wallet, {
      inactiveDays: INACTIVE_DAYS,
      sessionLastUsedAt: lastUsed ? new Date(lastUsed).toISOString() : "",
    })) continue;
    dormant += 1;
    if (APPLY && flagPinReset(wallet)) applied += 1;
  }

  if (APPLY && applied > 0) writeFileSync(STORE_PATH, JSON.stringify(raw, null, 2));
  report({ scanned, legacy, dormant, applied, source: STORE_PATH });
}

async function runMongo() {
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(MONGO_DB);
    const wallets = await db.collection("wallets").find({}).toArray();
    const sessions = await db.collection("sessions").find({}).toArray();
    const sessionsByPhone = sessionLastUsedByAccount(sessions);

    let scanned = 0;
    let legacy = 0;
    let dormant = 0;
    let applied = 0;

    for (const wallet of wallets) {
      scanned += 1;
      if (!wallet?.auth) continue;
      if (String(wallet.auth.pinHash || "").length === 64) legacy += 1;
      const phone = String(wallet.auth.phone || wallet._id || "");
      const lastUsed = sessionsByPhone.get(phone);
      if (!isDormantLegacy(wallet, {
        inactiveDays: INACTIVE_DAYS,
        sessionLastUsedAt: lastUsed ? new Date(lastUsed).toISOString() : "",
      })) continue;
      dormant += 1;
      if (!APPLY) continue;
      flagPinReset(wallet);
      await db.collection("wallets").updateOne(
        { _id: wallet._id },
        {
          $set: {
            "auth.pinResetRequired": true,
            "auth.pinResetRequiredAt": wallet.auth.pinResetRequiredAt,
          },
        },
      );
      applied += 1;
    }

    report({ scanned, legacy, dormant, applied, source: `${MONGO_DB}.wallets` });
  } finally {
    await client.close().catch(() => {});
  }
}

try {
  if (MONGO_URI) await runMongo();
  else await runJson();
} catch (error) {
  console.error(`Campaign failed: ${error.message}`);
  process.exitCode = 1;
}
