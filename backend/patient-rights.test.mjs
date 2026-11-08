import test from "node:test";
import assert from "node:assert/strict";
import {
  AUDIT_GENESIS,
  appendAuditEvent,
  auditCategory,
  backfillAuditChain,
  buildPatientExport,
  buildReadableExport,
  deletionDecision,
  legalHoldIsActive,
  patientRefFor,
  retentionDue,
  verifyAuditChain,
} from "./patient-rights.mjs";

test("audit categories never carry free-text clinical actions", () => {
  assert.equal(auditCategory("Consent granted (7 days)"), "consent");
  assert.equal(auditCategory("Prescribed Amlodipine 5 mg"), "medication");
  assert.equal(auditCategory("Ordered lab test: creatinine"), "labs");
  assert.equal(auditCategory("Patient data exported"), "data-export");
  assert.equal(auditCategory("Account deleted"), "account-deleted");
  assert.equal(auditCategory("Something unexpected"), "other");
});

test("audit events chain from genesis and verify", () => {
  const first = appendAuditEvent([], {
    id: "a1",
    at: "2026-01-01T00:00:00.000Z",
    actor: "Patient",
    action: "Patient wallet created",
  });
  assert.equal(first.prevHash, AUDIT_GENESIS);
  assert.equal(first.seq, 1);

  const events = [first];
  const second = appendAuditEvent(events, {
    id: "a2",
    at: "2026-01-02T00:00:00.000Z",
    actor: "Dr. Nkomo",
    action: "Consent granted",
  });
  assert.equal(second.prevHash, first.hash);
  assert.equal(second.seq, 2);
  assert.deepEqual(verifyAuditChain(events), {
    ok: true,
    checked: 2,
    brokenAt: null,
    reason: null,
  });
});

test("tampering with a chained event is detected", () => {
  const events = [];
  appendAuditEvent(events, { id: "a1", at: "2026-01-01T00:00:00.000Z", actor: "Patient", action: "Profile updated" });
  appendAuditEvent(events, { id: "a2", at: "2026-01-02T00:00:00.000Z", actor: "Dr. Nkomo", action: "Consent granted" });
  events[0].category = "medication";
  const result = verifyAuditChain(events);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, "a1");
  assert.equal(result.reason, "hash");
});

test("backfill orders legacy logs oldest first and hides the patient's name", () => {
  const events = backfillAuditChain(
    [
      {
        id: "newer",
        at: "2026-01-03T00:00:00.000Z",
        actor: "Amina Fouda",
        action: "Patient data exported",
      },
      {
        id: "older",
        at: "2026-01-01T00:00:00.000Z",
        actor: "Amina Fouda",
        action: "Patient wallet created",
      },
    ],
    { patientName: "Amina Fouda" },
  );
  assert.equal(events.length, 2);
  assert.equal(events[0].category, "profile");
  assert.equal(events[1].category, "data-export");
  assert.equal(events[0].actor, "Patient");
  assert.equal(events[1].actor, "Patient");
  assert.equal(verifyAuditChain(events).ok, true);
});

test("retention uses account activity and skips unknown dates", () => {
  const now = new Date("2026-01-31T00:00:00.000Z").getTime();
  assert.equal(
    retentionDue(
      { lastActivityAt: "2026-01-01T00:00:00.000Z" },
      { now, inactiveDays: 30 },
    ),
    true,
  );
  assert.equal(
    retentionDue(
      { lastActivityAt: "2026-01-15T00:00:00.000Z" },
      { now, inactiveDays: 30 },
    ),
    false,
  );
  assert.equal(
    retentionDue(
      { patient: { createdAt: "2026-01-01T00:00:00.000Z" } },
      { now, inactiveDays: 30 },
    ),
    true,
  );
  assert.equal(retentionDue({ patient: {} }, { now, inactiveDays: 30 }), false);
});

test("legal holds block deletion until released or expired", () => {
  const wallet = { patient: { fullName: "Amina" } };
  const active = {
    active: true,
    reason: "Court order",
    placedAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(legalHoldIsActive(active), true);
  assert.equal(deletionDecision(wallet, { hold: active }).allowed, false);
  assert.equal(
    deletionDecision(wallet, {
      hold: { active: true, until: "2026-01-01T00:00:00.000Z" },
      now: new Date("2026-02-01T00:00:00.000Z").getTime(),
    }).allowed,
    true,
  );
  assert.equal(deletionDecision(wallet, {}).allowed, true);
  assert.equal(deletionDecision(null, {}).allowed, false);
});

test("export excludes credentials and includes the chained audit", () => {
  const wallet = {
    patient: { fullName: "Amina", phone: "+237 677 12 44 08" },
    auth: { pinHash: "scrypt$1$secret", token: "plaintext-token", verification: { phone: { verified: true } } },
    records: [{ id: "v1", kind: "visit", title: "Visit" }],
    consents: [],
    logs: [],
    audit: [],
  };
  appendAuditEvent(wallet.audit, {
    id: "a1",
    at: "2026-01-01T00:00:00.000Z",
    actor: "Patient",
    action: "Patient wallet created",
  });
  const data = buildPatientExport({
    wallet,
    messages: [{ id: "m1", body: "hello" }],
    billing: { currency: "XAF", accounts: [] },
  });
  assert.equal(data.schemaVersion, "samba.patient-export.v1");
  assert.equal(data.patient.fullName, "Amina");
  assert.equal(data.verification.phone, true);
  assert.equal(data.audit.verification.ok, true);
  assert.equal(data.messages.length, 1);
  const serialized = JSON.stringify(data);
  assert.equal(serialized.includes("scrypt$1$secret"), false);
  assert.equal(serialized.includes("plaintext-token"), false);
  assert.equal(serialized.includes("pinHash"), false);
});

test("readable export is plain text and names the patient", () => {
  const text = buildReadableExport({
    exportedAt: "2026-01-01T00:00:00.000Z",
    patient: { fullName: "Amina", sambaId: "SH-1", allergies: ["Penicillin"] },
    records: [{ date: "2026-01-01T00:00:00.000Z", kind: "visit", title: "Follow-up" }],
    audit: { chain: [], verification: { ok: true, checked: 0 } },
  });
  assert.match(text, /Samba Health — patient data export/);
  assert.match(text, /Amina/);
  assert.match(text, /Penicillin/);
  assert.match(text, /Audit integrity: verified/);
  assert.equal(text.includes("undefined"), false);
});

test("patient references are deterministic and do not expose the phone", () => {
  const ref = patientRefFor("677000999");
  assert.equal(ref, patientRefFor("677000999"));
  assert.notEqual(ref, patientRefFor("677000998"));
  assert.equal(ref.includes("677000999"), false);
  assert.match(ref, /^pr_[a-f0-9]{24}$/);
});
