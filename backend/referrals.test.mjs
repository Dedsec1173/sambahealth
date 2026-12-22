/**
 * Unit tests for the referral rules (`referrals.mjs`).
 * No HTTP and no store: every case here is a pure decision the API relies on.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  REFERRAL_LIMITS,
  canClose,
  canRespond,
  canWithdraw,
  isDuplicateReferral,
  normalizeReferralInput,
  resolveReferralTarget,
  responseStatus,
  splitReferrals,
} from "./referrals.mjs";

const clinicians = [
  { id: "clin-nkomo", username: "nkomo", fullName: "Dr. Samuel Nkomo", role: "doctor" },
  { id: "clin-mballa", username: "mballa", fullName: "Dr. Alice Mballa", role: "doctor" },
  { id: "clin-deido", username: "deido", fullName: "Deido Pharmacy", role: "pharmacist" },
];

test("normalizeReferralInput trims, collapses whitespace and defaults urgency", () => {
  const result = normalizeReferralInput({ reason: "  Needs   a cardiology opinion  " });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    reason: "Needs a cardiology opinion",
    urgency: "routine",
    specialty: "",
    note: "",
  });
});

test("normalizeReferralInput rejects a missing or too-short reason", () => {
  for (const reason of ["", "   ", "sick"]) {
    const result = normalizeReferralInput({ reason });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }
});

test("normalizeReferralInput rejects an unknown urgency", () => {
  const result = normalizeReferralInput({ reason: "Needs a specialist review", urgency: "whenever" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
  assert.match(result.error, /routine, soon or urgent/);
});

test("normalizeReferralInput enforces the specialty and note limits", () => {
  const longSpecialty = "x".repeat(REFERRAL_LIMITS.specialty + 1);
  assert.equal(normalizeReferralInput({ reason: "Needs review", specialty: longSpecialty }).ok, false);
  const longNote = "y".repeat(REFERRAL_LIMITS.note + 1);
  assert.equal(normalizeReferralInput({ reason: "Needs review", note: longNote }).ok, false);
});

test("normalizeReferralInput tolerates a missing or non-object body", () => {
  for (const body of [undefined, null, "nope", 42]) {
    const result = normalizeReferralInput(body);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }
});

test("resolveReferralTarget finds a doctor by id and by username (case-insensitive)", () => {
  const byId = resolveReferralTarget(clinicians, { toClinicianId: "clin-mballa" }, "clin-nkomo");
  assert.equal(byId.ok, true);
  assert.equal(byId.target.username, "mballa");

  const byName = resolveReferralTarget(clinicians, { toUsername: "MBALLA" }, "clin-nkomo");
  assert.equal(byName.ok, true);
  assert.equal(byName.target.id, "clin-mballa");
});

test("resolveReferralTarget requires a target, rejects self-referral and non-doctors", () => {
  assert.equal(resolveReferralTarget(clinicians, {}, "clin-nkomo").status, 400);
  assert.equal(
    resolveReferralTarget(clinicians, { toUsername: "nkomo" }, "clin-nkomo").status,
    400,
  );
  assert.equal(
    resolveReferralTarget(clinicians, { toUsername: "ghost" }, "clin-nkomo").status,
    404,
  );
  const pharmacist = resolveReferralTarget(clinicians, { toUsername: "deido" }, "clin-nkomo");
  assert.equal(pharmacist.ok, false);
  assert.equal(pharmacist.status, 400);
});

test("canRespond only allows the addressee while the referral is pending", () => {
  const referral = { toClinicianId: "clin-mballa", status: "pending" };
  assert.equal(canRespond(referral, "clin-mballa").ok, true);
  assert.equal(canRespond(referral, "clin-nkomo").status, 403);
  assert.equal(canRespond({ ...referral, status: "accepted" }, "clin-mballa").status, 409);
  assert.equal(canRespond(null, "clin-mballa").status, 404);
});

test("canWithdraw and canClose stay with the sender and the open status", () => {
  const pending = { fromClinicianId: "clin-nkomo", status: "pending" };
  assert.equal(canWithdraw(pending, "clin-nkomo").ok, true);
  assert.equal(canWithdraw(pending, "clin-mballa").status, 403);
  assert.equal(canWithdraw({ ...pending, status: "accepted" }, "clin-nkomo").status, 409);
  assert.equal(canWithdraw(null, "clin-nkomo").status, 404);

  const accepted = { fromClinicianId: "clin-nkomo", status: "accepted" };
  assert.equal(canClose(accepted, "clin-nkomo").ok, true);
  assert.equal(canClose(accepted, "clin-mballa").status, 403);
  assert.equal(canClose({ ...accepted, status: "pending" }, "clin-nkomo").status, 409);
  assert.equal(canClose(null, "clin-nkomo").status, 404);
});

test("responseStatus maps accept/decline and nothing else", () => {
  assert.equal(responseStatus("accept"), "accepted");
  assert.equal(responseStatus(" Decline "), "declined");
  assert.equal(responseStatus("maybe"), null);
  assert.equal(responseStatus(undefined), null);
});

test("splitReferrals separates incoming from outgoing, newest first", () => {
  const list = [
    { id: "a", fromClinicianId: "clin-nkomo", toClinicianId: "clin-mballa", createdAt: "2026-10-01" },
    { id: "b", fromClinicianId: "clin-mballa", toClinicianId: "clin-nkomo", createdAt: "2026-10-03" },
    { id: "c", fromClinicianId: "clin-nkomo", toClinicianId: "clin-mballa", createdAt: "2026-10-05" },
  ];
  const { incoming, outgoing } = splitReferrals(list, "clin-nkomo");
  assert.deepEqual(incoming.map((item) => item.id), ["b"]);
  assert.deepEqual(outgoing.map((item) => item.id), ["c", "a"]);
});

test("isDuplicateReferral only counts a pending referral for the same patient and target", () => {
  const base = {
    status: "pending",
    fromClinicianId: "clin-nkomo",
    toClinicianId: "clin-mballa",
    patientPhone: "699000001",
  };
  assert.equal(isDuplicateReferral([base], base), true);
  assert.equal(isDuplicateReferral([{ ...base, status: "accepted" }], base), false);
  assert.equal(isDuplicateReferral([{ ...base, toClinicianId: "clin-other" }], base), false);
  assert.equal(isDuplicateReferral([], base), false);
  assert.equal(isDuplicateReferral(null, base), false);
});
