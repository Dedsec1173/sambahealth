import test from "node:test";
import assert from "node:assert/strict";

import { diffDocument } from "./store.mjs";

test("only the changed nested field is written", () => {
  const before = { _id: "w1", auth: { phone: "677", pinHash: "old" }, patient: { fullName: "Amina" } };
  const after = { _id: "w1", auth: { phone: "677", pinHash: "new" }, patient: { fullName: "Amina" } };
  const { set, unset } = diffDocument(before, after);

  assert.deepEqual(set, { "auth.pinHash": "new" });
  assert.deepEqual(unset, {});
});

test("removed fields are unset instead of left behind", () => {
  const before = { _id: "w1", auth: { pinResetRequired: true, phone: "677" } };
  const after = { _id: "w1", auth: { phone: "677" } };
  const { set, unset } = diffDocument(before, after);

  assert.deepEqual(set, {});
  assert.deepEqual(unset, { "auth.pinResetRequired": "" });
});

test("arrays are replaced wholesale so index edits cannot drop an element", () => {
  const before = { _id: "w1", patient: { allergies: ["Penicillin"] } };
  const after = { _id: "w1", patient: { allergies: ["Penicillin", "Latex"] } };
  const { set } = diffDocument(before, after);

  assert.deepEqual(set, { "patient.allergies": ["Penicillin", "Latex"] });
});

test("an unchanged document produces no write", () => {
  const doc = { _id: "w1", auth: { phone: "677" }, logs: [{ id: "a" }] };
  const { set, unset } = diffDocument(doc, JSON.parse(JSON.stringify(doc)));

  assert.deepEqual(set, {});
  assert.deepEqual(unset, {});
});

test("dates compare by value, not by object identity", () => {
  const before = { _id: "s1", expiresAt: new Date("2026-12-01T00:00:00Z") };
  const after = { _id: "s1", expiresAt: new Date("2026-12-01T00:00:00Z") };
  assert.deepEqual(diffDocument(before, after), { set: {}, unset: {} });

  const moved = { _id: "s1", expiresAt: new Date("2026-12-02T00:00:00Z") };
  assert.deepEqual(diffDocument(before, moved).set, { expiresAt: moved.expiresAt });
});

test("_id is never sent in an update", () => {
  const before = { _id: "w1", patient: { city: "Douala" } };
  const after = { _id: "w1", patient: { city: "Yaoundé" } };
  const { set, unset } = diffDocument(before, after);

  assert.equal("_id" in set, false);
  assert.equal("_id" in unset, false);
  assert.deepEqual(set, { "patient.city": "Yaoundé" });
});

test("a key containing a dot replaces the nearest safe parent path", () => {
  const before = { _id: "w1", details: { "blood.pressure": "120/80" } };
  const after = { _id: "w1", details: { "blood.pressure": "148/92" } };
  const { set } = diffDocument(before, after);

  assert.deepEqual(set, { details: { "blood.pressure": "148/92" } });
});

test("concurrent edits to different fields both survive a field-level write", () => {
  // Instance A writes auth.pinHash; the document it diffs against still has the
  // old name. The $set it sends must not mention patient.fullName.
  const stored = { _id: "w1", auth: { pinHash: "old" }, patient: { fullName: "Amina" } };
  const instanceA = { _id: "w1", auth: { pinHash: "new" }, patient: { fullName: "Amina" } };
  const instanceB = { _id: "w1", auth: { pinHash: "old" }, patient: { fullName: "Amina Fouda" } };

  const a = diffDocument(stored, instanceA).set;
  const b = diffDocument(stored, instanceB).set;

  assert.deepEqual(a, { "auth.pinHash": "new" });
  assert.deepEqual(b, { "patient.fullName": "Amina Fouda" });
  assert.equal("patient.fullName" in a, false);
  assert.equal("auth.pinHash" in b, false);
});
