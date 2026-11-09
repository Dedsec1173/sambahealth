import test from "node:test";
import assert from "node:assert/strict";

import { deepEqual, isTerminalStatus, mergeDocument } from "./field-conflicts.mjs";

test("different fields edited concurrently both survive with no conflict", () => {
  const base = { patient: { city: "Douala", bloodType: "O+" }, updatedAt: "2026-11-09T10:00:00.000Z" };
  const local = { patient: { city: "Yaoundé", bloodType: "O+" }, updatedAt: "2026-11-09T10:00:00.000Z" };
  const remote = { patient: { city: "Douala", bloodType: "A+" }, updatedAt: "2026-11-09T10:00:00.000Z" };

  const { document, conflicts } = mergeDocument(base, local, remote);
  assert.deepEqual(document.patient, { city: "Yaoundé", bloodType: "A+" });
  assert.equal(conflicts.length, 0);
});

test("the same field is recorded as a conflict and keeps the applying write", () => {
  const { document, conflicts } = mergeDocument(
    { patient: { city: "Douala" } },
    { patient: { city: "Yaoundé" } },
    { patient: { city: "Bafoussam" } },
  );
  assert.equal(document.patient.city, "Yaoundé");
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].path, "patient.city");
  assert.equal(conflicts[0].resolution, "local");
});

test("a terminal status beats a stale active or pending value in either direction", () => {
  const revokedLocal = mergeDocument(
    { status: "active" },
    { status: "revoked" },
    { status: "active" },
  );
  assert.equal(revokedLocal.document.status, "revoked");

  const revokedRemote = mergeDocument(
    { status: "active" },
    { status: "active" },
    { status: "revoked" },
  );
  assert.equal(revokedRemote.document.status, "revoked");

  const cancelledRemote = mergeDocument(
    { status: "pending" },
    { status: "approved" },
    { status: "cancelled" },
  );
  assert.equal(cancelledRemote.document.status, "cancelled");
  assert.ok(isTerminalStatus("completed"));
  assert.equal(isTerminalStatus("active"), false);
});

test("balances apply the local delta to the remote value instead of overwriting it", () => {
  const { document, conflicts } = mergeDocument(
    { accounts: [{ id: "a1", balance: 100 }] },
    { accounts: [{ id: "a1", balance: 80 }] },
    { accounts: [{ id: "a1", balance: 120 }] },
  );
  assert.equal(document.accounts[0].balance, 100, "remote top-up +20 and local payment -20 both survive");
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].resolution, "merged-delta");
});

test("consent arrays merge by id: a new grant survives while a revocation wins", () => {
  const base = {
    consents: [
      { id: "c1", status: "active", providerName: "Dr. A" },
      { id: "c2", status: "active", providerName: "Dr. B" },
    ],
  };
  const local = {
    consents: [
      { id: "c1", status: "revoked", providerName: "Dr. A" },
      { id: "c2", status: "active", providerName: "Dr. B" },
    ],
  };
  const remote = {
    consents: [
      { id: "c1", status: "active", providerName: "Dr. A" },
      { id: "c2", status: "active", providerName: "Dr. B" },
      { id: "c3", status: "active", providerName: "Dr. C" },
    ],
  };

  const { document } = mergeDocument(base, local, remote);
  assert.equal(document.consents.length, 3);
  assert.equal(document.consents.find((item) => item.id === "c1").status, "revoked");
  assert.equal(document.consents.find((item) => item.id === "c3").providerName, "Dr. C");
});

test("a remote deletion is final and a local deletion is not resurrected", () => {
  const remoteDelete = mergeDocument(
    { records: [{ id: "r1", note: "old" }] },
    { records: [{ id: "r1", note: "edited" }] },
    { records: [] },
  );
  assert.deepEqual(remoteDelete.document.records, []);
  assert.equal(remoteDelete.conflicts[0].resolution, "remote-delete");

  const localDelete = mergeDocument(
    { records: [{ id: "r1", note: "old" }] },
    { records: [] },
    { records: [{ id: "r1", note: "edited remotely" }] },
  );
  assert.deepEqual(localDelete.document.records, []);
  assert.equal(localDelete.conflicts[0].resolution, "local-delete");
});

test("the newest timestamp wins when both sides touch it", () => {
  const { document } = mergeDocument(
    { updatedAt: "2026-11-09T10:00:00.000Z" },
    { updatedAt: "2026-11-09T10:02:00.000Z" },
    { updatedAt: "2026-11-09T10:01:00.000Z" },
  );
  assert.equal(document.updatedAt, "2026-11-09T10:02:00.000Z");
});

test("a local no-op keeps the remote document", () => {
  const base = { patient: { city: "Douala" }, records: [{ id: "r1", note: "old" }] };
  const { document, conflicts } = mergeDocument(base, base, {
    patient: { city: "Bafoussam" },
    records: [{ id: "r1", note: "new" }],
  });
  assert.deepEqual(document, { patient: { city: "Bafoussam" }, records: [{ id: "r1", note: "new" }] });
  assert.equal(conflicts.length, 0);
});

test("deepEqual treats dates by value and objects independent of key order", () => {
  assert.ok(deepEqual({ a: 1, b: new Date("2026-11-09T10:00:00Z") }, { b: new Date("2026-11-09T10:00:00Z"), a: 1 }));
  assert.equal(deepEqual({ a: 1 }, { a: 2 }), false);
  assert.equal(deepEqual([1, 2], [2, 1]), false);
});
