/**
 * QA and test accounts share one naming pattern ("TEST Samba ...", "Dr. QA ...",
 * username starting with qa_/test_). They must never appear in patient-facing
 * directories: real patients should only see real clinicians, laboratories and
 * pharmacies.
 */
const TEST_IDENTITY =
  /(^|[^a-z0-9])(test|qa|dummy|fake)([^a-z0-9]|$)|^qa[_-]|^test[_-]/i;

export function isTestIdentity(...values) {
  const text = values
    .filter((value) => value != null)
    .map((value) => String(value))
    .join(" ")
    .toLowerCase()
    .trim();
  if (!text) return false;
  return TEST_IDENTITY.test(text);
}

export function isTestClinician(clinician) {
  if (!clinician || typeof clinician !== "object") return false;
  return isTestIdentity(
    clinician.username,
    clinician.fullName,
    clinician.title,
    clinician.facility,
    clinician.email,
  );
}

/** Normalise the approval state of a clinician account (legacy = approved). */
export function clinicianApprovalStatus(clinician) {
  const status = String(clinician?.approval?.status || clinician?.status || "").trim().toLowerCase();
  if (status === "pending" || status === "rejected") return status;
  return "approved";
}
