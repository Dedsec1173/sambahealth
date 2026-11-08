import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "fhir-scope-test-pepper-at-least-32-characters";
const PORT = 9819;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-fhir-"));
const STORE_PATH = join(TMP, "store.json");
const DEMO_PHONE = "677124408";
const DEMO_PIN = "123456";
let child = null;
let childLog = "";
let patientToken = "";

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(PORT),
      STORE_PATH,
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "true",
      DEMO_CLINICIANS: "true",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      OUTBOX_INTERVAL_MS: "0",
      RETENTION_SWEEP_MINUTES: "0",
      MONGODB_URI: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout.on("data", (chunk) => {
    childLog += String(chunk);
  });
  proc.stderr.on("data", (chunk) => {
    childLog += String(chunk);
  });
  return proc;
}

async function waitForServer(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child?.exitCode != null) throw new Error(`server exited early:\n${childLog}`);
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start:\n${childLog}`);
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // FHIR bundles are JSON, but keep this tolerant like the other suites.
  }
  return { status: res.status, json, text };
}

async function grantConsent({ providerName, role, scope }) {
  const res = await call("POST", "/v1/consents", {
    token: patientToken,
    body: { providerName, role, scope, days: 7 },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.ok(res.json.shareCode, "consent should come back with a share code");
  return res.json;
}

function codeQuery(shareCode) {
  return `?code=${encodeURIComponent(shareCode)}`;
}

before(async () => {
  child = startServer();
  await waitForServer();
  const login = await call("POST", "/v1/auth/patient", {
    body: { identifier: DEMO_PHONE, pin: DEMO_PIN },
  });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  patientToken = login.json.token;
  assert.ok(patientToken);
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

test("a patient token still reads every FHIR resource with contact details", async () => {
  const patient = await call("GET", "/fhir/Patient", { token: patientToken });
  assert.equal(patient.status, 200, JSON.stringify(patient.json));
  assert.equal(patient.json.resourceType, "Patient");
  assert.equal(patient.json.telecom?.[0]?.system, "phone");
  assert.ok(patient.json.address?.length > 0);

  const encounter = await call("GET", "/fhir/Encounter", { token: patientToken });
  assert.equal(encounter.status, 200, JSON.stringify(encounter.json));
  assert.ok(encounter.json.total >= 1);
  assert.ok(encounter.json.entry.every((entry) => entry.resource.resourceType === "Encounter"));

  const medications = await call("GET", "/fhir/MedicationRequest", {
    token: patientToken,
  });
  assert.equal(medications.status, 200, JSON.stringify(medications.json));
  assert.ok(medications.json.total >= 1);
  assert.ok(
    medications.json.entry.every(
      (entry) => entry.resource.resourceType === "MedicationRequest",
    ),
  );

  const observations = await call("GET", "/fhir/Observation", {
    token: patientToken,
  });
  assert.equal(observations.status, 200, JSON.stringify(observations.json));
  assert.ok(observations.json.total >= 1);
  assert.ok(
    observations.json.entry.every(
      (entry) => entry.resource.resourceType === "Observation",
    ),
  );
});

test("a laboratory grant reads observations only, without contact details", async () => {
  const grant = await grantConsent({
    providerName: "Bonanjo Lab",
    role: "Laboratory",
    scope: "Lab requests",
  });

  const observations = await call("GET", `/fhir/Observation${codeQuery(grant.shareCode)}`);
  assert.equal(observations.status, 200, JSON.stringify(observations.json));
  assert.ok(observations.json.total >= 1);
  assert.ok(
    observations.json.entry.every(
      (entry) => entry.resource.resourceType === "Observation",
    ),
  );
  assert.match(observations.json.entry[0].resource.code.text, /renal panel/i);

  const encounter = await call("GET", `/fhir/Encounter${codeQuery(grant.shareCode)}`);
  assert.equal(encounter.status, 403, JSON.stringify(encounter.json));
  assert.equal(encounter.json.code, "CONSENT_SCOPE");

  const medications = await call("GET", `/fhir/MedicationRequest${codeQuery(grant.shareCode)}`);
  assert.equal(medications.status, 403, JSON.stringify(medications.json));
  assert.equal(medications.json.code, "CONSENT_SCOPE");

  const patient = await call("GET", `/fhir/Patient${codeQuery(grant.shareCode)}`);
  assert.equal(patient.status, 200, JSON.stringify(patient.json));
  assert.ok(patient.json.identifier?.[0]?.value);
  assert.equal(patient.json.telecom, undefined);
  assert.equal(patient.json.address, undefined);

  const audit = await call("GET", "/v1/patient/audit", { token: patientToken });
  assert.equal(audit.status, 200, JSON.stringify(audit.json));
  assert.ok(
    audit.json.chain.some(
      (event) =>
        event.category === "data-export" && event.actor === "Bonanjo Lab",
    ),
    "the grant read should be written to the audit chain",
  );
});

test("a pharmacist grant stays inside prescriptions even with a broad scope", async () => {
  const grant = await grantConsent({
    providerName: "Pharmacie du Port",
    role: "Pharmacist",
    scope: "Record, prescriptions, labs",
  });

  const medications = await call("GET", `/fhir/MedicationRequest${codeQuery(grant.shareCode)}`);
  assert.equal(medications.status, 200, JSON.stringify(medications.json));
  assert.ok(medications.json.total >= 1);
  assert.ok(
    medications.json.entry.every(
      (entry) => entry.resource.resourceType === "MedicationRequest",
    ),
  );

  const observations = await call("GET", `/fhir/Observation${codeQuery(grant.shareCode)}`);
  assert.equal(observations.status, 403, JSON.stringify(observations.json));
  assert.equal(observations.json.code, "CONSENT_SCOPE");

  const encounter = await call("GET", `/fhir/Encounter${codeQuery(grant.shareCode)}`);
  assert.equal(encounter.status, 403, JSON.stringify(encounter.json));
});

test("a doctor grant follows the declared scope rather than the role", async () => {
  const grant = await grantConsent({
    providerName: "Dr. Narrow Scope",
    role: "Doctor",
    scope: "Lab requests",
  });

  const observations = await call("GET", `/fhir/Observation${codeQuery(grant.shareCode)}`);
  assert.equal(observations.status, 200, JSON.stringify(observations.json));
  assert.ok(observations.json.total >= 1);

  const encounter = await call("GET", `/fhir/Encounter${codeQuery(grant.shareCode)}`);
  assert.equal(encounter.status, 403, JSON.stringify(encounter.json));

  const medications = await call("GET", `/fhir/MedicationRequest${codeQuery(grant.shareCode)}`);
  assert.equal(medications.status, 403, JSON.stringify(medications.json));

  const patient = await call("GET", `/fhir/Patient${codeQuery(grant.shareCode)}`);
  assert.equal(patient.status, 200, JSON.stringify(patient.json));
  assert.equal(patient.json.telecom, undefined);
});

test("unknown codes, missing credentials and revoked grants are refused", async () => {
  const missing = await call("GET", "/fhir/Observation");
  assert.equal(missing.status, 401);

  const unknown = await call("GET", "/fhir/Observation?code=SH-NOPE-0000");
  assert.equal(unknown.status, 403, JSON.stringify(unknown.json));
  assert.equal(unknown.json.code, "CONSENT_INACTIVE");

  const grant = await grantConsent({
    providerName: "Revoked Lab",
    role: "Laboratory",
    scope: "Labs",
  });
  const before = await call("GET", `/fhir/Observation${codeQuery(grant.shareCode)}`);
  assert.equal(before.status, 200, JSON.stringify(before.json));

  const revoked = await call("POST", `/v1/consents/${grant.id}/revoke`, {
    token: patientToken,
  });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));

  const afterRevoke = await call("GET", `/fhir/Observation${codeQuery(grant.shareCode)}`);
  assert.equal(afterRevoke.status, 403, JSON.stringify(afterRevoke.json));
  assert.equal(afterRevoke.json.code, "CONSENT_INACTIVE");
});
