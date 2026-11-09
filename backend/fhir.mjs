'use strict';

export function fhirPatient(wallet, { contact = true } = {}) {
  const p = wallet?.patient;
  if (!p) {
    return { resourceType: "Patient", id: "none" };
  }
  const sex = String(p.sex || "unspecified").toLowerCase();
  const gender =
    sex === "male" || sex === "female" || sex === "other" ? sex : "unknown";
  const resource = {
    resourceType: "Patient",
    id: p.sambaId,
    identifier: [{ system: "https://samba.health/id", value: p.sambaId }],
    name: [{ text: p.fullName }],
    gender,
    birthDate: p.birthDate,
  };
  // A laboratory or pharmacy grant gets the subject identity, not the
  // patient's phone number or home address.
  if (contact) {
    resource.telecom = [{ system: "phone", value: p.phone }];
    resource.address = [{ city: p.city, country: "CM" }];
  }
  return resource;
}

export function fhirBundle(items) {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total: items.length,
    entry: items.map((resource) => ({ resource })),
  };
}

export function fhirFromRecord(wallet, item) {
  const patientId = wallet.patient?.sambaId || "unknown";
  const integrity = {
    system: "https://samba.health/integrity",
    value: item.hash,
  };
  if (item.kind === "visit") {
    return {
      resourceType: "Encounter",
      id: item.id,
      status: "finished",
      class: { code: "AMB", display: "ambulatory" },
      subject: { reference: `Patient/${patientId}` },
      period: { start: item.date },
      reasonCode: [{ text: item.subtitle }],
      identifier: [integrity],
      text: { status: "generated", div: item.summary },
    };
  }
  if (item.kind === "prescription") {
    return {
      resourceType: "MedicationRequest",
      id: item.id,
      status: item.details?.Status === "Dispensed" ? "completed" : "active",
      intent: "order",
      subject: { reference: `Patient/${patientId}` },
      authoredOn: item.date,
      medicationCodeableConcept: { text: item.title },
      dosageInstruction: [{ text: item.subtitle }],
      identifier: [integrity],
    };
  }
  if (item.kind === "lab") {
    return {
      resourceType: "Observation",
      id: item.id,
      status: "final",
      code: { text: item.title },
      subject: { reference: `Patient/${patientId}` },
      effectiveDateTime: item.date,
      valueString: item.summary,
      identifier: [integrity],
    };
  }
  return {
    resourceType: "Immunization",
    id: item.id,
    status: "completed",
    vaccineCode: { text: item.title },
    patient: { reference: `Patient/${patientId}` },
    occurrenceDateTime: item.date,
    identifier: [integrity],
  };
}

// Phase 4 / P1-09: FHIR-lite exports are scoped to the grant that opened
// them. A patient token still sees the whole wallet; a share code sees only
// the resource types its role and declared scope allow.
const FHIR_ALL_KINDS = ["patient", "visit", "prescription", "lab", "vaccine"];

const FHIR_SCOPE_RULES = [
  {
    pattern:
      /\brecord\b|\bfull\b|\bcomplete\b|\bentire\b|\ball\b|demograph|profil|dossier|complet|\btout\b/i,
    kinds: FHIR_ALL_KINDS,
  },
  {
    pattern:
      /prescription|medication|pharmac|dispens|ordonnance|m[ée]dicament/i,
    kinds: ["prescription"],
  },
  {
    pattern: /\blab\b|laborator|observation|result|analyse|r[ée]sultat/i,
    kinds: ["lab"],
  },
  {
    pattern: /\bvisit\b|encounter|consult|appointment|rendez/i,
    kinds: ["visit"],
  },
  { pattern: /immuni|vaccin/i, kinds: ["vaccine"] },
];

export function fhirRoleKinds(role) {
  const value = String(role || "").toLowerCase();
  if (value.includes("pharmac")) return ["patient", "prescription"];
  if (value.includes("lab")) return ["patient", "lab"];
  if (
    value.includes("doctor") ||
    value.includes("clinician") ||
    value.includes("physician") ||
    value.includes("nurse") ||
    value.includes("midwif")
  ) {
    return FHIR_ALL_KINDS;
  }
  return ["patient"];
}

export function fhirAllowedKinds(grant) {
  if (!grant) return new Set(FHIR_ALL_KINDS);
  const baseline = fhirRoleKinds(grant.role);
  const scope = String(grant.scope || "").trim();
  const declared = new Set();
  if (scope) {
    for (const rule of FHIR_SCOPE_RULES) {
      if (rule.pattern.test(scope)) {
        for (const kind of rule.kinds) declared.add(kind);
      }
    }
  }
  const allowed = new Set();
  if (declared.size === 0) {
    for (const kind of baseline) allowed.add(kind);
  } else {
    for (const kind of baseline) {
      if (declared.has(kind)) allowed.add(kind);
    }
  }
  // Clinical resources are always about the patient, so keep the subject
  // identity readable even when the scope only names labs or prescriptions.
  if (allowed.size > 0) allowed.add("patient");
  return allowed;
}

export function fhirIncludesContact(grant) {
  if (!grant) return true;
  const text = `${grant.scope || ""} ${grant.role || ""}`;
  return /\brecord\b|\bfull\b|complete|demograph|contact|profil|dossier|complet|\btout\b/i.test(
    text,
  );
}

