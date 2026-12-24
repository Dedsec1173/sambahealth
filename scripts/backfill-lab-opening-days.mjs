#!/usr/bin/env node
/**
 * Backfill legacy laboratory opening days so patients can book Sunday slots.
 *
 * Old lab profiles were saved with the previous Mon-Sat default (1..6). New
 * profiles default to all seven days, and the provider portal can edit the
 * days at any time. This script only changes profiles whose days are still
 * the legacy Mon-Sat default or are missing.
 *
 * Safe by default: a dry run. Pass --apply to write.
 *
 *   node scripts/backfill-lab-opening-days.mjs
 *   node scripts/backfill-lab-opening-days.mjs --apply
 *
 * Uses MONGODB_URI when set, otherwise the JSON store at STORE_PATH (default
 * backend/store.json). Prints counts only, never names, phones or secrets.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_LAB_HOURS } from "../backend/lab-catalog.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

function arg(name, fallback = "") {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const APPLY = process.argv.includes("--apply");
const STORE_PATH = arg("store", process.env.STORE_PATH || join(ROOT, "backend", "store.json"));
const MONGO_URI = String(process.env.MONGODB_URI || "").trim();
const MONGO_DB = process.env.MONGODB_DB || "samba";
const TARGET_DAYS = [...DEFAULT_LAB_HOURS.days];
const LEGACY_DAYS = [1, 2, 3, 4, 5, 6];

function normalizeDays(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map(Number))].sort((a, b) => a - b);
}

/** Why this lab profile needs the backfill, or null when it is already fine. */
function backfillReason(profile) {
  if (!profile || typeof profile !== "object") return null;
  const hours = profile.hours && typeof profile.hours === "object" ? profile.hours : null;
  const days = normalizeDays(hours?.days);
  if (!days || !days.length) return "missing-days";
  if (days.length === LEGACY_DAYS.length && days.every((day, index) => day === LEGACY_DAYS[index])) {
    return "legacy-mon-sat";
  }
  return null;
}

/** Apply the seven-day opening schedule to one profile in place. */
function applyBackfill(profile, now = new Date().toISOString()) {
  if (!profile.hours || typeof profile.hours !== "object") profile.hours = {};
  if (!profile.hours.open) profile.hours.open = DEFAULT_LAB_HOURS.open;
  if (!profile.hours.close) profile.hours.close = DEFAULT_LAB_HOURS.close;
  profile.hours.days = [...TARGET_DAYS];
  profile.updatedAt = now;
  return profile;
}

function report({ scanned, legacyMonSat, missingDays, changed, applied, source }) {
  console.log("Laboratory opening-days backfill");
  console.log(`source:       ${source}`);
  console.log(`mode:         ${APPLY ? "APPLY" : "dry run (pass --apply to write)"}`);
  console.log(`labs scanned: ${scanned}`);
  console.log(`legacy Mon-Sat: ${legacyMonSat}`);
  console.log(`missing days:   ${missingDays}`);
  console.log(`needs change:   ${changed}`);
  console.log(`updated:        ${applied}`);
  if (!APPLY && changed > 0) {
    console.log(`Re-run with --apply to open Sunday on ${changed} laboratory profile(s).`);
  }
}

function scanProfile(profile, counts) {
  const reason = backfillReason(profile);
  if (!reason) return false;
  if (reason === "legacy-mon-sat") counts.legacyMonSat += 1;
  if (reason === "missing-days") counts.missingDays += 1;
  counts.changed += 1;
  return true;
}

function runJson() {
  if (!existsSync(STORE_PATH)) {
    throw new Error(`Store file not found: ${STORE_PATH}`);
  }
  const raw = JSON.parse(readFileSync(STORE_PATH, "utf8"));
  const clinicians = raw.clinicians && typeof raw.clinicians === "object" ? raw.clinicians : {};
  const counts = { legacyMonSat: 0, missingDays: 0, changed: 0 };
  let scanned = 0;
  let applied = 0;
  const now = new Date().toISOString();
  for (const clinician of Object.values(clinicians)) {
    if (clinician?.role !== "lab") continue;
    scanned += 1;
    if (!scanProfile(clinician.labProfile, counts)) continue;
    if (!APPLY) continue;
    applyBackfill(clinician.labProfile, now);
    applied += 1;
  }
  if (APPLY && applied > 0) writeFileSync(STORE_PATH, JSON.stringify(raw, null, 2));
  report({ scanned, ...counts, applied, source: STORE_PATH });
}

async function runMongo() {
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(MONGO_DB);
    const collection = db.collection("clinicians");
    const labs = await collection.find({ role: "lab" }).toArray();
    const counts = { legacyMonSat: 0, missingDays: 0, changed: 0 };
    let scanned = 0;
    let applied = 0;
    const now = new Date().toISOString();
    for (const clinician of labs) {
      scanned += 1;
      if (!scanProfile(clinician.labProfile, counts)) continue;
      if (!APPLY) continue;
      const profile = applyBackfill(
        clinician.labProfile && typeof clinician.labProfile === "object" ? clinician.labProfile : {},
        now,
      );
      await collection.updateOne(
        { _id: clinician._id },
        {
          $set: {
            "labProfile.hours": profile.hours,
            "labProfile.updatedAt": profile.updatedAt,
          },
        },
      );
      applied += 1;
    }
    report({ scanned, ...counts, applied, source: `${MONGO_DB}.clinicians` });
  } finally {
    await client.close().catch(() => {});
  }
}

try {
  if (MONGO_URI) await runMongo();
  else runJson();
} catch (error) {
  console.error(`Backfill failed: ${error.message}`);
  process.exitCode = 1;
}
