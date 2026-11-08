import test from "node:test";
import assert from "node:assert/strict";

import { createMutationTracker, mergeChanges } from "./mutation-tracker.mjs";
import { STORE_COLLECTIONS } from "./store.mjs";

function fixture() {
  const raw = {
    wallets: {
      "677124408": {
        patient: { fullName: "Amina", city: "Douala" },
        auth: { phone: "677124408" },
        consents: [],
        logs: [],
      },
      "677000001": { patient: { fullName: "Other" }, auth: { phone: "677000001" }, consents: [], logs: [] },
    },
    clinicians: { nkomo: { id: "clin-nkomo", username: "nkomo" } },
    messages: [{ id: "msg-1", threadId: "t1", body: "one" }],
    careLinks: [{ id: "link-1", clinicianId: "clin-nkomo" }],
    otps: { "patient:1:login": { codeHash: "x" } },
    billing: { accounts: [], payments: [], preferences: {} },
    sessions: [],
    idempotency: {},
    labOrders: [],
    referrals: [],
    appointments: [],
    refillRequests: [],
    companionThreads: {},
    "otp-sends": {},
  };
  const tracker = createMutationTracker(raw, STORE_COLLECTIONS);
  return { store: tracker.proxy, tracker };
}

test("a nested wallet edit marks only that wallet", () => {
  const { store, tracker } = fixture();
  store.wallets["677124408"].patient.city = "Yaoundé";
  const changes = tracker.take();
  assert.deepEqual([...changes.dirty.get("wallets")], ["677124408"]);
  assert.equal(changes.dirty.has("messages"), false);
});

test("an array push marks the new document, not the whole collection", () => {
  const { store, tracker } = fixture();
  store.messages.push({ id: "msg-2", threadId: "t1", body: "two" });
  const changes = tracker.take();
  assert.deepEqual([...changes.dirty.get("messages")], ["msg-2"]);
  assert.equal(changes.dirty.get("messages"), changes.dirty.get("messages"));
});

test("a structural array change falls back to the whole collection", () => {
  const { store, tracker } = fixture();
  store.messages.splice(0, 1);
  const changes = tracker.take();
  assert.equal(changes.dirty.get("messages"), "*");
});

test("map deletion is recorded separately and a later set becomes an upsert", () => {
  const { store, tracker } = fixture();
  delete store.otps["patient:1:login"];
  let changes = tracker.take();
  assert.deepEqual([...changes.removed.get("otps")], ["patient:1:login"]);

  store.otps["patient:1:login"] = { codeHash: "y" };
  changes = tracker.take();
  assert.deepEqual([...changes.dirty.get("otps")], ["patient:1:login"]);
  assert.equal(changes.removed.has("otps"), false);
});

test("replacing a collection marks the whole collection", () => {
  const { store, tracker } = fixture();
  store.sessions = [{ id: "s1", tokenHash: "h" }];
  assert.equal(tracker.take().dirty.get("sessions"), "*");
});

test("withoutTracking suppresses remote updates and take clears the batch", () => {
  const { store, tracker } = fixture();
  tracker.withoutTracking(() => {
    store.wallets["677124408"].patient.city = "Bafoussam";
  });
  assert.equal(tracker.take().dirty.size, 0);
  store.wallets["677124408"].patient.city = "Douala";
  assert.equal(tracker.take().dirty.size, 1);
  assert.equal(tracker.take().dirty.size, 0);
});

test("mergeChanges keeps document ids and full-collection markers", () => {
  const { store, tracker } = fixture();
  store.wallets["677124408"].patient.city = "A";
  const first = tracker.take();
  store.messages.push({ id: "msg-9" });
  const second = tracker.take();
  const merged = mergeChanges(first, second);
  assert.deepEqual([...merged.dirty.get("wallets")], ["677124408"]);
  assert.deepEqual([...merged.dirty.get("messages")], ["msg-9"]);

  store.messages.splice(0, 1);
  const full = tracker.take();
  const withFull = mergeChanges(merged, full);
  assert.equal(withFull.dirty.get("messages"), "*");
});
