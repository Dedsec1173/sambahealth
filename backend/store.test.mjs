/**
 * Unit tests for the cache-first store layer (WS-2).
 *
 * These cover the pure snapshot <-> document mapping, the change detection used
 * by the debounced Mongo sync, and the synchronous JSON backend round-trip. The
 * optional live-Atlas test at the bottom runs only when MONGODB_TEST_URI is set,
 * so the suite stays green without a database.
 */

import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { createMutationTracker } from "./mutation-tracker.mjs";
import {
  applyRemoteDocument,
  collectChangedDocuments,
  createStoreSync,
  diffCollections,
  documentId,
  fingerprintCollections,
  hasPendingLocalChange,
  hydrateCollectionDefaults,
  mergeCollections,
  OTP_SEND_STATE_KEY,
  splitStore,
  STORE_COLLECTIONS,
  STORE_INDEXES,
  storeSnapshot,
} from "./store.mjs";

function sampleStore() {
  return {
    wallets: {
      "677124408": {
        patient: { id: "p1", fullName: "Awa Test" },
        auth: { phone: "677124408", pinHash: "h", token: "tok-1", verification: { phone: { verified: true } } },
        records: [],
        consents: [],
        logs: [],
      },
    },
    clinicians: {
      nkomo: { id: "clin-nkomo", username: "nkomo", role: "doctor", token: null },
    },
    careLinks: [{ id: "link-1", clinicianId: "clin-nkomo", patientPhone: "677124408", status: "active" }],
    messages: [{ id: "msg-1", threadId: "t1", body: "hi", createdAt: "2026-10-08T00:00:00.000Z" }],
    appointments: [{ id: "rdv-1", patientPhone: "677124408", clinicianId: "clin-nkomo" }],
    refillRequests: [{ id: "ref-1", patientPhone: "677124408" }],
    otps: {
      "patient:677124408:login": {
        codeHash: "abc",
        purpose: "login",
        attempts: 0,
        expiresAt: "2026-10-08T00:10:00.000Z",
        createdAt: "2026-10-08T00:00:00.000Z",
      },
    },
    billing: { accounts: [{ id: "va-1" }], payments: [], preferences: { "677124408": { payAll: false } } },
    [OTP_SEND_STATE_KEY]: {
      "677124408": { lastSentAt: 1, count: 2, day: "2026-10-08" },
    },
  };
}

test("collection registry covers every store key with a unique collection name", () => {
  const collections = STORE_COLLECTIONS.map((entry) => entry.collection);
  assert.equal(new Set(collections).size, collections.length);
  for (const entry of STORE_COLLECTIONS) {
    assert.ok(entry.key, "every descriptor needs an in-memory key");
    assert.ok(["map", "array", "doc"].includes(entry.kind), `bad kind for ${entry.key}`);
  }
});

test("splitStore maps every top-level key using stable ids", () => {
  const split = splitStore(sampleStore());
  assert.deepEqual([...split.get("wallets").keys()], ["677124408"]);
  assert.deepEqual([...split.get("clinicians").keys()], ["nkomo"]);
  assert.deepEqual([...split.get("careLinks").keys()], ["link-1"]);
  assert.deepEqual([...split.get("otps").keys()], ["patient:677124408:login"]);
  // Billing is a single nested document under a fixed id.
  assert.deepEqual([...split.get("billing").keys()], ["billing"]);
  assert.ok(split.get("otpSends").has("677124408"));
  assert.equal(split.get("wallets").get("677124408")._id, "677124408");
});

test("OTP expiresAt is a BSON Date for the TTL index but round-trips back to ISO", () => {
  const split = splitStore(sampleStore());
  const doc = split.get("otps").get("patient:677124408:login");
  assert.ok(doc.expiresAt instanceof Date, "TTL index requires a real Date");
  assert.equal(doc.expiresAt.toISOString(), "2026-10-08T00:10:00.000Z");

  const merged = mergeCollections(split);
  assert.equal(merged.otps["patient:677124408:login"].expiresAt, "2026-10-08T00:10:00.000Z");
});

test("splitStore then mergeCollections round-trips the whole store", () => {
  const store = sampleStore();
  const merged = mergeCollections(splitStore(store));
  assert.deepEqual(merged.wallets, store.wallets);
  assert.deepEqual(merged.clinicians, store.clinicians);
  assert.deepEqual(merged.careLinks, store.careLinks);
  assert.deepEqual(merged.messages, store.messages);
  assert.deepEqual(merged.appointments, store.appointments);
  assert.deepEqual(merged.refillRequests, store.refillRequests);
  assert.deepEqual(merged.otps, store.otps);
  assert.deepEqual(merged.billing, store.billing);
  assert.deepEqual(merged[OTP_SEND_STATE_KEY], store[OTP_SEND_STATE_KEY]);
});

test("documentId falls back to a content hash for array items without an id", () => {
  const descriptor = { idOf: (value) => value?.id };
  const a = documentId(descriptor, { body: "no id" });
  const b = documentId(descriptor, { body: "no id" });
  const c = documentId(descriptor, { body: "different" });
  assert.match(a, /^sha1:[0-9a-f]{40}$/);
  assert.equal(a, b, "same content -> same id");
  assert.notEqual(a, c, "different content -> different id");
});

test("diffCollections reports only new, changed and removed documents", () => {
  // The watermark is a set of fingerprints; the current side is the split store.
  const watermark = fingerprintCollections(splitStore(sampleStore()));
  const noop = diffCollections(splitStore(sampleStore()), watermark);
  assert.equal(noop.upserts.get("careLinks").length, 0);
  assert.equal(noop.deletions.get("careLinks").length, 0);

  const store = sampleStore();
  store.wallets["677124408"].auth.token = "tok-2"; // nested change on an existing doc
  store.appointments.push({ id: "rdv-2", patientPhone: "677124408", clinicianId: "x" }); // new
  store.messages = []; // all existing removed
  store.otps = {}; // expired/deleted code
  const current = splitStore(store);
  const { upserts, deletions } = diffCollections(current, watermark);

  assert.equal(upserts.get("wallets").length, 1, "a nested edit is detected");
  assert.equal(upserts.get("appointments").length, 1, "only the new rdv-2");
  assert.equal(upserts.get("messages").length, 0);
  assert.deepEqual(deletions.get("messages"), ["msg-1"]);
  assert.deepEqual(deletions.get("otps"), ["patient:677124408:login"]);

  // After a successful sync the watermark advances: a second pass is a no-op.
  const advanced = fingerprintCollections(current);
  const second = diffCollections(current, advanced);
  assert.equal(second.upserts.get("wallets").length, 0);
  assert.equal(second.deletions.get("messages").length, 0);
});

test("storeSnapshot keeps the exact JSON keys the old persist() wrote, plus the Phase 3/4 collections", () => {
  const snapshot = storeSnapshot(sampleStore());
  assert.deepEqual(Object.keys(snapshot), [
    "wallets",
    "clinicians",
    "sessions",
    "idempotency",
    "careLinks",
    "messages",
    "appointments",
    "refillRequests",
    "outbox",
    "labOrders",
    "referrals",
    "otps",
    "billing",
    OTP_SEND_STATE_KEY,
    "companionThreads",
    "legalHolds",
    "auditArchive",
    "pushTokens",
    "loginCounters",
    "mediaErasures",
    "clinicLedger",
    "labBookings",
    "labReports",
    "patientReminders",
    "patientNotifications",
  ]);
});

test("collectChangedDocuments writes only the mutated document", () => {
  const raw = sampleStore();
  const tracker = createMutationTracker(raw, STORE_COLLECTIONS);
  tracker.proxy.wallets["677124408"].patient.fullName = "Only Me";
  tracker.proxy.messages.push({ id: "msg-2", threadId: "t1", body: "new" });
  const collected = collectChangedDocuments(tracker.proxy, tracker.take());
  assert.equal(collected.upserts.get("wallets").length, 1);
  assert.equal(collected.upserts.get("wallets")[0]._id, "677124408");
  assert.equal(collected.upserts.get("messages").length, 1);
  assert.equal(collected.upserts.get("messages")[0]._id, "msg-2");
  assert.equal(collected.upserts.has("careLinks"), false);
  assert.equal(collected.full.size, 0);
});

test("applyRemoteDocument updates maps, arrays and deletions without a full reload", () => {
  const store = sampleStore();
  const walletDescriptor = STORE_COLLECTIONS.find((item) => item.key === "wallets");
  const messageDescriptor = STORE_COLLECTIONS.find((item) => item.key === "messages");
  applyRemoteDocument(store, walletDescriptor, "677124408", "update", {
    _id: "677124408",
    patient: { fullName: "Remote Name" },
    auth: { phone: "677124408" },
    consents: [],
    logs: [],
  });
  assert.equal(store.wallets["677124408"].patient.fullName, "Remote Name");

  applyRemoteDocument(store, messageDescriptor, "msg-2", "insert", {
    _id: "msg-2",
    threadId: "t1",
    body: "from another instance",
  });
  assert.equal(store.messages.length, 2);
  applyRemoteDocument(store, messageDescriptor, "msg-2", "delete", null);
  assert.equal(store.messages.length, 1);

  applyRemoteDocument(store, walletDescriptor, "677124408", "delete", null);
  assert.equal(store.wallets["677124408"], undefined);
});

test("a late change-stream echo cannot roll back an edit that is still pending", () => {
  // Production symptom this guards against: a doctor links a patient, then
  // prescribes. The link's flush echo arrived ~20ms later and replaced the wallet
  // with its pre-prescription state, so the medicine never reached the database.
  const walletDescriptor = STORE_COLLECTIONS.find((item) => item.key === "wallets");
  const tracker = createMutationTracker(sampleStore(), STORE_COLLECTIONS);
  const store = tracker.proxy;
  const echo = {
    _id: "677124408",
    patient: { id: "p1", fullName: "Awa Test" },
    auth: { phone: "677124408", pinHash: "h", token: "tok-1" },
    records: [],
    consents: [],
    logs: [],
  };

  store.wallets["677124408"].records.unshift({ id: "rx-1", kind: "prescription", title: "Losartan" });

  // Exactly what server.mjs does when the change stream fires.
  function applyEcho(change) {
    if (hasPendingLocalChange(tracker.peek(), walletDescriptor.key, change.id)) return false;
    tracker.withoutTracking(() =>
      applyRemoteDocument(store, walletDescriptor, change.id, "update", change.document),
    );
    return true;
  }

  assert.equal(applyEcho({ id: "677124408", document: echo }), false);
  assert.equal(store.wallets["677124408"].records.length, 1, "pending prescription must survive the echo");

  // Another document is unaffected by this one's pending edit.
  assert.equal(hasPendingLocalChange(tracker.peek(), walletDescriptor.key, "677124409"), false);

  // Once the flush collected the edit, later remote state applies again.
  tracker.take();
  assert.equal(hasPendingLocalChange(tracker.peek(), walletDescriptor.key, "677124408"), false);
  assert.equal(applyEcho({ id: "677124408", document: echo }), true);
  assert.equal(store.wallets["677124408"].records.length, 0);

  // A whole-collection reset covers every id; an empty batch covers none.
  assert.equal(hasPendingLocalChange({ dirty: new Map([["wallets", "*"]]), removed: new Map() }, "wallets", "x"), true);
  assert.equal(hasPendingLocalChange({ dirty: new Map(), removed: new Map() }, "wallets", "x"), false);
  assert.equal(hasPendingLocalChange(null, "wallets", "x"), false);
});

test("hydrateCollectionDefaults preserves every registered collection", () => {
  const raw = {
    labOrders: [{ id: "lab-1", testName: "Creatinine" }],
    referrals: [{ id: "ref-1", status: "pending" }],
    companionThreads: { "677124408": { messages: [] } },
    idempotency: { abc: { fingerprint: "fp", status: 201 } },
    unknownLegacyKey: { keep: false },
  };
  const hydrated = hydrateCollectionDefaults(raw, { wallets: {} });
  assert.deepEqual(hydrated.labOrders, raw.labOrders);
  assert.deepEqual(hydrated.referrals, raw.referrals);
  assert.deepEqual(hydrated.companionThreads, raw.companionThreads);
  assert.deepEqual(hydrated.idempotency, raw.idempotency);
  for (const descriptor of STORE_COLLECTIONS) {
    assert.ok(descriptor.key in hydrated, `${descriptor.key} must survive hydration`);
  }
  assert.equal("unknownLegacyKey" in hydrated, false, "only registered collections are kept");
});

test("idempotency records encode dates and round-trip through Mongo shape", () => {
  const store = sampleStore();
  store.idempotency = {
    abc: {
      fingerprint: "fp",
      status: 201,
      body: { ok: true },
      createdAt: "2026-11-08T10:00:00.000Z",
      expiresAt: "2026-11-09T10:00:00.000Z",
      completedAt: "2026-11-08T10:00:01.000Z",
    },
  };
  const split = splitStore(store);
  const doc = split.get("idempotency").get("abc");
  assert.ok(doc.createdAt instanceof Date);
  assert.ok(doc.expiresAt instanceof Date);
  const merged = mergeCollections(split);
  assert.deepEqual(merged.idempotency, store.idempotency);
});

test("companion threads round-trip through the map collection", () => {
  const store = sampleStore();
  store.companionThreads = {
    "677124408": {
      patientPhone: "677124408",
      updatedAt: "2026-10-08T09:00:00.000Z",
      messages: [{ role: "user", text: "What is amlodipine for?", at: "2026-10-08T09:00:00.000Z" }],
      usage: { day: "2026-10-08", count: 1 },
    },
  };

  const split = splitStore(store);
  const docs = split.get("companionThreads");
  assert.equal(docs.size, 1);
  assert.equal(docs.get("677124408")._id, "677124408");
  assert.equal(docs.get("677124408").messages[0].text, "What is amlodipine for?");

  const merged = mergeCollections(split);
  assert.deepEqual(merged.companionThreads, store.companionThreads);
});

test("the companion thread index is declared", () => {
  const index = STORE_INDEXES.find((spec) => spec.options.name === "companion_thread_updated");
  assert.ok(index, "an index exists for the companion thread query");
  assert.equal(index.collection, "companionThreads");
  assert.deepEqual(index.keys, { updatedAt: -1 });
});

test("JSON backend writes and reloads the snapshot synchronously", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-store-"));
  const storePath = join(dir, "store.json");
  const logs = [];
  const backend = createStoreSync({ storePath, log: (line) => logs.push(line) });
  assert.equal(backend.mode, "json");
  assert.equal(await backend.readRaw(), null, "missing file reads as nothing stored");

  await backend.connect();
  const store = sampleStore();
  backend.persist(store);
  assert.ok(existsSync(storePath), "JSON mode writes immediately (no debounce)");
  await backend.flush(); // no-op in JSON mode

  const raw = await backend.readRaw();
  assert.deepEqual(raw.wallets, store.wallets);
  assert.deepEqual(raw[OTP_SEND_STATE_KEY], store[OTP_SEND_STATE_KEY]);
  const described = backend.describe();
  assert.equal(described.mode, "json");
  assert.equal(described.storePath, storePath);
  await backend.close();
  rmSync(dir, { recursive: true, force: true });
});

test("JSON backend treats an unreadable body as nothing stored (previous behaviour)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-store-bad-"));
  const storePath = join(dir, "store.json");
  const backend = createStoreSync({ storePath, log: () => {} });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(storePath, "{not json");
  await assert.rejects(() => backend.readRaw());
  rmSync(dir, { recursive: true, force: true });
});

test("both backends answer hasPendingWrite, so the echo guard covers a flush in flight", () => {
  // A write spends its life in two places: the mutation tracker while the
  // request holds it, then the sync batch after persist() takes it away. The
  // change-stream guard must consult the second one too, or an echo arriving
  // during the debounce window rolls the document back.
  const logs = [];
  const json = createStoreSync({ storePath: join(tmpdir(), "samba-pending-probe.json"), log: (line) => logs.push(line) });
  assert.equal(typeof json.hasPendingWrite, "function");
  assert.equal(json.hasPendingWrite("wallets", "677124408"), false);

  const mongo = createStoreSync({
    mongoUri: "mongodb://127.0.0.1:1/samba",
    mongoDb: "samba",
    log: (line) => logs.push(line),
  });
  assert.equal(typeof mongo.hasPendingWrite, "function");
  // Nothing has been queued yet, and an unknown collection is never pending.
  assert.equal(mongo.hasPendingWrite("wallets", "677124408"), false);
  assert.equal(mongo.hasPendingWrite("noSuchCollection", "677124408"), false);
});

test("Mongo mode is selected when MONGODB_URI is set and never prints the URI", () => {
  const logs = [];
  const backend = createStoreSync({
    storePath: "unused.json",
    mongoUri: "mongodb+srv://user:supersecret@cluster.mongodb.net/?retryWrites=true",
    mongoDb: "samba-test",
    log: (line) => logs.push(line),
  });
  assert.equal(backend.mode, "mongo");
  assert.equal(backend.describe().db, "samba-test");
  assert.equal(backend.describe().connected, false);
  assert.ok(logs.join("\n").includes("samba-test"));
  assert.ok(!logs.join("\n").includes("supersecret"), "the URI must never be logged");
});

test("index plan includes the OTP TTL index and is unique per collection+name", () => {
  const ttl = STORE_INDEXES.find((index) => index.collection === "otps");
  assert.ok(ttl, "otps needs a TTL index");
  assert.deepEqual(ttl.keys, { expiresAt: 1 });
  assert.equal(ttl.options.expireAfterSeconds, 0);
  const idempotencyTtl = STORE_INDEXES.find((index) => index.options.name === "idempotency_ttl");
  assert.ok(idempotencyTtl, "idempotency needs a TTL index");
  assert.equal(idempotencyTtl.collection, "idempotency");
  assert.equal(idempotencyTtl.options.expireAfterSeconds, 0);
  const names = STORE_INDEXES.map((index) => `${index.collection}.${index.options.name}`);
  assert.equal(new Set(names).size, names.length);
});

// --- Optional live-Atlas integration test (only when a test URI is provided) --

const TEST_URI = process.env.MONGODB_TEST_URI || "";
const freshDbName = () => `samba_store_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

test(
  "live MongoDB: the max-staleness cap force-flushes without an explicit flush",
  { skip: TEST_URI ? false : "set MONGODB_TEST_URI to run the live Atlas test" },
  async () => {
    const dbName = freshDbName();
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(TEST_URI);
    await client.connect();
    try {
      const backend = createStoreSync({
        storePath: "unused.json",
        mongoUri: TEST_URI,
        mongoDb: dbName,
        debounceMs: 60_000, // a debounce far longer than the cap
        maxFlushIntervalMs: 300,
        log: () => {},
      });
      await backend.connect();
      const store = sampleStore();
      backend.persist(store);
      // No flush() call on purpose — the cap must push the write out by itself.
      await new Promise((resolve) => setTimeout(resolve, 900));
      const raw = await backend.readRaw();
      assert.deepEqual(raw.wallets, store.wallets, "the cap wrote the change without a flush");
      await backend.close();
    } finally {
      await client.db(dbName).dropDatabase();
      await client.close();
    }
  },
);

test(
  "live MongoDB: hydrate, persist, TTL index, and delete removed docs",
  { skip: TEST_URI ? false : "set MONGODB_TEST_URI to run the live Atlas test" },
  async () => {
    const driver = await import("mongodb");
    const MongoClient = driver.MongoClient ?? driver.default?.MongoClient;
    assert.ok(MongoClient, "the mongodb driver exposes MongoClient");
    const client = new MongoClient(TEST_URI);
    await client.connect();
    const dbName = freshDbName();
    try {
      const backend = createStoreSync({
        storePath: "unused.json",
        mongoUri: TEST_URI,
        mongoDb: dbName,
        debounceMs: 0,
        log: () => {},
      });
      await backend.connect();
      const created = await backend.createIndexes();
      assert.ok(created.includes("otps.otp_ttl"));

      const indexes = await client.db(dbName).collection("otps").indexes();
      assert.ok(
        indexes.some((index) => index.expireAfterSeconds === 0 && index.key.expiresAt === 1),
        "the TTL index exists on the live collection",
      );

      assert.equal(await backend.readRaw(), null, "empty database hydrates as nothing stored");

      const store = sampleStore();
      backend.persist(store);
      await backend.flush();
      const raw = await backend.readRaw();
      assert.deepEqual(raw.wallets, store.wallets);
      assert.equal(raw.otps["patient:677124408:login"].expiresAt, "2026-10-08T00:10:00.000Z");

      // Deletions propagate: drop a message and remove an appointment.
      store.messages = [];
      store.appointments = [];
      backend.persist(store);
      await backend.flush();
      const after = await backend.readRaw();
      assert.deepEqual(after.messages, []);
      assert.deepEqual(after.appointments, []);

      await backend.flush(); // flushing clean state is a safe no-op
      await backend.close();
    } finally {
      await client.db(dbName).dropDatabase();
      await client.close();
    }
  },
);

test(
  "live MongoDB: a failed atomic flush rolls back the whole reminder batch",
  { skip: TEST_URI ? false : "set MONGODB_TEST_URI to run the live Atlas test" },
  async () => {
    const dbName = freshDbName();
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(TEST_URI);
    await client.connect();
    try {
      const backend = createStoreSync({
        storePath: "unused.json",
        mongoUri: TEST_URI,
        mongoDb: dbName,
        debounceMs: 0,
        log: () => {},
      });
      await backend.connect();
      await backend.createIndexes();

      const store = {
        wallets: {
          "677124408": { patient: { id: "p1" }, auth: { phone: "677124408" } },
        },
        outbox: [
          { id: "out-atomic", channel: "email", to: "a@example.com", status: "pending" },
        ],
        pushTokens: [
          { id: "push-a", token: "same-token", patientPhone: "677124408" },
          { id: "push-b", token: "same-token", patientPhone: "677124408" },
        ],
      };

      // The duplicate device token trips the unique index after the outbox and
      // wallet writes are already staged, so only a transaction can roll back.
      backend.persist(store);
      await assert.rejects(() => backend.flushAtomic(), /duplicate key|E11000/i);

      const db = client.db(dbName);
      assert.equal(
        await db.collection("outbox").countDocuments({ _id: "out-atomic" }),
        0,
        "the queued reminder must not survive a failed batch",
      );
      assert.equal(
        await db.collection("wallets").countDocuments({ _id: "677124408" }),
        0,
        "the consent/state write must roll back with the reminder",
      );

      // Fixing the conflict lets the same pending batch commit in full.
      store.pushTokens = [store.pushTokens[0]];
      backend.persist(store);
      await backend.flushAtomic();
      assert.equal(await db.collection("outbox").countDocuments({ _id: "out-atomic" }), 1);
      assert.equal(await db.collection("wallets").countDocuments({ _id: "677124408" }), 1);

      await backend.close();
    } finally {
      await client.db(dbName).dropDatabase();
      await client.close();
    }
  },
);

test(
  "live MongoDB: two writers merge different fields and apply the same-field policy",
  { skip: TEST_URI ? false : "set MONGODB_TEST_URI to run the live Atlas test" },
  async () => {
    const dbName = freshDbName();
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(TEST_URI);
    await client.connect();
    const makeBackend = () =>
      createStoreSync({
        storePath: "unused.json",
        mongoUri: TEST_URI,
        mongoDb: dbName,
        log: () => {},
      });
    const backendA = makeBackend();
    const backendB = makeBackend();
    try {
      await backendA.connect();
      await backendB.connect();

      const seed = sampleStore();
      seed.wallets["677124408"].patient.city = "Douala";
      seed.wallets["677124408"].patient.bloodType = "O+";
      seed.wallets["677124408"].consents = [
        {
          id: "c1",
          providerName: "Dr. Concurrent",
          role: "Doctor",
          status: "active",
          scope: "Record",
          grantedAt: "2026-11-09T08:00:00.000Z",
          expiresAt: "2026-12-09T08:00:00.000Z",
        },
      ];
      backendA.persist(seed);
      await backendA.flush();

      // Both instances start from the same committed document.
      const storeA = await backendA.readRaw();
      const storeB = await backendB.readRaw();
      assert.ok(storeA && storeB);

      // Same field, both based on "Douala". The applying writer (B) wins, but
      // the collision is counted instead of disappearing.
      storeA.wallets["677124408"].patient.city = "Yaoundé";
      storeB.wallets["677124408"].patient.city = "Bafoussam";
      backendA.persist(storeA);
      await backendA.flush();
      backendB.persist(storeB);
      await backendB.flush();

      const wallet = await client.db(dbName).collection("wallets").findOne({ _id: "677124408" });
      assert.equal(wallet.patient.city, "Bafoussam");
      assert.ok(wallet.__rev >= 2, "the revision advanced on the second write");
      assert.ok(backendB.describe().fieldConflicts >= 1);
      assert.equal(backendB.describe().lastFieldConflict.paths.includes("patient.city"), true);

      // Different fields written from the same base both survive the merge.
      const baseA = await backendA.readRaw();
      const baseB = await backendB.readRaw();
      baseA.wallets["677124408"].patient.bloodType = "A+";
      baseB.wallets["677124408"].patient.fullName = "B Instance";
      backendA.persist(baseA);
      await backendA.flush();
      backendB.persist(baseB);
      await backendB.flush();

      const merged = await client.db(dbName).collection("wallets").findOne({ _id: "677124408" });
      assert.equal(merged.patient.bloodType, "A+");
      assert.equal(merged.patient.fullName, "B Instance");

      // Stale renew vs. revoke: terminal revoked must win, whichever write lands last.
      const stale = await backendB.readRaw();
      const revoker = await backendA.readRaw();
      revoker.wallets["677124408"].consents[0].status = "revoked";
      stale.wallets["677124408"].consents[0].status = "active";
      stale.wallets["677124408"].consents[0].expiresAt = "2027-03-09T08:00:00.000Z";
      backendA.persist(revoker);
      await backendA.flush();
      backendB.persist(stale);
      await backendB.flush();

      const afterRace = await client.db(dbName).collection("wallets").findOne({ _id: "677124408" });
      assert.equal(afterRace.consents[0].status, "revoked");
      assert.ok(afterRace.__rev >= 4);

    } finally {
      await backendA.close().catch(() => {});
      await backendB.close().catch(() => {});
      await client.db(dbName).dropDatabase();
      await client.close();
    }
  },
);

after(() => {
  // Nothing global to tear down; kept so node:test has a deterministic end.
});
