#!/usr/bin/env node
/**
 * One-shot, idempotent migration: JSON store -> MongoDB Atlas (WS-2).
 *
 * Reads the existing `store.json`, splits it into collections with the exact
 * same mapping the running API uses, creates the indexes (including the OTP TTL
 * index) and upserts every document by `_id`. Re-running it is safe: documents
 * are replaced, never duplicated, and nothing is deleted.
 *
 * The source JSON file is only read, never modified or deleted — that copy is
 * your rollback. Keep it until the API has served a full release against Atlas.
 *
 * Usage:
 *   MONGODB_URI="mongodb+srv://..." node scripts/migrate-store-to-mongo.mjs
 *   MONGODB_URI="..." node scripts/migrate-store-to-mongo.mjs --dry-run
 *   node scripts/migrate-store-to-mongo.mjs --uri "..." --db samba --store backend/store.json
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createStoreSync, DEFAULT_MONGO_DB, splitStore, STORE_COLLECTIONS } from "../backend/store.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`Missing value for ${arg}`);
      }
      options[key] = value;
      i += 1;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return options;
}

function usage() {
  return [
    "Migrate the JSON store into MongoDB (WS-2).",
    "",
    "Options:",
    "  --store <path>   JSON store to read (default: STORE_PATH or backend/store.json)",
    "  --uri <url>      MongoDB connection string (default: MONGODB_URI)",
    "  --db <name>      MongoDB database name (default: MONGODB_DB or \"samba\")",
    "  --dry-run        Parse and report without writing anything",
    "  --help           Show this help",
  ].join("\n");
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}\n`);
    process.exit(2);
    return;
  }
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  const storePath = resolve(options.store || process.env.STORE_PATH || join(__dirname, "..", "backend", "store.json"));
  const uri = String(options.uri || process.env.MONGODB_URI || "").trim();
  const dbName = options.db || process.env.MONGODB_DB || DEFAULT_MONGO_DB;

  if (!existsSync(storePath)) {
    process.stderr.write(`Source store not found: ${storePath}\n`);
    process.exit(1);
    return;
  }

  let raw;
  try {
    raw = JSON.parse(readFileSync(storePath, "utf8"));
  } catch (error) {
    process.stderr.write(`Source store is not valid JSON: ${error?.message || error}\n`);
    process.exit(1);
    return;
  }

  const split = splitStore(raw);
  const counts = new Map();
  let total = 0;
  for (const descriptor of STORE_COLLECTIONS) {
    const size = split.get(descriptor.collection).size;
    counts.set(descriptor.collection, size);
    total += size;
  }

  process.stdout.write(`Source:  ${storePath}\n`);
  process.stdout.write(`Target:  ${dbName} (${uri ? "MONGODB_URI" : "no URI"})\n`);
  for (const [collection, size] of counts) {
    process.stdout.write(`  ${collection.padEnd(16)} ${size}\n`);
  }
  process.stdout.write(`  ${"total".padEnd(16)} ${total}\n`);

  if (options.dryRun) {
    process.stdout.write("\nDry run: nothing was written.\n");
    return;
  }

  if (!uri) {
    process.stderr.write(
      "\nMONGODB_URI is required to write. Set it, or pass --uri. (Use --dry-run to preview.)\n",
    );
    process.exit(1);
    return;
  }

  const backend = createStoreSync({ storePath, mongoUri: uri, mongoDb: dbName, debounceMs: 0 });
  try {
    await backend.connect();
    const created = await backend.createIndexes();
    process.stdout.write(`\nIndexes ensured: ${created.join(", ") || "none"}\n`);

    backend.persist(raw);
    await backend.flush();
    process.stdout.write(`Migrated ${total} document(s) into "${dbName}". Re-running is safe (idempotent).\n`);
  } finally {
    await backend.close();
  }
}

main().catch((error) => {
  process.stderr.write(`Migration failed: ${error?.stack || error}\n`);
  process.exitCode = 1;
});
