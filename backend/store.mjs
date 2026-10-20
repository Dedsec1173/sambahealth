/**
 * Cache-first persistence for the Samba Health API (WS-2).
 *
 * The API keeps the whole dataset in memory (the "cache") so every one of the
 * server's business-logic paths stays exactly as it was. This module replaces
 * only the two I/O operations that used to live inline in `server.mjs`:
 *
 *   hydrate()  -> load the snapshot once at boot
 *                 (MongoDB when MONGODB_URI is set, the JSON file otherwise)
 *   persist()  -> mark dirty + debounce; one background flush syncs changed
 *                 collections to MongoDB (upsert by `_id`, delete removed docs)
 *
 * With MONGODB_URI unset the store behaves exactly like the old JSON file: a
 * synchronous `writeFileSync` with the same shape. Local dev therefore needs
 * neither a cloud dependency nor the driver installed.
 *
 * The `mongodb` driver is imported lazily and only in Mongo mode, so a missing
 * driver can never break JSON-mode boots.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Top-level store key that holds the per-destination OTP send-rate state. */
export const OTP_SEND_STATE_KEY = "otp-sends";

/** Default Mongo database name (override with MONGODB_DB). */
export const DEFAULT_MONGO_DB = "samba";

/** Default debounce window for the dirty-collection sync (MONGODB_URI mode). */
export const DEBOUNCE_MS_DEFAULT = 250;

/** Default hard cap on how stale an unsynced change may get. */
export const MAX_FLUSH_INTERVAL_MS_DEFAULT = 5000;

/**
 * Collection registry: maps each in-memory store key to a Mongo collection.
 *
 * `kind` describes the in-memory shape:
 *   - "map"   -> `store[key]` is an object keyed by a stable id (the map key)
 *   - "array" -> `store[key]` is an array of documents that carry their own `id`
 *   - "doc"   -> `store[key]` is a single document (e.g. the nested billing blob)
 *
 * `idOf` produces the Mongo `_id`. When an array item has no `id` we fall back
 * to a content hash: edits then cost one delete + one insert, but never lose or
 * duplicate data. Maps always use their key, which is stable by construction.
 */
export const STORE_COLLECTIONS = [
  { key: "wallets", collection: "wallets", kind: "map", idOf: (value, mapKey) => mapKey },
  { key: "clinicians", collection: "clinicians", kind: "map", idOf: (value, mapKey) => mapKey },
  { key: "careLinks", collection: "careLinks", kind: "array", idOf: (value) => value?.id },
  { key: "messages", collection: "messages", kind: "array", idOf: (value) => value?.id },
  { key: "appointments", collection: "appointments", kind: "array", idOf: (value) => value?.id },
  { key: "refillRequests", collection: "refillRequests", kind: "array", idOf: (value) => value?.id },
  // WS-4 doctor workspace: tests a doctor ordered, and referrals between clinicians.
  { key: "labOrders", collection: "labOrders", kind: "array", idOf: (value) => value?.id },
  { key: "referrals", collection: "referrals", kind: "array", idOf: (value) => value?.id },
  {
    key: "otps",
    collection: "otps",
    kind: "map",
    idOf: (value, mapKey) => mapKey,
    // TTL indexes only work on real BSON dates; keep ISO strings in memory.
    encode: (doc) => ({ ...doc, expiresAt: toDate(doc.expiresAt) }),
    decode: (doc) => ({ ...doc, expiresAt: toIsoString(doc.expiresAt) }),
  },
  { key: "billing", collection: "billing", kind: "doc", idOf: () => "billing" },
  {
    key: OTP_SEND_STATE_KEY,
    collection: "otpSends",
    kind: "map",
    idOf: (value, mapKey) => mapKey,
  },
  // WS-3: one persisted AI companion thread per patient (keyed by the phone).
  {
    key: "companionThreads",
    collection: "companionThreads",
    kind: "map",
    idOf: (value, mapKey) => mapKey,
  },
];

/** Indexes created on connect. Kept explicit so every index is reviewable. */
export const STORE_INDEXES = [
  {
    collection: "wallets",
    keys: { "auth.phone": 1 },
    options: { unique: true, sparse: true, name: "wallet_phone_unique" },
  },
  { collection: "wallets", keys: { "auth.token": 1 }, options: { sparse: true, name: "wallet_token" } },
  { collection: "clinicians", keys: { token: 1 }, options: { sparse: true, name: "clinician_token" } },
  // Expired OTPs (and reset tickets) vanish on their own — no app logic needed.
  { collection: "otps", keys: { expiresAt: 1 }, options: { expireAfterSeconds: 0, name: "otp_ttl" } },
  {
    collection: "appointments",
    keys: { patientPhone: 1, clinicianId: 1 },
    options: { name: "appointment_patient_clinician" },
  },
  { collection: "careLinks", keys: { patientPhone: 1 }, options: { name: "carelink_patient" } },
  { collection: "careLinks", keys: { clinicianId: 1 }, options: { name: "carelink_clinician" } },
  { collection: "messages", keys: { threadId: 1, createdAt: -1 }, options: { name: "message_thread" } },
  {
    collection: "labOrders",
    keys: { clinicianId: 1, status: 1 },
    options: { name: "laborder_clinician_status" },
  },
  { collection: "labOrders", keys: { patientPhone: 1 }, options: { name: "laborder_patient" } },
  {
    collection: "referrals",
    keys: { toClinicianId: 1, status: 1 },
    options: { name: "referral_target_status" },
  },
  { collection: "referrals", keys: { fromClinicianId: 1 }, options: { name: "referral_source" } },
  { collection: "referrals", keys: { patientPhone: 1 }, options: { name: "referral_patient" } },
  // Companion threads are read for the active patient and only ever grow, so
  // sorting by last activity is the one query that matters.
  { collection: "companionThreads", keys: { updatedAt: -1 }, options: { name: "companion_thread_updated" } },
];

// --- pure helpers (unit-tested without a database) -------------------------

function toDate(value) {
  if (value instanceof Date) return value;
  if (value == null || value === "") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoString(value) {
  if (value instanceof Date) return value.toISOString();
  return value == null ? value : String(value);
}

function fallbackId(value) {
  return `sha1:${createHash("sha1").update(JSON.stringify(value ?? null)).digest("hex")}`;
}

export function documentId(descriptor, value, mapKey) {
  const explicit = descriptor.idOf ? descriptor.idOf(value, mapKey) : mapKey;
  if (explicit == null || explicit === "") return fallbackId(value);
  return String(explicit);
}

/**
 * In-memory store -> `Map<collectionName, Map<_id, mongoDoc>>`.
 * Pure and deterministic; used by both the live flush and the migration script.
 */
export function splitStore(store) {
  const out = new Map();
  for (const descriptor of STORE_COLLECTIONS) {
    const docs = new Map();
    out.set(descriptor.collection, docs);
    const value = store?.[descriptor.key];
    if (descriptor.kind === "array") {
      for (const item of Array.isArray(value) ? value : []) {
        const id = documentId(descriptor, item);
        const doc = descriptor.encode ? descriptor.encode(item) : item;
        docs.set(id, { _id: id, ...doc });
      }
    } else if (descriptor.kind === "map") {
      for (const [mapKey, item] of Object.entries(value && typeof value === "object" ? value : {})) {
        if (item == null) continue;
        const id = documentId(descriptor, item, mapKey);
        const doc = descriptor.encode ? descriptor.encode(item) : item;
        docs.set(id, { _id: id, ...doc });
      }
    } else if (value != null && typeof value === "object") {
      const id = documentId(descriptor, value);
      const doc = descriptor.encode ? descriptor.encode(value) : value;
      docs.set(id, { _id: id, ...doc });
    }
  }
  return out;
}

/** `Map<collectionName, doc[]>` -> raw snapshot shaped like the old JSON file. */
export function mergeCollections(collections, target = {}) {
  for (const descriptor of STORE_COLLECTIONS) {
    // Accept either an array of docs (Mongo reads) or a Map<_id, doc> (splitStore).
    const entry = collections.get(descriptor.collection);
    const docs = Array.isArray(entry) ? entry : entry instanceof Map ? [...entry.values()] : [];
    if (descriptor.kind === "array") {
      target[descriptor.key] = docs.map((doc) => {
        const { _id, ...rest } = doc;
        return descriptor.decode ? descriptor.decode(rest) : rest;
      });
      continue;
    }
    if (descriptor.kind === "map") {
      const map = {};
      for (const doc of docs) {
        const { _id, ...rest } = doc;
        const key = _id == null ? fallbackId(rest) : String(_id);
        map[key] = descriptor.decode ? descriptor.decode(rest) : rest;
      }
      target[descriptor.key] = map;
      continue;
    }
    const doc = docs[0];
    if (!doc) {
      target[descriptor.key] = {};
      continue;
    }
    const { _id, ...rest } = doc;
    target[descriptor.key] = descriptor.decode ? descriptor.decode(rest) : rest;
  }
  return target;
}

/** Full JSON snapshot in the exact shape the old `persist()` wrote. */
export function storeSnapshot(store) {
  const out = {};
  for (const descriptor of STORE_COLLECTIONS) {
    const value = store?.[descriptor.key];
    if (value === undefined) {
      out[descriptor.key] = descriptor.kind === "array" ? [] : {};
    } else {
      out[descriptor.key] = value;
    }
  }
  return out;
}

function fingerprint(doc) {
  return JSON.stringify(doc);
}

/**
 * Immutable fingerprint watermark for a split store.
 *
 * Strings (not doc references) are essential: `splitStore` shallow-copies each
 * document, so a nested field like `wallet.auth.token` is still shared with the
 * live cache and would mutate a doc-based watermark in place. A JSON string is
 * captured once and cannot change underneath us.
 */
export function fingerprintCollections(collections) {
  const out = new Map();
  for (const [collection, docs] of collections) {
    const marks = new Map();
    for (const [id, doc] of docs) marks.set(id, fingerprint(doc));
    out.set(collection, marks);
  }
  return out;
}

/**
 * Compare the current split store against a fingerprint watermark
 * (see `fingerprintCollections`). Returns the per-collection upserts
 * (new/changed docs) and deletions (ids that disappeared).
 * O(documents) time, no database round-trips.
 */
export function diffCollections(current, previous) {
  const upserts = new Map();
  const deletions = new Map();
  for (const [collection, docs] of current) {
    const seen = previous.get(collection) || new Map();
    const toWrite = [];
    for (const [id, doc] of docs) {
      if (seen.get(id) !== fingerprint(doc)) toWrite.push(doc);
    }
    upserts.set(collection, toWrite);
    const removed = [];
    for (const id of seen.keys()) {
      if (!docs.has(id)) removed.push(id);
    }
    deletions.set(collection, removed);
  }
  return { upserts, deletions };
}

// --- backends --------------------------------------------------------------

function createJsonBackend({ storePath, log }) {
  return {
    mode: "json",
    storePath,
    async connect() {
      return true;
    },
    async readRaw() {
      if (!existsSync(storePath)) return null;
      return JSON.parse(readFileSync(storePath, "utf8"));
    },
    // Synchronous on purpose: byte-for-byte the previous local behaviour.
    persist(store) {
      mkdirSync(dirname(storePath), { recursive: true });
      writeFileSync(storePath, JSON.stringify(storeSnapshot(store), null, 2));
    },
    async flush() {
      return true;
    },
    async createIndexes() {
      return [];
    },
    async close() {
      return true;
    },
    describe() {
      return { mode: "json", storePath };
    },
  };
}

async function loadMongoDriver(log) {
  try {
    return await import("mongodb");
  } catch (error) {
    const hint =
      "Enable MongoDB: run `npm install` in backend/ so the `mongodb` driver is present, " +
      "then set MONGODB_URI. Unset MONGODB_URI to keep using the local JSON store.";
    log(`[store] Mongo driver unavailable: ${error?.message || error}. ${hint}`);
    throw new Error(`MONGODB_URI is set but the mongodb driver could not be loaded. ${hint}`);
  }
}

function createMongoBackend({ uri, dbName, debounceMs, maxFlushIntervalMs, log }) {
  let client = null;
  let db = null;
  let store = null;
  let lastSynced = new Map();
  let timer = null;
  let flushing = false;
  let dirty = false;
  let dirtySince = 0;
  let pendingFlush = Promise.resolve();
  let lastError = null;
  let connected = false;

  const collectionNames = [...new Set(STORE_COLLECTIONS.map((descriptor) => descriptor.collection))];

  function collectionFor(name) {
    return db.collection(name);
  }

  async function syncNow() {
    const current = splitStore(store);
    const { upserts, deletions } = diffCollections(current, lastSynced);
    const writes = [];
    for (const [name, docs] of upserts) {
      if (docs.length) writes.push(writeCollection(name, docs));
    }
    for (const [name, ids] of deletions) {
      if (ids.length) writes.push(collectionFor(name).deleteMany({ _id: { $in: ids } }));
    }
    if (writes.length) await Promise.all(writes);
    // Only advance the watermark after every write succeeded.
    lastSynced = fingerprintCollections(current);
    dirty = false;
    dirtySince = 0;
    lastError = null;
  }

  function writeCollection(name, docs) {
    return collectionFor(name).bulkWrite(
      docs.map((doc) => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } })),
      { ordered: false },
    );
  }

  /**
   * Debounce, but never let a change stay unsynced longer than maxFlushIntervalMs.
   * Two guarantees, both needed:
   *   - bursty writes collapse into one round-trip (debounceMs)
   *   - a signal-less death (no SIGTERM on Windows, SIGKILL, crash) loses at most
   *     maxFlushIntervalMs of writes (the max-staleness cap)
   */
  function schedule() {
    if (timer) return;
    const now = Date.now();
    if (!dirtySince) dirtySince = now;
    const waited = now - dirtySince;
    const delay = Math.max(0, Math.min(debounceMs, maxFlushIntervalMs - waited));
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delay);
    // Never keep the process alive just to flush a debounce window.
    if (typeof timer.unref === "function") timer.unref();
  }

  function flush() {
    pendingFlush = pendingFlush.then(
      async () => {
        if (!connected || !dirty || flushing) return;
        flushing = true;
        try {
          await syncNow();
        } catch (error) {
          lastError = String(error?.message || error);
          dirty = true; // stays dirty; the next persist() schedules a retry
          dirtySince = 0; // avoid a tight retry loop against a down database
          log(`[store] Mongo sync failed (will retry on the next change): ${lastError}`);
        } finally {
          flushing = false;
        }
      },
      () => {},
    );
    return pendingFlush;
  }

  return {
    mode: "mongo",
    uri,
    dbName,

    async connect() {
      const { MongoClient } = await loadMongoDriver(log);
      client = new MongoClient(uri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        retryWrites: true,
      });
      await client.connect();
      db = client.db(dbName);
      await db.command({ ping: 1 });
      connected = true;
      log(`[store] Connected to MongoDB database "${dbName}".`);
      return true;
    },

    async readRaw() {
      const result = new Map();
      let total = 0;
      for (const name of collectionNames) {
        const docs = await collectionFor(name).find({}).toArray();
        total += docs.length;
        result.set(name, docs);
      }
      if (!total) return null; // empty database -> caller seeds / starts empty
      return mergeCollections(result);
    },

    persist(liveStore) {
      store = liveStore;
      dirty = true;
      schedule();
    },

    flush,

    async createIndexes() {
      const created = [];
      for (const spec of STORE_INDEXES) {
        try {
          await collectionFor(spec.collection).createIndex(spec.keys, spec.options);
          created.push(`${spec.collection}.${spec.options.name}`);
        } catch (error) {
          // A conflicting index usually means corrupt/duplicate data: surface it
          // loudly but still boot the API.
          log(`[store] Index ${spec.options.name} on ${spec.collection} failed: ${error?.message || error}`);
        }
      }
      return created;
    },

    async close() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await flush();
      if (client) await client.close();
      connected = false;
    },

    describe() {
      return {
        mode: "mongo",
        db: dbName,
        connected,
        pendingWrites: dirty,
        lastError,
      };
    },
  };
}

/**
 * Build the store backend.
 *
 * @param {object} options
 * @param {string} options.storePath   JSON fallback path (used when no Mongo URI)
 * @param {string} [options.mongoUri]  MONGODB_URI; empty/undefined -> JSON mode
 * @param {string} [options.mongoDb]   MONGODB_DB, defaults to "samba"
 * @param {number} [options.debounceMs] dirty-sync debounce window
 * @param {number} [options.maxFlushIntervalMs] max staleness cap for the debounce
 * @param {(message: string) => void} [options.log]
 */
export function createStoreSync(options = {}) {
  const log = options.log || ((message) => process.stderr.write(`${message}\n`));
  const uri = String(options.mongoUri || "").trim();
  const debounceMs =
    Number.isFinite(options.debounceMs) && options.debounceMs >= 0 ? options.debounceMs : DEBOUNCE_MS_DEFAULT;
  const maxFlushIntervalMs =
    Number.isFinite(options.maxFlushIntervalMs) && options.maxFlushIntervalMs > 0
      ? options.maxFlushIntervalMs
      : MAX_FLUSH_INTERVAL_MS_DEFAULT;

  if (!uri) {
    log(`[store] MONGODB_URI not set — using the local JSON store at ${options.storePath}.`);
    return createJsonBackend({ storePath: options.storePath, log });
  }

  // Never print the URI: it contains the database password.
  log(`[store] MONGODB_URI detected — using MongoDB (database "${options.mongoDb || DEFAULT_MONGO_DB}").`);
  return createMongoBackend({
    uri,
    dbName: options.mongoDb || DEFAULT_MONGO_DB,
    debounceMs,
    // An independent upper bound: the effective delay is min(debounce, capLeft).
    maxFlushIntervalMs,
    log,
  });
}
