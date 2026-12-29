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
 *                 collections to MongoDB (upsert by `_id`, delete removed docs).
 *                 Critical callers can flush immediately through the backend.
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

import { deepEqual, mergeDocument } from "./field-conflicts.mjs";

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
  {
    key: "sessions",
    collection: "sessions",
    kind: "array",
    idOf: (value) => value?.id,
    // TTL indexes only work on real BSON dates; keep ISO strings in memory.
    encode: (doc) => ({
      ...doc,
      createdAt: toDate(doc.createdAt),
      expiresAt: toDate(doc.expiresAt),
      lastUsedAt: toDate(doc.lastUsedAt),
      revokedAt: doc.revokedAt ? toDate(doc.revokedAt) : null,
    }),
    decode: (doc) => ({
      ...doc,
      createdAt: toIsoString(doc.createdAt),
      expiresAt: toIsoString(doc.expiresAt),
      lastUsedAt: toIsoString(doc.lastUsedAt),
      revokedAt: doc.revokedAt ? toIsoString(doc.revokedAt) : null,
    }),
  },
  {
    // Phase 2 / P1-04: one record per authenticated write key, removed by TTL.
    key: "idempotency",
    collection: "idempotency",
    kind: "map",
    idOf: (value, mapKey) => mapKey,
    encode: (doc) => ({ ...doc, createdAt: toDate(doc.createdAt), expiresAt: toDate(doc.expiresAt) }),
    decode: (doc) => ({
      ...doc,
      createdAt: toIsoString(doc.createdAt),
      expiresAt: toIsoString(doc.expiresAt),
      completedAt: doc.completedAt ? toIsoString(doc.completedAt) : null,
    }),
  },
  { key: "careLinks", collection: "careLinks", kind: "array", idOf: (value) => value?.id },
  { key: "messages", collection: "messages", kind: "array", idOf: (value) => value?.id },
  { key: "appointments", collection: "appointments", kind: "array", idOf: (value) => value?.id },
  { key: "refillRequests", collection: "refillRequests", kind: "array", idOf: (value) => value?.id },
  // Phase 2 / P1-05: durable reminder deliveries with retry/dead-letter state.
  { key: "outbox", collection: "outbox", kind: "array", idOf: (value) => value?.id },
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
  // Phase 4 / P0-16: deletion blocks and the non-clinical audit chain kept
  // after the wallet itself is removed.
  { key: "legalHolds", collection: "legalHolds", kind: "map", idOf: (value, mapKey) => mapKey },
  {
    key: "auditArchive",
    collection: "auditArchive",
    kind: "map",
    idOf: (value, mapKey) => mapKey,
  },
  // Phase 4 / P1-10: device push tokens and patient reminder preferences.
  { key: "pushTokens", collection: "pushTokens", kind: "array", idOf: (value) => value?.id },
  // L-08: login lockout counters survive restarts and are shared by instances.
  { key: "loginCounters", collection: "loginCounters", kind: "map", idOf: (value, mapKey) => mapKey },
  // L-26: avatar objects whose erase failed, retried with backoff.
  { key: "mediaErasures", collection: "mediaErasures", kind: "array", idOf: (value) => value?.id },
  // Clinic-side operational cashbook: revenue and expense entries per facility.
  { key: "clinicLedger", collection: "clinicLedger", kind: "array", idOf: (value) => value?.id },
  // Care network: sample-collection bookings, PDF lab reports (served only to
  // the patient, the issuing lab and the prescriber) and personal reminders.
  { key: "labBookings", collection: "labBookings", kind: "array", idOf: (value) => value?.id },
  { key: "labReports", collection: "labReports", kind: "array", idOf: (value) => value?.id },
  { key: "patientReminders", collection: "patientReminders", kind: "array", idOf: (value) => value?.id },
  // In-app notification feed. Without this entry MongoDB never stored it, so
  // older notifications vanished on every deploy or restart.
  { key: "patientNotifications", collection: "patientNotifications", kind: "array", idOf: (value) => value?.id },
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
  // Phase 1: sessions are looked up by the SHA-256 hash of the bearer token.
  {
    collection: "sessions",
    keys: { tokenHash: 1 },
    options: { unique: true, name: "session_token_hash" },
  },
  { collection: "sessions", keys: { expiresAt: 1 }, options: { expireAfterSeconds: 0, name: "session_ttl" } },
  {
    collection: "sessions",
    keys: { audience: 1, accountId: 1 },
    options: { name: "session_account" },
  },
  // Phase 2 / P1-04: replay records are short-lived and looked up by `_id`.
  {
    collection: "idempotency",
    keys: { expiresAt: 1 },
    options: { expireAfterSeconds: 0, name: "idempotency_ttl" },
  },
  // Phase 4 / P1-10: one row per device token.
  {
    collection: "pushTokens",
    keys: { token: 1 },
    options: { unique: true, name: "push_token_unique" },
  },
  // Phase 2 / P1-01: consent share-code lookup and clinician roster joins.
  {
    collection: "wallets",
    keys: { "consents.shareCode": 1 },
    options: { name: "wallet_consent_share_code" },
  },
  {
    collection: "wallets",
    keys: { "consents.expiresAt": 1 },
    options: { name: "wallet_consent_expiry" },
  },
  { collection: "wallets", keys: { "patient.username": 1 }, options: { sparse: true, name: "wallet_username" } },
  // Phase 4 / P0-16: the nightly retention sweep selects inactive wallets.
  {
    collection: "wallets",
    keys: { lastActivityAt: 1 },
    options: { sparse: true, name: "wallet_last_activity" },
  },
  // Expired OTPs (and reset tickets) vanish on their own — no app logic needed.
  { collection: "otps", keys: { expiresAt: 1 }, options: { expireAfterSeconds: 0, name: "otp_ttl" } },
  {
    collection: "appointments",
    keys: { patientPhone: 1, clinicianId: 1 },
    options: { name: "appointment_patient_clinician" },
  },
  { collection: "careLinks", keys: { patientPhone: 1 }, options: { name: "carelink_patient" } },
  { collection: "careLinks", keys: { clinicianId: 1 }, options: { name: "carelink_clinician" } },
  {
    collection: "careLinks",
    keys: { clinicianId: 1, status: 1 },
    options: { name: "carelink_clinician_status" },
  },
  {
    collection: "careLinks",
    keys: { patientPhone: 1, status: 1 },
    options: { name: "carelink_patient_status" },
  },
  { collection: "messages", keys: { threadId: 1, createdAt: -1 }, options: { name: "message_thread" } },
  {
    collection: "messages",
    keys: { patientPhone: 1, clinicianId: 1, createdAt: -1 },
    options: { name: "message_patient_clinician" },
  },
  {
    collection: "messages",
    keys: { clinicianId: 1, createdAt: -1 },
    options: { name: "message_clinician" },
  },
  {
    collection: "outbox",
    keys: { status: 1, nextAttemptAt: 1 },
    options: { name: "outbox_due" },
  },
  {
    collection: "appointments",
    keys: { clinicianId: 1, status: 1, when: 1 },
    options: { name: "appointment_clinician_status_when" },
  },
  {
    collection: "appointments",
    keys: { patientPhone: 1, when: -1 },
    options: { name: "appointment_patient_when" },
  },
  {
    collection: "refillRequests",
    keys: { patientPhone: 1, requestedAt: -1 },
    options: { name: "refill_patient_requested" },
  },
  {
    collection: "refillRequests",
    keys: { clinicianId: 1, status: 1 },
    options: { name: "refill_clinician_status" },
  },
  {
    collection: "labOrders",
    keys: { clinicianId: 1, status: 1 },
    options: { name: "laborder_clinician_status" },
  },
  { collection: "labOrders", keys: { patientPhone: 1 }, options: { name: "laborder_patient" } },
  { collection: "labBookings", keys: { labId: 1, status: 1 }, options: { name: "labbooking_lab_status" } },
  { collection: "labBookings", keys: { patientPhone: 1 }, options: { name: "labbooking_patient" } },
  { collection: "labReports", keys: { patientPhone: 1 }, options: { name: "labreport_patient" } },
  { collection: "patientReminders", keys: { active: 1, nextAt: 1 }, options: { name: "reminder_due" } },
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

/** One collection of the in-memory store -> `Map<_id, mongoDoc>`. */
export function splitCollection(store, descriptor) {
  const docs = new Map();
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
  return docs;
}

/**
 * In-memory store -> `Map<collectionName, Map<_id, mongoDoc>>`.
 * Pure and deterministic; used by the migration script and full boot sync.
 */
export function splitStore(store) {
  const out = new Map();
  for (const descriptor of STORE_COLLECTIONS) {
    out.set(descriptor.collection, splitCollection(store, descriptor));
  }
  return out;
}

/**
 * Turn a mutation batch into the exact documents to upsert/delete.
 *
 * A "*" marker means the collection structure changed (splice/sort/replace)
 * and the caller must fall back to a collection diff. Otherwise only the
 * named documents are encoded, which is the O(changes) path that replaces
 * the old O(all documents) fingerprint pass.
 */
export function collectChangedDocuments(store, changes) {
  const upserts = new Map();
  const deletions = new Map();
  const full = new Set();
  const byKey = new Map(STORE_COLLECTIONS.map((descriptor) => [descriptor.key, descriptor]));

  function findDoc(descriptor, id) {
    const value = store?.[descriptor.key];
    if (descriptor.kind === "map") {
      const item = value?.[id];
      return item == null
        ? null
        : { id: String(id), doc: descriptor.encode ? descriptor.encode(item) : item };
    }
    if (descriptor.kind === "array") {
      for (const item of Array.isArray(value) ? value : []) {
        if (documentId(descriptor, item) === String(id)) {
          return { id: String(id), doc: descriptor.encode ? descriptor.encode(item) : item };
        }
      }
      return null;
    }
    if (value == null || typeof value !== "object") return null;
    const actualId = documentId(descriptor, value);
    if (actualId !== String(id)) return null;
    return { id: String(id), doc: descriptor.encode ? descriptor.encode(value) : value };
  }

  for (const [key, ids] of changes?.dirty || []) {
    const descriptor = byKey.get(key);
    if (!descriptor) continue;
    if (ids === "*") {
      full.add(descriptor.collection);
      continue;
    }
    for (const id of ids) {
      const found = findDoc(descriptor, id);
      if (!upserts.has(descriptor.collection)) upserts.set(descriptor.collection, []);
      if (found) upserts.get(descriptor.collection).push({ _id: found.id, ...found.doc });
      else {
        if (!deletions.has(descriptor.collection)) deletions.set(descriptor.collection, []);
        deletions.get(descriptor.collection).push(id);
      }
    }
  }
  for (const [key, ids] of changes?.removed || []) {
    const descriptor = byKey.get(key);
    if (!descriptor || full.has(descriptor.collection)) continue;
    for (const id of ids) {
      if (upserts.get(descriptor.collection)?.some((doc) => doc._id === id)) continue;
      if (!deletions.has(descriptor.collection)) deletions.set(descriptor.collection, []);
      deletions.get(descriptor.collection).push(id);
    }
  }
  return { upserts, deletions, full };
}

/** `Map<collectionName, doc[]>` -> raw snapshot shaped like the old JSON file. */
export function mergeCollections(collections, target = {}) {
  for (const descriptor of STORE_COLLECTIONS) {
    // Accept either an array of docs (Mongo reads) or a Map<_id, doc> (splitStore).
    const entry = collections.get(descriptor.collection);
    const docs = Array.isArray(entry) ? entry : entry instanceof Map ? [...entry.values()] : [];
    if (descriptor.kind === "array") {
      target[descriptor.key] = docs.map((doc) => {
        const { _id, __rev, ...rest } = doc;
        return descriptor.decode ? descriptor.decode(rest) : rest;
      });
      continue;
    }
    if (descriptor.kind === "map") {
      const map = {};
      for (const doc of docs) {
        const { _id, __rev, ...rest } = doc;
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
    const { _id, __rev, ...rest } = doc;
    target[descriptor.key] = descriptor.decode ? descriptor.decode(rest) : rest;
  }
  return target;
}

/**
 * Fill every registered collection on a hydrated or empty snapshot.
 *
 * `normalizeSnapshot` used to rebuild the object literal by hand, which silently
 * dropped collections added later (lab orders, referrals, companion threads).
 * Using the registry means a new collection cannot disappear on restart.
 */
export function hydrateCollectionDefaults(raw, base = {}) {
  for (const descriptor of STORE_COLLECTIONS) {
    if (Object.prototype.hasOwnProperty.call(base, descriptor.key)) continue;
    const value = raw?.[descriptor.key];
    base[descriptor.key] =
      descriptor.kind === "array"
        ? Array.isArray(value)
          ? value
          : []
        : value && typeof value === "object" && !Array.isArray(value)
          ? value
          : {};
  }
  return base;
}

/**
 * Apply a change-stream document to the in-memory cache.
 *
 * Pure so the two-instance merge path can be tested without a replica set.
 * Returns the descriptor when the collection is known, otherwise null.
 */
export function applyRemoteDocument(store, descriptor, id, operationType, document) {
  if (!descriptor || !store) return null;
  const value = document && typeof document === "object" ? { ...document } : null;
  if (value) {
    delete value._id;
    delete value.__rev;
  }
  const decoded = value && descriptor.decode ? descriptor.decode(value) : value;

  if (descriptor.kind === "map") {
    if (operationType === "delete" || !decoded) delete store[descriptor.key]?.[id];
    else store[descriptor.key][id] = decoded;
    return descriptor;
  }
  if (descriptor.kind === "array") {
    const list = Array.isArray(store[descriptor.key]) ? store[descriptor.key] : [];
    const index = list.findIndex((item) => documentId(descriptor, item) === String(id));
    if (operationType === "delete" || !decoded) {
      if (index >= 0) list.splice(index, 1);
      return descriptor;
    }
    if (decoded.id == null) decoded.id = String(id);
    if (index >= 0) list[index] = decoded;
    else list.push(decoded);
    return descriptor;
  }
  if (operationType === "delete" || !decoded) store[descriptor.key] = {};
  else store[descriptor.key] = decoded;
  return descriptor;
}

/**
 * True when a document has local mutations that have not been written yet.
 *
 * A change-stream event can describe an older state than the one in memory: the
 * previous flush writes document D, a request then edits D, and the echo of that
 * earlier write arrives before the next flush collects the edit. Applying it
 * would roll the document back and the edit would never reach the database, so
 * callers skip the remote document while it has pending local changes and let the
 * next flush publish the newer local version.
 */
export function hasPendingLocalChange(pending, key, id) {
  if (!pending || !key || id == null) return false;
  const dirty = pending.dirty?.get(key);
  if (dirty === "*") return true;
  if (dirty && typeof dirty !== "string" && dirty.has(String(id))) return true;
  const removed = pending.removed?.get(key);
  return Boolean(removed && typeof removed !== "string" && removed.has(String(id)));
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

/** Snapshot a document so later in-place cache edits cannot change the diff base. */
function cloneDocument(doc) {
  if (doc == null) return doc;
  if (doc instanceof Date) return new Date(doc.getTime());
  if (Array.isArray(doc)) return doc.map(cloneDocument);
  if (typeof doc === "object") {
    // Do not use structuredClone here: the live store is a mutation-tracking
    // Proxy, and structuredClone throws "could not be cloned" on its handles.
    const out = {};
    for (const key of Object.keys(doc)) out[key] = cloneDocument(doc[key]);
    return out;
  }
  return doc;
}

function cloneSplitStore(source) {
  const out = new Map();
  for (const [name, docs] of source) {
    const copy = new Map();
    for (const [id, doc] of docs) copy.set(id, cloneDocument(doc));
    out.set(name, copy);
  }
  return out;
}

function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

/**
 * P0-06: compute the Mongo update for one document instead of replacing it.
 *
 * Two instances that edit different fields of the same wallet now merge: each
 * flush only writes the paths it changed. Arrays are replaced wholesale, and a
 * field changed by both instances is still last-writer-wins, which the register
 * records explicitly.
 */
export function diffDocument(before, after) {
  const set = {};
  const unset = {};

  function walk(prev, next, path) {
    if (next === undefined) {
      if (prev !== undefined) unset[path] = "";
      return;
    }
    if (prev instanceof Date || next instanceof Date) {
      const prevTime = prev instanceof Date ? prev.getTime() : null;
      const nextTime = next instanceof Date ? next.getTime() : null;
      if (prevTime !== nextTime) set[path] = next;
      return;
    }
    if (!isPlainRecord(prev) || !isPlainRecord(next)) {
      let same = prev === next;
      if (!same) {
        try {
          same = JSON.stringify(prev) === JSON.stringify(next);
        } catch {
          same = false;
        }
      }
      if (!same) set[path] = next;
      return;
    }
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const key of keys) {
      // Mongo forbids `.` and leading `$` in update paths. Replace the nearest
      // safe parent instead of producing an invalid $set path.
      if (key.includes(".") || key.startsWith("$")) {
        let same = false;
        try {
          same = JSON.stringify(prev[key]) === JSON.stringify(next[key]);
        } catch {
          same = false;
        }
        if (!same) set[path || key] = next;
        continue;
      }
      walk(prev[key], next[key], path ? `${path}.${key}` : key);
    }
  }

  walk(before, after, "");
  // `_id` is immutable; never send it in $set or $unset.
  delete set._id;
  delete unset._id;
  return { set, unset };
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

/** Detect a deployment that cannot run multi-document transactions. */
function isTransactionUnsupported(error) {
  const message = String(error?.message || error);
  return (
    error?.code === 20 ||
    error?.codeName === "IllegalOperation" ||
    /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
      message,
    )
  );
}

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
    // JSON mode has already written the whole snapshot synchronously.
    async flushAtomic() {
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
    // The JSON backend writes synchronously inside persist(), so nothing is ever
    // waiting: there is no window in which an older version could be replayed.
    hasPendingWrite() {
      return false;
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
  // Encoded documents as of the last successful write; used by diffDocument to
  // send only changed paths instead of replacing the whole document.
  let lastDocs = new Map();
  // P0-06: Mongo documents carry an integer `__rev`. A writer only updates the
  // revision it last read; a mismatch triggers a three-way field merge.
  const docRevisions = new Map();
  let fieldConflicts = 0;
  let lastFieldConflict = null;
  // Per-document changes produced by the mutation tracker. `fullSync` is only
  // used for a caller that did not provide hints (tests, migrations).
  let pendingChanges = null;
  let fullSync = false;
  // Incremented on every persist(). A sync only clears `dirty` if no new
  // mutation arrived while it was writing, otherwise a write that lands during
  // an in-flight flush would be swallowed.
  let version = 0;
  let timer = null;
  let flushing = false;
  let dirty = false;
  let dirtySince = 0;
  let pendingFlush = Promise.resolve();
  let lastError = null;
  let connected = false;
  let changeStream = null;
  let changeHandler = null;
  let watching = false;

  const collectionNames = [...new Set(STORE_COLLECTIONS.map((descriptor) => descriptor.collection))];

  function collectionFor(name) {
    return db.collection(name);
  }

  function revisionKey(collection, id) {
    return `${collection}\u0000${id}`;
  }

  function revisionOf(collection, id) {
    return docRevisions.get(revisionKey(collection, id)) || 0;
  }

  const descriptorByCollection = new Map(
    STORE_COLLECTIONS.map((descriptor) => [descriptor.collection, descriptor]),
  );

  function emptyBatch() {
    return { dirty: new Map(), removed: new Map() };
  }

  function mergePending(next, current) {
    if (!next) return current;
    const target = current || emptyBatch();
    for (const [key, value] of next.dirty || []) {
      if (value === "*") target.dirty.set(key, "*");
      else if (target.dirty.get(key) !== "*") {
        if (!target.dirty.has(key)) target.dirty.set(key, new Set());
        for (const id of value) target.dirty.get(key).add(id);
      }
    }
    for (const [key, ids] of next.removed || []) {
      if (target.dirty.get(key) === "*") continue;
      if (!target.removed.has(key)) target.removed.set(key, new Set());
      for (const id of ids) target.removed.get(key).add(id);
    }
    return target;
  }

  // Documents whose newest version is inside the batch currently being written.
  // The pending batch leaves `pendingChanges` when a flush starts, so without
  // this a change-stream echo arriving mid-flush would look "uncontested" and
  // roll the document back to the version that flush is replacing.
  let writingIds = new Map();

  function takeBatch() {
    const batch = { changes: pendingChanges, full: fullSync };
    pendingChanges = null;
    fullSync = false;
    return batch;
  }

  function restoreBatch(batch) {
    pendingChanges = mergePending(batch.changes, pendingChanges);
    fullSync = fullSync || batch.full;
  }

  async function syncNow(options = {}) {
    const startVersion = version;
    const batch = takeBatch();
    if (!batch.changes && !batch.full) {
      dirty = false;
      dirtySince = 0;
      return;
    }

    const fullCollections = new Set(batch.full ? collectionNames : []);
    let upserts = new Map();
    let deletions = new Map();
    if (batch.changes) {
      const collected = collectChangedDocuments(store, batch.changes);
      upserts = collected.upserts;
      deletions = collected.deletions;
      for (const name of collected.full) fullCollections.add(name);
    }

    // Structural/replaced collections fall back to a diff for that collection
    // only, never for the whole store.
    for (const name of fullCollections) {
      const descriptor = descriptorByCollection.get(name);
      const current = new Map([[name, splitCollection(store, descriptor)]]);
      const previous = new Map([[name, lastSynced.get(name) || new Map()]]);
      const diff = diffCollections(current, previous);
      upserts.set(name, diff.upserts.get(name) || []);
      deletions.set(name, diff.deletions.get(name) || []);
    }

    // Snapshot the batch before the first await. The mutation-tracker returns
    // live nested references, so without this a request that mutates the same
    // document while the flush is in flight would leak into the "before" image
    // and turn the actual write into a no-op.
    for (const [name, docs] of upserts) {
      if (docs.length) upserts.set(name, docs.map(cloneDocument));
    }

    const writes = [];
    const writeResults = new Map();
    for (const [name, docs] of upserts) {
      if (docs.length) {
        writes.push(async (session) => {
          const result = await writeCollection(name, docs, session);
          writeResults.set(name, result);
        });
      }
    }
    for (const [name, ids] of deletions) {
      if (ids.length) {
        writes.push((session) =>
          collectionFor(name).deleteMany(
            { _id: { $in: ids } },
            session ? { session } : undefined,
          ),
        );
      }
    }

    // P1-05: a reminder touches careLinks/messages/outbox together. Running the
    // whole pending batch inside one session means either every document lands
    // or none does, so a granted/queued reminder cannot half-exist.
    async function runWrites(useTransaction) {
      if (!writes.length) return;
      writeResults.clear();
      if (!useTransaction) {
        await Promise.all(writes.map((write) => write(null)));
        return;
      }
      const session = client.startSession();
      try {
        await session.withTransaction(
          async () => {
            writeResults.clear();
            for (const write of writes) await write(session);
          },
          { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
        );
      } finally {
        await session.endSession();
      }
    }

    // Everything about to be written is "pending" until the write resolves.
    writingIds = new Map();
    for (const [name, docs] of upserts) {
      if (!docs.length) continue;
      writingIds.set(name, new Set(docs.map((doc) => String(doc._id))));
    }
    for (const [name, ids] of deletions) {
      if (!ids.length) continue;
      if (!writingIds.has(name)) writingIds.set(name, new Set());
      for (const id of ids) writingIds.get(name).add(String(id));
    }

    try {
      await runWrites(Boolean(options.atomic));
    } catch (error) {
      // A standalone mongod (or a shared tier without transactions) must not
      // turn a reminder into a 500. Aborted transactions wrote nothing, and the
      // retried writes are upserts/deletes by _id, so this fallback is safe.
      if (options.atomic && isTransactionUnsupported(error)) {
        log(
          `[store] MongoDB deployment does not support transactions (${error?.message || error}); writing this batch without one.`,
        );
        try {
          await runWrites(false);
        } catch (retryError) {
          restoreBatch(batch);
          throw retryError;
        }
      } else {
        restoreBatch(batch);
        throw error;
      }
    }

    // Only advance the watermark after every write succeeded. A conflict can
    // resolve to a different document than the local writer proposed (or to a
    // remote deletion), so the watermarks come from the resolved docs, not from
    // the local cache.
    for (const name of fullCollections) {
      if (!writeResults.has(name)) {
        lastDocs.set(name, new Map());
        lastSynced.set(name, new Map());
      }
    }
    for (const [name, result] of writeResults) {
      if (fullCollections.has(name)) {
        const docs = new Map();
        for (const [id, doc] of result.docs) if (doc) docs.set(id, doc);
        lastDocs.set(name, docs);
        const marks = new Map();
        for (const [id, doc] of docs) marks.set(id, fingerprint(doc));
        lastSynced.set(name, marks);
      } else {
        if (!lastDocs.has(name)) lastDocs.set(name, new Map());
        if (!lastSynced.has(name)) lastSynced.set(name, new Map());
        const docs = lastDocs.get(name);
        const marks = lastSynced.get(name);
        for (const [id, doc] of result.docs) {
          if (doc) {
            docs.set(id, doc);
            marks.set(id, fingerprint(doc));
          } else {
            docs.delete(id);
            marks.delete(id);
          }
        }
        for (const [id, revision] of result.revisions) {
          docRevisions.set(revisionKey(name, id), revision);
        }
      }
    }
    for (const [name, ids] of deletions) {
      const map = lastDocs.get(name);
      if (map) for (const id of ids) map.delete(id);
      const marks = lastSynced.get(name);
      if (marks) for (const id of ids) marks.delete(id);
      for (const id of ids) docRevisions.delete(revisionKey(name, id));
    }
    // Full-collection results may have resolved docs too; commit their revisions
    // after the collection replacement above.
    for (const [name, result] of writeResults) {
      if (!fullCollections.has(name)) continue;
      for (const [id, revision] of result.revisions) {
        docRevisions.set(revisionKey(name, id), revision);
      }
    }

    writingIds = new Map();
    if (version === startVersion) {
      dirty = false;
      dirtySince = 0;
    } else {
      // A mutation arrived while the write was in flight: keep it dirty and
      // schedule another flush instead of dropping it.
      dirty = true;
      schedule();
    }
    lastError = null;
  }

  function withoutRevision(doc) {
    const { __rev, ...rest } = doc || {};
    return rest;
  }

  function redactConflictPath(path) {
    return String(path)
      .replace(/\[([^\]]+)\]/g, "[id]")
      .split(".")
      .map((part) => (/^\d{5,}$/.test(part) || /^[0-9a-f]{16,}$/i.test(part) ? ":id" : part))
      .join(".");
  }

  function recordFieldConflicts(name, conflicts) {
    if (!conflicts.length) return;
    fieldConflicts += conflicts.length;
    const paths = [...new Set(conflicts.map((item) => redactConflictPath(item.path)))].slice(0, 8);
    lastFieldConflict = {
      collection: name,
      paths,
      at: new Date().toISOString(),
    };
    // Never log document ids, values or phone-keyed path segments.
    log(`[store] resolved ${conflicts.length} concurrent field write(s) on ${name}: ${paths.join(", ")}`);
  }

  /**
   * Write one collection with optimistic document revisions.
   *
   * Fast path: one bulkWrite, every document guarded by the `__rev` we read.
   * If any guard misses, the document is re-read and three-way merged, then
   * retried at the new revision. The function returns the resolved documents
   * (which may differ from the local ones) so the watermarks reflect the real
   * database state.
   */
  async function writeCollection(name, docs, session) {
    const previous = lastDocs.get(name) || new Map();
    const resolved = new Map();
    const revisions = new Map();
    const byId = new Map();
    for (const doc of docs) byId.set(String(doc._id), doc);

    let pending = [...byId.values()].map((local) => {
      const base = previous.get(local._id) || null;
      return {
        local,
        base,
        baseRev: base ? revisionOf(name, local._id) : 0,
      };
    });

    for (let round = 0; round < 4 && pending.length; round += 1) {
      const operations = [];
      const noops = [];
      const noopIds = new Set();

      for (const item of pending) {
        if (!item.base) {
          operations.push({
            replaceOne: {
              filter: { _id: item.local._id, __rev: { $exists: false } },
              replacement: { ...item.local, __rev: 1 },
              upsert: true,
            },
          });
          continue;
        }
        const { set, unset } = diffDocument(item.base, item.local);
        if (!Object.keys(set).length && !Object.keys(unset).length) {
          noops.push(item);
          noopIds.add(String(item.local._id));
          continue;
        }
        const update = { $set: { ...set, __rev: item.baseRev + 1 } };
        if (Object.keys(unset).length) update.$unset = unset;
        const filter =
          item.baseRev === 0
            ? { _id: item.local._id, $or: [{ __rev: 0 }, { __rev: { $exists: false } }] }
            : { _id: item.local._id, __rev: item.baseRev };
        operations.push({ updateOne: { filter, update } });
      }

      for (const item of noops) {
        resolved.set(String(item.local._id), cloneDocument(item.local));
        revisions.set(String(item.local._id), item.baseRev);
      }
      // No-ops are settled; only documents with an update operation go through
      // the conflict/retry loop.
      pending = pending.filter((item) => !noopIds.has(String(item.local._id)));
      if (!operations.length) break;

      let result;
      try {
        result = await collectionFor(name).bulkWrite(operations, {
          ordered: false,
          ...(session ? { session } : {}),
        });
      } catch (error) {
        // A duplicate key means another instance inserted the same id first.
        // Inside a transaction the server has already aborted it, so let the
        // driver's transaction retry start from a clean snapshot.
        if (session || (error?.code !== 11000 && !error?.writeErrors?.some((item) => item.code === 11000))) {
          throw error;
        }
        result = { matchedCount: 0, upsertedCount: 0 };
      }

      const matched = (result.matchedCount || 0) + (result.upsertedCount || 0);
      if (matched >= operations.length) {
        for (const item of pending) {
          resolved.set(String(item.local._id), cloneDocument(item.local));
          revisions.set(String(item.local._id), item.base ? item.baseRev + 1 : 1);
        }
        pending = [];
        break;
      }

      // At least one revision guard missed. Re-read just this batch and merge
      // the local intent over the committed remote document.
      const ids = pending.map((item) => item.local._id);
      const currentDocs = await collectionFor(name)
        .find({ _id: { $in: ids } }, session ? { session } : undefined)
        .toArray();
      const currentById = new Map(currentDocs.map((doc) => [String(doc._id), doc]));
      const next = [];

      for (const item of pending) {
        const current = currentById.get(String(item.local._id));
        if (!current) {
          if (!item.base) {
            // Insert missed without a duplicate; retry it next round.
            next.push(item);
          } else {
            // Another instance deleted the document, and a remote delete wins.
            resolved.set(String(item.local._id), null);
            revisions.delete(String(item.local._id));
          }
          continue;
        }

        const currentRev = Number(current.__rev) || 0;
        const { document, conflicts } = mergeDocument(
          item.base || {},
          item.local,
          withoutRevision(current),
        );
        recordFieldConflicts(name, conflicts);
        const merged = { ...document, _id: item.local._id };

        if (deepEqual(withoutRevision(current), withoutRevision(merged))) {
          resolved.set(String(item.local._id), cloneDocument(merged));
          revisions.set(String(item.local._id), currentRev);
          continue;
        }
        next.push({
          local: merged,
          base: withoutRevision(current),
          baseRev: currentRev,
        });
      }
      pending = next;
    }

    if (pending.length) {
      throw new Error(
        `concurrent writes to ${name} did not settle after 4 attempts; the batch will retry`,
      );
    }
    return { docs: resolved, revisions };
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

  function flush(options = {}) {
    pendingFlush = pendingFlush.then(
      async () => {
        if (!connected || !dirty || flushing) return;
        flushing = true;
        try {
          await syncNow(options);
        } catch (error) {
          lastError = String(error?.message || error);
          dirty = true; // stays dirty; the next persist() schedules a retry
          dirtySince = 0; // avoid a tight retry loop against a down database
          log(`[store] Mongo sync failed (will retry on the next change): ${lastError}`);
          // An atomic caller must see the failure: it is about to perform an
          // irreversible side effect (send a message) that depends on the write.
          if (options.atomic) throw error;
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
      let lastError = null;
      // Atlas can time out a single handshake during a cold start or when two
      // instances boot together. Retry a bounded number of times instead of
      // turning a transient network blip into a failed deployment.
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        client = new MongoClient(uri, {
          serverSelectionTimeoutMS: 15000,
          connectTimeoutMS: 15000,
          retryWrites: true,
        });
        try {
          await client.connect();
          db = client.db(dbName);
          await db.command({ ping: 1 });
          connected = true;
          log(`[store] Connected to MongoDB database "${dbName}".`);
          return true;
        } catch (error) {
          lastError = error;
          connected = false;
          db = null;
          try {
            await client.close();
          } catch {
            // The failed handle is unusable; the next attempt gets a fresh one.
          }
          client = null;
          if (attempt < 3) {
            log(
              `[store] MongoDB connection attempt ${attempt} failed (${error?.message || error}); retrying.`,
            );
            await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
          }
        }
      }
      throw lastError;
    },

    async readRaw() {
      const result = new Map();
      let total = 0;
      docRevisions.clear();
      // Boot reads every collection. Run them concurrently: on a remote Atlas
      // cluster a sequential 20-collection read adds up to tens of seconds.
      const entries = await Promise.all(
        collectionNames.map(async (name) => [name, await collectionFor(name).find({}).toArray()]),
      );
      for (const [name, docs] of entries) {
        total += docs.length;
        result.set(name, docs);
        for (const doc of docs) {
          if (doc?._id == null) continue;
          const revision = Number(doc.__rev);
          docRevisions.set(revisionKey(name, String(doc._id)), Number.isFinite(revision) ? revision : 0);
        }
      }
      if (!total) return null; // empty database -> caller seeds / starts empty
      const snapshot = mergeCollections(result);
      // Seed the watermark before the server heals/seeds anything, so the first
      // write only touches the documents that actually changed.
      lastSynced = fingerprintCollections(splitStore(snapshot));
      lastDocs = cloneSplitStore(splitStore(snapshot));
      return snapshot;
    },

    persist(liveStore, changes) {
      store = liveStore;
      version += 1;
      if (changes) {
        pendingChanges = mergePending(changes, pendingChanges);
      } else if (!pendingChanges) {
        fullSync = true;
      }
      dirty = true;
      schedule();
    },

    onRemoteChange(handler) {
      changeHandler = typeof handler === "function" ? handler : null;
    },

    async startWatching() {
      if (!connected || !changeHandler || changeStream) return watching;
      try {
        changeStream = db.watch([], { fullDocument: "updateLookup" });
        changeStream.on("change", (change) => {
          const collection = change?.ns?.coll;
          const id = change?.documentKey?._id;
          if (!collection || id == null) return;
          // Deliberately do not advance the local revision here. `__rev` must
          // stay tied to the document in `lastDocs`; advancing it on a remote
          // change would make the next local write believe it already read the
          // remote version and skip conflict detection. The next write uses the
          // old guard, misses, and merges against the current document.
          try {
            changeHandler({
              collection,
              id: String(id),
              operationType: change.operationType,
              document: change.fullDocument || null,
            });
          } catch (error) {
            log(`[store] change-stream apply failed for ${collection}: ${error?.message || error}`);
          }
        });
        changeStream.on("error", (error) => {
          watching = false;
          changeStream = null;
          log(`[store] change stream stopped: ${error?.message || error}`);
        });
        watching = true;
        log("[store] change stream watching for writes from other instances.");
        return true;
      } catch (error) {
        watching = false;
        changeStream = null;
        log(
          `[store] change stream unavailable (${error?.message || error}); continuing with a single-instance cache.`,
        );
        return false;
      }
    },

    flush,
    flushAtomic: () => flush({ atomic: true }),

    async createIndexes() {
      // Index creation is idempotent, and on a remote Atlas cluster a sequential
      // list adds seconds per index to every cold start. Build them concurrently.
      const results = await Promise.all(
        STORE_INDEXES.map(async (spec) => {
          try {
            await collectionFor(spec.collection).createIndex(spec.keys, spec.options);
            return `${spec.collection}.${spec.options.name}`;
          } catch (error) {
            // A conflicting index usually means corrupt/duplicate data: surface
            // it loudly but still boot the API.
            log(`[store] Index ${spec.options.name} on ${spec.collection} failed: ${error?.message || error}`);
            return null;
          }
        }),
      );
      return results.filter(Boolean);
    },

    async close() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (changeStream) {
        try {
          await changeStream.close();
        } catch {
          // The client may already be closing; nothing else to do.
        }
        changeStream = null;
        watching = false;
      }
      await flush();
      if (client) await client.close();
      connected = false;
    },

    /**
     * Is a newer version of this document still waiting to be written?
     * A change-stream event must not be applied while the answer is yes.
     */
    hasPendingWrite(collection, id) {
      const descriptor = descriptorByCollection.get(collection);
      if (!descriptor) return false;
      if (hasPendingLocalChange(pendingChanges, descriptor.key, id)) return true;
      const inFlight = writingIds.get(collection);
      return Boolean(inFlight && inFlight.has(String(id)));
    },

    collectionFor(name) {
      if (!connected || !db) return null;
      return db.collection(name);
    },

    describe() {
      return {
        mode: "mongo",
        db: dbName,
        connected,
        watching,
        pendingWrites: dirty,
        lastError,
        fieldConflicts,
        lastFieldConflict,
        revisionedDocuments: docRevisions.size,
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
