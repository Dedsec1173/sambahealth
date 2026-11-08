import { createHash, randomUUID } from "node:crypto";

/**
 * Phase 4 / P0-16: patient data rights.
 *
 * Kept dependency-free so the retention, anonymisation and audit-chain rules can
 * be tested without booting the HTTP server. The server owns persistence; this
 * module owns the decisions and the export shape.
 */

export const PATIENT_EXPORT_SCHEMA = "samba.patient-export.v1";
export const AUDIT_GENESIS = "0".repeat(64);
export const DEFAULT_INACTIVE_RETENTION_DAYS = 3650;
export const DEFAULT_RETENTION_SWEEP_MINUTES = 1440;

/** Deterministic JSON so a hash does not depend on object key insertion order. */
export function stableStringify(value) {
  const normalize = (item) => {
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === "object") {
      return Object.keys(item)
        .sort()
        .reduce((result, key) => {
          if (item[key] !== undefined) result[key] = normalize(item[key]);
          return result;
        }, {});
    }
    return item;
  };
  return JSON.stringify(normalize(value));
}

/**
 * Map a human audit action to a non-clinical category. The chain must never
 * contain free-text medication, diagnosis or message content, because it is
 * retained after account deletion while clinical records are removed.
 */
export function auditCategory(action) {
  const text = String(action || "").toLowerCase();
  if (!text) return "other";
  if (text.includes("deleted") || text.includes("delete")) return "account-deleted";
  if (text.includes("export")) return "data-export";
  if (text.includes("legal hold")) return "legal-hold";
  if (text.includes("retention")) return "retention";
  if (text.includes("consent")) return "consent";
  if (text.includes("care relationship") || text.includes("care link")) return "care-link";
  if (text.includes("refill")) return "refill";
  if (
    text.includes("prescrib") ||
    text.includes("dispensed") ||
    text.includes("medication")
  ) {
    return "medication";
  }
  if (text.includes("lab") || text.includes("result") || text.includes("uploaded")) return "labs";
  if (text.includes("referral")) return "referral";
  if (text.includes("appointment") || text.includes("visit") || text.includes("confirm")) {
    return "appointment";
  }
  if (text.includes("profile") || text.includes("wallet created") || text.includes("language")) {
    return "profile";
  }
  if (
    text.includes("verification") ||
    text.includes("verify") ||
    text.includes("sign in") ||
    text.includes("session") ||
    text.includes("otp")
  ) {
    return "auth";
  }
  if (text.includes("read") || text.includes("opened") || text.includes("viewed")) return "record-read";
  return "other";
}

/** Hash all fields except `hash` itself. */
export function auditEventHash(event) {
  if (!event || typeof event !== "object") {
    throw new TypeError("audit event must be an object");
  }
  const { hash: _ignored, ...payload } = event;
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

/**
 * Append one event to a wallet-local chain. The previous event supplies the
 * pointer; the first event points at AUDIT_GENESIS.
 */
export function appendAuditEvent(events, { id, at, actor, action } = {}) {
  const list = Array.isArray(events) ? events : [];
  const previous = list.length ? list[list.length - 1] : null;
  const event = {
    id: id || randomUUID(),
    seq: previous ? Number(previous.seq || 0) + 1 : 1,
    at: at || new Date().toISOString(),
    actor: String(actor || "System").slice(0, 120),
    category: auditCategory(action),
    prevHash: previous?.hash || AUDIT_GENESIS,
  };
  event.hash = auditEventHash(event);
  list.push(event);
  return event;
}

/**
 * Existing wallets already have human-readable `logs` from Phase 1-3. Build
 * their chain once, oldest first, so the first Phase 4 event links to real
 * history instead of starting from an unexplained genesis.
 */
export function backfillAuditChain(logs = [], { patientName = "" } = {}) {
  const chronological = [...(Array.isArray(logs) ? logs : [])]
    .filter((entry) => entry && typeof entry === "object")
    .sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
  const events = [];
  for (const entry of chronological) {
    const actor = patientName && entry.actor === patientName ? "Patient" : entry.actor;
    appendAuditEvent(events, {
      id: entry.auditId,
      at: entry.at,
      actor,
      action: entry.action,
    });
  }
  return events;
}

/** Verify sequence, back-pointers and hashes. Returns the first broken index. */
export function verifyAuditChain(events) {
  const list = Array.isArray(events) ? events : [];
  let previousHash = AUDIT_GENESIS;
  for (let index = 0; index < list.length; index += 1) {
    const event = list[index];
    if (!event || Number(event.seq) !== index + 1) {
      return { ok: false, checked: index, brokenAt: event?.id || null, reason: "sequence" };
    }
    if (event.prevHash !== previousHash) {
      return { ok: false, checked: index, brokenAt: event.id || null, reason: "prevHash" };
    }
    if (event.hash !== auditEventHash(event)) {
      return { ok: false, checked: index, brokenAt: event.id || null, reason: "hash" };
    }
    previousHash = event.hash;
  }
  return { ok: true, checked: list.length, brokenAt: null, reason: null };
}

/** A non-reversible reference used after the phone number is removed. */
export function patientRefFor(phone) {
  return `pr_${createHash("sha256").update(String(phone || "")).digest("hex").slice(0, 24)}`;
}

/** A legal hold blocks deletion until an administrator releases it. */
export function legalHoldIsActive(hold, now = Date.now()) {
  if (!hold || hold.active !== true) return false;
  if (!hold.until) return true;
  const until = new Date(hold.until).getTime();
  return Number.isFinite(until) && until > now;
}

/**
 * Retention uses the last sign-in/account activity, never a clinical date.
 * Wallets without a trustworthy timestamp are skipped instead of guessed at.
 */
export function retentionDue(
  wallet,
  { now = Date.now(), inactiveDays = DEFAULT_INACTIVE_RETENTION_DAYS } = {},
) {
  const raw =
    wallet?.lastActivityAt ||
    wallet?.patient?.lastActiveAt ||
    wallet?.patient?.createdAt ||
    wallet?.createdAt;
  if (!raw) return false;
  const last = new Date(raw).getTime();
  if (!Number.isFinite(last)) return false;
  const days = Number.isFinite(Number(inactiveDays)) ? Math.max(0, Number(inactiveDays)) : DEFAULT_INACTIVE_RETENTION_DAYS;
  return now - last >= days * 86400000;
}

/** Deletion is allowed only when no live legal hold exists. */
export function deletionDecision(wallet, { hold = null, now = Date.now() } = {}) {
  if (!wallet?.patient) return { allowed: false, reason: "missing-wallet" };
  if (legalHoldIsActive(hold || wallet.legalHold, now)) {
    return { allowed: false, reason: "legal-hold", hold: hold || wallet.legalHold };
  }
  return { allowed: true, reason: null };
}

function clone(value) {
  if (value === undefined || value === null) return value;
  // The store is a mutation-tracker proxy, which structuredClone rejects.
  return JSON.parse(JSON.stringify(value));
}

/**
 * Build the patient-facing JSON export. Credentials and session internals are
 * deliberately excluded; the caller supplies only records that belong to the
 * signed-in patient.
 */
export function buildPatientExport({
  wallet,
  careTeam = [],
  messages = [],
  appointments = [],
  refillRequests = [],
  labOrders = [],
  referrals = [],
  billing = null,
  companion = null,
  exportedAt = new Date().toISOString(),
} = {}) {
  const source = wallet || {};
  const verification = source.auth?.verification || {};
  const auditChain = Array.isArray(source.audit) ? source.audit : [];
  return {
    schemaVersion: PATIENT_EXPORT_SCHEMA,
    exportedAt,
    patient: clone(source.patient),
    verification: {
      phone: Boolean(verification.phone?.verified),
      email: Boolean(verification.email?.verified),
    },
    appointment: clone(source.appointment),
    records: clone(source.records || []),
    consents: clone(source.consents || []),
    careTeam: clone(careTeam),
    messages: clone(messages),
    appointments: clone(appointments),
    refillRequests: clone(refillRequests),
    labOrders: clone(labOrders),
    referrals: clone(referrals),
    billing: clone(billing),
    companion: clone(companion),
    logs: clone(source.logs || []),
    audit: {
      chain: clone(auditChain),
      verification: verifyAuditChain(auditChain),
    },
  };
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function section(title, lines) {
  return [`## ${title}`, ...(lines.length ? lines : ["No entries."]), ""];
}

/**
 * Human-readable companion to the JSON export. Plain text keeps the download
 * usable on a phone with no spreadsheet app.
 */
export function buildReadableExport(data = {}) {
  const patient = data.patient || {};
  const lines = [
    "Samba Health — patient data export",
    `Exported: ${formatDate(data.exportedAt)}`,
    `Schema: ${data.schemaVersion || PATIENT_EXPORT_SCHEMA}`,
    "",
    "## Patient",
    `Name: ${patient.fullName || "—"}`,
    `Samba ID: ${patient.sambaId || "—"}`,
    `Phone: ${patient.phone || "—"}`,
    `Email: ${patient.email || "—"}`,
    `Date of birth: ${patient.birthDate || "—"}`,
    `Sex: ${patient.sex || "—"}`,
    `Blood group: ${patient.bloodType || "—"}`,
    `City: ${patient.city || "—"}`,
    `Allergies: ${(patient.allergies || []).join(", ") || "None recorded"}`,
    `Conditions: ${(patient.conditions || []).join(", ") || "None recorded"}`,
    `Phone verified: ${data.verification?.phone ? "yes" : "no"}`,
    `Email verified: ${data.verification?.email ? "yes" : "no"}`,
    "",
  ];

  lines.push(
    ...section(
      "Clinical records",
      (data.records || []).map(
        (item) =>
          `${formatDate(item.date)} — ${item.kind || "record"} — ${item.title || ""}` +
          `${item.summary ? `: ${item.summary}` : ""}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Consents",
      (data.consents || []).map(
        (item) =>
          `${item.status || "unknown"} — ${item.providerName || "Provider"} — ` +
          `${item.scope || "Record"} — expires ${formatDate(item.expiresAt)}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Appointments",
      (data.appointments || []).map(
        (item) =>
          `${formatDate(item.when)} — ${item.facility || "Clinic"} — ` +
          `${item.clinician || "Clinician"} — ${item.status || "unknown"}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Messages",
      (data.messages || []).map(
        (item) => `${formatDate(item.createdAt)} — ${item.sender || "unknown"}: ${item.body || ""}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Refill requests",
      (data.refillRequests || []).map(
        (item) =>
          `${formatDate(item.requestedAt)} — ${item.medication || item.title || "medication"} — ` +
          `${item.status || "unknown"}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Lab orders",
      (data.labOrders || []).map(
        (item) =>
          `${formatDate(item.createdAt)} — ${item.test || "test"} — ${item.status || "unknown"}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Referrals",
      (data.referrals || []).map(
        (item) =>
          `${formatDate(item.createdAt)} — ${item.urgency || "routine"} — ${item.status || "unknown"}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Billing",
      (data.billing?.accounts || []).map(
        (item) =>
          `${item.visitLabel || "Visit"} — ${item.currency || "XAF"} ${item.balance ?? 0} — ` +
          `${item.status || "unknown"}`,
      ),
    ),
  );
  lines.push(
    ...section(
      "Audit trail",
      (data.audit?.chain || []).map(
        (event) => `${formatDate(event.at)} — ${event.actor || "System"} — ${event.category || "other"}`,
      ),
    ),
  );
  lines.push(
    "Audit integrity: " +
      (data.audit?.verification?.ok
        ? `verified (${data.audit.verification.checked} events)`
        : "not verified"),
    "",
  );
  return `${lines.join("\n").trimEnd()}\n`;
}
