/**
 * HTTP integration test for the WS-4 provider routes.
 *
 * `server.mjs` boots on import, so this test spawns it as a child process
 * against a throwaway JSON store and talks to it over HTTP. It covers the
 * availability read/write pair, the overview aggregate, and the admin gate.
 */

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 9713;
const BASE = `http://127.0.0.1:${PORT}`;
const BACKEND_DIR = new URL(".", import.meta.url);
const TMP = mkdtempSync(join(tmpdir(), "samba-ws4-"));

let child = null;
let doctorToken = "";
let adminToken = "";
let patientToken = "";
let shareCode = "";
let otherDoctorToken = "";
let otherDoctorId = "";
let refillId = "";
let consentId = "";

const PATIENT_PHONE = "677900321";
const OTHER_DOCTOR = {
  username: "kaba",
  pin: "246810",
  fullName: "Dr. Amina Kaba",
  title: "Dr.",
  specialty: "Cardiology",
  licenseNumber: "CM-KABA-1",
  facility: "Bonanjo Heart Clinic",
  city: "Douala",
  phone: "677900322",
  email: "kaba@example.com",
};

function startServer() {
  return spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      STORE_PATH: join(TMP, "store.json"),
      // Point the static roots somewhere empty so nothing is served from disk.
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      // Explicit opt-in: demo clinicians are off by default in production now.
      DEMO_CLINICIANS: "true",
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      // The sweep is triggered explicitly through the admin route in these tests.
      REMINDER_SWEEP_MINUTES: "0",
      MONGODB_URI: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error("server process exited early");
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("server did not become healthy in time");
}

async function moveVisitIntoPast(bookingId) {
  if (child && child.exitCode == null) {
    const old = child;
    await new Promise((resolve) => {
      old.once("exit", resolve);
      old.kill();
    });
  }
  const file = join(TMP, "store.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  const booking = (data.labBookings || []).find((item) => item.id === bookingId);
  assert.ok(booking, "booking exists in the store before moving it");
  booking.when = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  writeFileSync(file, JSON.stringify(data));
  child = startServer();
  child.stdout.on("data", () => {});
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForHealth();
}

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, headers: res.headers };
}

async function login(username, pin) {
  const res = await call("POST", "/v1/auth/provider", { body: { username, pin } });
  assert.equal(res.status, 200, `login ${username} failed: ${JSON.stringify(res.json)}`);
  assert.ok(res.json.token, "login should return a token");
  return res.json.token;
}

before(async () => {
  child = startServer();
  child.stdout.on("data", () => {});
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForHealth();
  doctorToken = await login("nkomo", "123456");
  adminToken = await login("admin", "123456");

  // A consented patient is required for the care-gated routes below.
  const registered = await call("POST", "/v1/auth/register", {
    body: {
      fullName: "Ngwa Test Patient",
      username: "ngwa.test",
      phone: PATIENT_PHONE,
      email: "ngwa.test@example.com",
      pin: "135790",
      city: "Douala",
      birthDate: "1990-04-12",
      bloodType: "O+",
      emergencyContactName: "Ada Ngwa",
      emergencyContactPhone: "677900323",
    },
  });
  assert.equal(registered.status, 201, `patient register failed: ${JSON.stringify(registered.json)}`);
  patientToken = registered.json.token;

  const grant = await call("POST", "/v1/consents", {
    token: patientToken,
    body: {
      providerName: "Dr. Samuel Nkomo",
      role: "Doctor",
      scope: "Record",
      days: 7,
    },
  });
  assert.equal(grant.status, 201, `consent failed: ${JSON.stringify(grant.json)}`);
  shareCode = grant.json.shareCode;
  consentId = grant.json.id;

  const linked = await call("POST", "/v1/care/link", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, shareCode, relationship: "attending" },
  });
  assert.ok([200, 201].includes(linked.status), `care link failed: ${JSON.stringify(linked.json)}`);

  // A prescription + refill request, so the refill queue can be scoped.
  const prescription = await call("POST", "/v1/prescriptions", {
    token: doctorToken,
    body: {
      phone: PATIENT_PHONE,
      medication: "Amlodipine 5 mg",
      dose: "1 tablet in the morning",
      duration: "30 days",
      facility: "Deido Health Centre",
      actor: "Dr. Samuel Nkomo",
    },
  });
  assert.ok([200, 201].includes(prescription.status), JSON.stringify(prescription.json));
  const recordId = prescription.json?.prescription?.id;
  assert.ok(recordId, "prescription should return its record id");
  const refill = await call("POST", "/v1/refills", {
    token: patientToken,
    body: { recordId, note: "Running out" },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  refillId = refill.json.refillRequest.id;

  // A second doctor, so referrals have a real target that is not the requester.
  const otherDoctor = await call("POST", "/v1/auth/provider/register", { body: OTHER_DOCTOR });
  assert.equal(
    otherDoctor.status,
    201,
    `second doctor register failed: ${JSON.stringify(otherDoctor.json)}`,
  );
  otherDoctorToken = otherDoctor.json.token;
  otherDoctorId = otherDoctor.json.profile.id;
});

after(async () => {
  if (child) {
    await new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill();
      setTimeout(resolve, 3000).unref?.();
    });
  }
  rmSync(TMP, { recursive: true, force: true });
});

test("the public sign-up never creates an admin account", async () => {
  // Labs and pharmacies may sign up but start pending (see
  // care-network-http.test.mjs); an admin account can never be created here.
  for (const role of ["admin"]) {
    const username = `self${role}`;
    const res = await call("POST", "/v1/auth/provider/register", {
      body: {
        ...OTHER_DOCTOR,
        username,
        licenseNumber: `CM-SELF-${role.toUpperCase()}`,
        phone: "677900399",
        email: `${username}@example.com`,
        role,
      },
    });
    assert.equal(res.status, 403, `${role}: ${JSON.stringify(res.json)}`);
    const login = await call("POST", "/v1/auth/provider", {
      body: { username, pin: OTHER_DOCTOR.pin },
    });
    assert.equal(login.status, 401, `no ${role} account was created`);
  }
});

test("a login code sign-in marks the patient's email as verified", async () => {
  const email = "ngwa.test@example.com";
  const requested = await call("POST", "/v1/auth/otp/request", {
    body: { identifier: email, audience: "patient", purpose: "login", channel: "email" },
  });
  assert.equal(requested.status, 200, JSON.stringify(requested.json));
  assert.ok(requested.json.devOtp, "test server echoes the OTP");
  const verified = await call("POST", "/v1/auth/otp/verify", {
    body: { identifier: email, audience: "patient", purpose: "login", code: requested.json.devOtp },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.json));
  assert.equal(verified.json.verification.email.verified, true);
  const wallet = await call("GET", "/v1/wallet", { token: verified.json.token });
  assert.equal(wallet.json.verification.email.verified, true);
});

test("provider routes require a clinician token", async () => {
  const overview = await call("GET", "/v1/provider/overview");
  assert.equal(overview.status, 401);
  const availability = await call("GET", "/v1/provider/availability");
  assert.equal(availability.status, 401);
});

test("GET /v1/provider/overview returns the aggregate shape", async () => {
  const res = await call("GET", "/v1/provider/overview", { token: doctorToken });
  assert.equal(res.status, 200);
  const overview = res.json.overview;
  assert.ok(overview, "overview block missing");
  assert.equal(overview.timezone, "Africa/Douala");
  assert.equal(typeof overview.doctor.fullName, "string");
  for (const key of [
    "linkedPatients",
    "todayAppointments",
    "pendingRequests",
    "pendingRefills",
    "unreadMessages",
  ]) {
    assert.equal(typeof overview.counts[key], "number", `counts.${key} should be a number`);
  }
  assert.ok(Array.isArray(overview.today));
  assert.ok(Array.isArray(overview.pendingRequests));
  assert.ok(Array.isArray(overview.recentThreads));
});

test("consent creation rejects an unknown clinician id and a missing scope", async () => {
  const before = await call("GET", "/v1/wallet", { token: patientToken });
  const countBefore = before.json.consents.length;

  const phantom = await call("POST", "/v1/consents", {
    token: patientToken,
    body: {
      clinicianId: "clin-ghost",
      providerName: "Provider",
      role: "Doctor",
      scope: "Record",
      days: 7,
    },
  });
  assert.equal(phantom.status, 404, JSON.stringify(phantom.json));

  const unscoped = await call("POST", "/v1/consents", {
    token: patientToken,
    body: { providerName: "Dr. Nobody", role: "Doctor", days: 7 },
  });
  assert.equal(unscoped.status, 400, JSON.stringify(unscoped.json));

  const after1 = await call("GET", "/v1/wallet", { token: patientToken });
  assert.equal(after1.json.consents.length, countBefore, "a rejected consent must not be stored");

  const real = await call("POST", "/v1/consents", {
    token: patientToken,
    body: { clinicianId: "clin-nkomo", scope: "Record", days: 7 },
  });
  assert.equal(real.status, 201, JSON.stringify(real.json));
  assert.equal(real.json.clinicianId, "clin-nkomo");
  assert.equal(real.json.providerName, "Dr. Samuel Nkomo");
  assert.equal(real.json.scope, "Record");

  // Leave the wallet as this suite found it, so the later access tests still
  // see exactly one live grant.
  const cleaned = await call("POST", `/v1/consents/${real.json.id}/revoke`, {
    token: patientToken,
  });
  assert.equal(cleaned.status, 200, JSON.stringify(cleaned.json));
});

test("consent and appointment collections answer JSON, and DELETE revokes a grant", async () => {
  // Report D3: both documented GETs used to fall through to the SPA index.
  const consents = await call("GET", "/v1/consents", { token: patientToken });
  assert.equal(consents.status, 200, JSON.stringify(consents.json));
  assert.match(
    consents.headers.get("content-type") || "",
    /charset=utf-8/i,
    "JSON responses must declare UTF-8 or clients decode accents as Latin-1",
  );
  assert.ok(Array.isArray(consents.json.consents), "consents must be a JSON array");
  assert.ok(consents.json.consents.length >= 1);

  const appointments = await call("GET", "/v1/appointments", { token: patientToken });
  assert.equal(appointments.status, 200, JSON.stringify(appointments.json));
  assert.ok(Array.isArray(appointments.json.appointments), "appointments must be a JSON array");

  // The collections are patient-only, like the rest of the wallet.
  const anonymous = await call("GET", "/v1/consents");
  assert.equal(anonymous.status, 401);

  // Report D4: DELETE on the grant itself must revoke, not 404.
  const created = await call("POST", "/v1/consents", {
    token: patientToken,
    body: { clinicianId: "clin-nkomo", scope: "Record", days: 7 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const revoked = await call("DELETE", `/v1/consents/${created.json.id}`, { token: patientToken });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
  assert.equal(revoked.json.status, "revoked");

  const missing = await call("DELETE", "/v1/consents/does-not-exist", { token: patientToken });
  assert.equal(missing.status, 404, JSON.stringify(missing.json));
});

test("registration names the field that is wrong, including duplicates", async () => {
  // Report D9: one aggregate "required fields" sentence used to cover every
  // failure, so a duplicate username looked like a missing field.
  const base = {
    fullName: "Error Case Patient",
    username: "error.case.one",
    phone: "677900501",
    email: "error.case.one@example.com",
    pin: "135790",
    city: "Douala",
    birthDate: "1992-02-02",
    bloodType: "A+",
    emergencyContactName: "Ada Case",
    emergencyContactPhone: "677900502",
  };

  const shortPin = await call("POST", "/v1/auth/register", { body: { ...base, pin: "123" } });
  assert.equal(shortPin.status, 400);
  assert.match(shortPin.json.error, /PIN/i, shortPin.json.error);

  const badEmail = await call("POST", "/v1/auth/register", {
    body: { ...base, email: "not-an-email" },
  });
  assert.equal(badEmail.status, 400);
  assert.match(badEmail.json.error, /email/i, badEmail.json.error);

  const duplicateUsername = await call("POST", "/v1/auth/register", {
    body: { ...base, username: "ngwa.test", phone: "677900503" },
  });
  assert.equal(duplicateUsername.status, 409);
  assert.match(duplicateUsername.json.error, /username/i, duplicateUsername.json.error);

  const duplicateEmail = await call("POST", "/v1/auth/register", {
    body: { ...base, username: "error.case.two", email: "ngwa.test@example.com" },
  });
  assert.equal(duplicateEmail.status, 409);
  assert.match(duplicateEmail.json.error, /email/i, duplicateEmail.json.error);
});

test("availability round-trips and honours an explicitly empty week", async () => {
  const initial = await call("GET", "/v1/provider/availability", { token: doctorToken });
  assert.equal(initial.status, 200);
  assert.ok(Array.isArray(initial.json.availability.weekly));
  assert.ok(initial.json.availability.weekly.length > 0, "seeded doctor has a default week");

  const custom = {
    slotMinutes: 20,
    weekly: [{ day: 2, start: "08:00", end: "11:00" }],
    timeOff: [{ from: "2026-12-24T00:00:00.000Z", to: "2026-12-26T00:00:00.000Z", reason: "holiday" }],
  };
  const saved = await call("PUT", "/v1/provider/availability", { token: doctorToken, body: custom });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.availability.slotMinutes, 20);

  const reread = await call("GET", "/v1/provider/availability", { token: doctorToken });
  assert.deepEqual(reread.json.availability.weekly, [{ day: 2, start: "08:00", end: "11:00" }]);
  assert.equal(reread.json.availability.timeOff.length, 1);
  assert.equal(reread.json.availability.timeOff[0].reason, "holiday");

  const cleared = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { slotMinutes: 30, weekly: [], timeOff: [] },
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.json.availability.weekly, []);
});

test("availability rejects malformed windows and time-off blocks", async () => {
  const badWindow = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { weekly: [{ day: 1, start: "12:00", end: "09:00" }] },
  });
  assert.equal(badWindow.status, 400);

  const badTimeOff = await call("PUT", "/v1/provider/availability", {
    token: doctorToken,
    body: { weekly: [], timeOff: [{ from: "2026-12-26T00:00:00.000Z", to: "2026-12-24T00:00:00.000Z" }] },
  });
  assert.equal(badTimeOff.status, 400);
});

test("GET /v1/admin/ops is admin-only and returns the ops snapshot", async () => {
  const denied = await call("GET", "/v1/admin/ops", { token: doctorToken });
  assert.equal(denied.status, 403);

  const res = await call("GET", "/v1/admin/ops", { token: adminToken });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.json.consents));
  assert.ok(Array.isArray(res.json.logs));
  assert.ok(Array.isArray(res.json.ledger.entries));
});

test("GET /v1/provider/labs is consent-scoped and rejects an unlinked patient", async () => {
  const denied = await call("GET", "/v1/provider/labs?phone=677000999", { token: doctorToken });
  assert.equal(denied.status, 403);

  const res = await call("GET", "/v1/provider/labs", { token: doctorToken });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.json.labs));
  for (const lab of res.json.labs) {
    assert.equal(lab.kind, "lab");
    assert.equal(lab.patientPhone, PATIENT_PHONE, "only the consented roster is visible");
  }
});

test("lab orders validate input, require a care link, and close exactly once", async () => {
  const anonymous = await call("GET", "/v1/provider/lab-orders");
  assert.equal(anonymous.status, 401);

  const noTest = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE },
  });
  assert.equal(noTest.status, 400);

  const badPriority = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, test: "HbA1c", priority: "asap" },
  });
  assert.equal(badPriority.status, 400);

  const unknownPatient = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: { patientPhone: "677000999", test: "HbA1c" },
  });
  assert.equal(unknownPatient.status, 404);

  const created = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, test: "HbA1c", reason: "Diabetes review", priority: "urgent" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const order = created.json.order;
  assert.equal(order.status, "pending");
  assert.equal(order.priority, "urgent");
  assert.equal(order.patientPhone, PATIENT_PHONE);

  const listed = await call("GET", "/v1/provider/lab-orders?status=pending", { token: doctorToken });
  assert.equal(listed.status, 200);
  assert.ok(listed.json.orders.some((item) => item.id === order.id));

  const otherDoctorSees = await call("GET", "/v1/provider/lab-orders", { token: otherDoctorToken });
  assert.equal(otherDoctorSees.status, 200);
  assert.ok(!otherDoctorSees.json.orders.some((item) => item.id === order.id), "orders are per-clinician");

  const notMine = await call("POST", `/v1/provider/lab-orders/${order.id}/close`, {
    token: otherDoctorToken,
    body: { status: "completed" },
  });
  assert.equal(notMine.status, 403);

  const badStatus = await call("POST", `/v1/provider/lab-orders/${order.id}/close`, {
    token: doctorToken,
    body: { status: "maybe" },
  });
  assert.equal(badStatus.status, 400);

  const noResult = await call("POST", `/v1/provider/lab-orders/${order.id}/close`, {
    token: doctorToken,
    body: { status: "completed" },
  });
  assert.equal(noResult.status, 400, "completing an order needs a result");

  const closed = await call("POST", `/v1/provider/lab-orders/${order.id}/close`, {
    token: doctorToken,
    body: {
      status: "completed",
      summary: "HbA1c above target",
      values: [{ name: "HbA1c", value: "8.2", unit: "%", range: "4.0-5.6", flag: "high" }],
    },
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal(closed.json.order.status, "completed");
  assert.ok(closed.json.order.closedAt);
  assert.ok(closed.json.order.resultRecordId, "the order points at its result record");
  assert.equal(closed.json.record.kind, "lab");
  assert.equal(closed.json.record.title, "HbA1c");
  assert.match(closed.json.record.summary, /HbA1c above target/);
  assert.match(closed.json.record.details.HbA1c, /8\.2 %/);

  const again = await call("POST", `/v1/provider/lab-orders/${order.id}/close`, {
    token: doctorToken,
    body: { status: "cancelled" },
  });
  assert.equal(again.status, 409);

  const missing = await call("POST", "/v1/provider/lab-orders/does-not-exist/close", {
    token: doctorToken,
    body: { status: "completed" },
  });
  assert.equal(missing.status, 404);
});

test("a lab order is written to the patient's audit trail", async () => {
  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, { token: doctorToken });
  assert.equal(chart.status, 200);
  const actions = (chart.json.logs || []).map((entry) => entry.action);
  assert.ok(
    actions.some((action) => action.startsWith("Ordered lab test")),
    `expected an "Ordered lab test" log, got ${JSON.stringify(actions)}`,
  );
});

test("the colleague picker lists other doctors only, never the caller", async () => {
  const res = await call("GET", "/v1/provider/colleagues", { token: doctorToken });
  assert.equal(res.status, 200);
  const ids = res.json.colleagues.map((item) => item.id);
  assert.ok(ids.includes(otherDoctorId), "the second doctor is listed");
  assert.ok(!ids.includes("clin-nkomo"), "the caller is not listed");
  for (const colleague of res.json.colleagues) {
    assert.equal(typeof colleague.specialty, "string");
    assert.ok(!("token" in colleague) && !("pinHash" in colleague), "no secrets leak");
  }
  const pharmacist = await call("GET", "/v1/provider/colleagues", {
    token: await login("deido", "123456"),
  });
  assert.equal(pharmacist.status, 403);
});

test("referrals validate the target and cannot be sent to yourself or a pharmacist", async () => {
  const anonymous = await call("GET", "/v1/provider/referrals");
  assert.equal(anonymous.status, 401);

  const noTarget = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, reason: "Needs a cardiology opinion" },
  });
  assert.equal(noTarget.status, 400);

  const self = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toUsername: "nkomo",
      reason: "Needs a cardiology opinion",
    },
  });
  assert.equal(self.status, 400);

  const pharmacist = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toUsername: "deido",
      reason: "Needs a cardiology opinion",
    },
  });
  assert.equal(pharmacist.status, 400);

  const shortReason = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, toClinicianId: otherDoctorId, reason: "x" },
  });
  assert.equal(shortReason.status, 400);
});

test("a referral round-trips: create, duplicate guard, incoming inbox, accept once", async () => {
  const created = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toClinicianId: otherDoctorId,
      reason: "Uncontrolled hypertension, needs cardiology review",
      urgency: "soon",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const referral = created.json.referral;
  assert.equal(referral.status, "pending");
  assert.equal(referral.toClinicianId, otherDoctorId);
  assert.equal(referral.urgency, "soon");
  assert.equal(referral.specialty, "Cardiology", "specialty falls back to the target's");

  const duplicate = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toUsername: OTHER_DOCTOR.username,
      reason: "Second opinion again",
    },
  });
  assert.equal(duplicate.status, 409);

  const senderView = await call("GET", "/v1/provider/referrals", { token: doctorToken });
  assert.equal(senderView.status, 200);
  assert.ok(senderView.json.outgoing.some((item) => item.id === referral.id));
  assert.ok(!senderView.json.incoming.some((item) => item.id === referral.id));

  const inbox = await call("GET", "/v1/provider/referrals", { token: otherDoctorToken });
  assert.equal(inbox.status, 200);
  const incoming = inbox.json.incoming.find((item) => item.id === referral.id);
  assert.ok(incoming, "the addressee sees the referral");
  assert.equal(incoming.patientName, "Ngwa Test Patient");

  const notAddressee = await call("POST", `/v1/provider/referrals/${referral.id}/respond`, {
    token: doctorToken,
    body: { action: "accept" },
  });
  assert.equal(notAddressee.status, 403);

  const badAction = await call("POST", `/v1/provider/referrals/${referral.id}/respond`, {
    token: otherDoctorToken,
    body: { action: "maybe" },
  });
  assert.equal(badAction.status, 400);

  const accepted = await call("POST", `/v1/provider/referrals/${referral.id}/respond`, {
    token: otherDoctorToken,
    body: { action: "accept", note: "Booked for Friday" },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal(accepted.json.referral.status, "accepted");
  assert.equal(accepted.json.referral.responseNote, "Booked for Friday");

  const twice = await call("POST", `/v1/provider/referrals/${referral.id}/respond`, {
    token: otherDoctorToken,
    body: { action: "decline" },
  });
  assert.equal(twice.status, 409);

  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, { token: doctorToken });
  const actions = (chart.json.logs || []).map((entry) => entry.action);
  assert.ok(actions.some((action) => action.startsWith("Referred to")));
  assert.ok(actions.some((action) => action === "Referral accepted"));
});

test("an outgoing referral can be withdrawn while pending and closed once accepted", async () => {
  const created = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toUsername: OTHER_DOCTOR.username,
      reason: "Second opinion for review",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const first = created.json.referral;

  const wrongDoctor = await call("POST", `/v1/provider/referrals/${first.id}/withdraw`, {
    token: otherDoctorToken,
    body: {},
  });
  assert.equal(wrongDoctor.status, 403);

  const withdrawn = await call("POST", `/v1/provider/referrals/${first.id}/withdraw`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.json));
  assert.equal(withdrawn.json.referral.status, "withdrawn");

  const again = await call("POST", "/v1/provider/referrals", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      toUsername: OTHER_DOCTOR.username,
      reason: "Second opinion again",
    },
  });
  assert.equal(again.status, 201, "a withdrawn referral no longer blocks a new one");
  const second = again.json.referral;

  const accepted = await call("POST", `/v1/provider/referrals/${second.id}/respond`, {
    token: otherDoctorToken,
    body: { action: "accept" },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));

  const cannotWithdraw = await call("POST", `/v1/provider/referrals/${second.id}/withdraw`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(cannotWithdraw.status, 409);

  const closeWrong = await call("POST", `/v1/provider/referrals/${second.id}/close`, {
    token: otherDoctorToken,
    body: {},
  });
  assert.equal(closeWrong.status, 403);

  const closed = await call("POST", `/v1/provider/referrals/${second.id}/close`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal(closed.json.referral.status, "completed");

  const closeTwice = await call("POST", `/v1/provider/referrals/${second.id}/close`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(closeTwice.status, 409);
});

test("a prescription can be edited, stopped and deleted by its author only", async () => {
  const created = await call("POST", "/v1/prescriptions", {
    token: doctorToken,
    body: {
      phone: PATIENT_PHONE,
      medication: "Paracetamol 500 mg",
      dose: "1 tablet",
      duration: "5 days",
      instructions: "Take with food",
      facility: "Deido Health Centre",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const id = created.json.prescription.id;

  const refill = await call("POST", "/v1/refills", {
    token: patientToken,
    body: { recordId: id, note: "Test refill" },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  const declined = await call("POST", `/v1/provider/refills/${refill.json.refillRequest.id}/decline`, {
    token: doctorToken,
    body: { reason: "Out of stock" },
  });
  assert.equal(declined.status, 200, JSON.stringify(declined.json));
  assert.equal(declined.json.refillRequest.status, "declined");
  assert.equal(declined.json.refillRequest.decisionNote, "Out of stock");

  const forbidden = await call("PATCH", `/v1/prescriptions/${id}`, {
    token: otherDoctorToken,
    body: { medication: "Ibuprofen 400 mg" },
  });
  assert.equal(forbidden.status, 403);

  const edited = await call("PATCH", `/v1/prescriptions/${id}`, {
    token: doctorToken,
    body: {
      medication: "Paracetamol 1 g",
      dose: "2 tablets",
      duration: "7 days",
      instructions: "Take at night",
    },
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.prescription.title, "Paracetamol 1 g");
  assert.equal(edited.json.prescription.subtitle, "2 tablets, 7 days");
  assert.equal(edited.json.prescription.summary, "Take at night");
  assert.ok(edited.json.prescription.hash, "the edit refreshes the integrity hash");

  const stopped = await call("POST", `/v1/prescriptions/${id}/stop`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
  assert.equal(stopped.json.prescription.details.Status, "Stopped");

  const deleted = await call("DELETE", `/v1/prescriptions/${id}`, { token: doctorToken });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(deleted.json.deleted, true);

  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, {
    token: doctorToken,
  });
  assert.ok(!(chart.json.records || []).some((item) => item.id === id));
  const actions = (chart.json.logs || []).map((entry) => entry.action);
  assert.ok(actions.some((action) => action.startsWith("Updated prescription")));
  assert.ok(actions.some((action) => action.startsWith("Stopped prescription")));
  assert.ok(actions.some((action) => action.startsWith("Deleted prescription")));
});

test("a visit note can be edited and deleted by its author only", async () => {
  const created = await call("POST", "/v1/visits", {
    token: doctorToken,
    body: {
      phone: PATIENT_PHONE,
      summary: "Initial note",
      actor: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
    },
  });
  assert.ok([200, 201].includes(created.status), JSON.stringify(created.json));
  const id = created.json.id;

  const forbidden = await call("PATCH", `/v1/visits/${id}`, {
    token: otherDoctorToken,
    body: { summary: "Changed by another doctor" },
  });
  assert.equal(forbidden.status, 403);

  const edited = await call("PATCH", `/v1/visits/${id}`, {
    token: doctorToken,
    body: { summary: "Updated note" },
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.note.summary, "Updated note");
  assert.ok(edited.json.note.hash);

  const deleted = await call("DELETE", `/v1/visits/${id}`, { token: doctorToken });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, {
    token: doctorToken,
  });
  assert.ok(!(chart.json.records || []).some((item) => item.id === id));
});

test("a doctor only works refills for patients on their own roster", async () => {
  const mine = await call("GET", "/v1/provider/refills", { token: doctorToken });
  assert.equal(mine.status, 200);
  assert.ok(
    mine.json.refillRequests.some((item) => item.id === refillId),
    "the linked patient's refill is visible",
  );

  const other = await call("GET", "/v1/provider/refills", { token: otherDoctorToken });
  assert.equal(other.status, 200);
  assert.ok(
    !other.json.refillRequests.some((item) => item.id === refillId),
    "an unrelated doctor must not see this patient's refill",
  );

  const otherOverview = await call("GET", "/v1/provider/overview", { token: otherDoctorToken });
  assert.equal(otherOverview.status, 200);
  assert.equal(
    otherOverview.json.overview.counts.pendingRefills,
    0,
    "the overview counter uses the same roster scope as the refill tab",
  );

  const denied = await call("POST", `/v1/provider/refills/${refillId}/decline`, {
    token: otherDoctorToken,
    body: {},
  });
  assert.equal(denied.status, 403);

  const pharmacist = await call("GET", "/v1/provider/refills", {
    token: await login("deido", "123456"),
  });
  assert.ok(
    pharmacist.json.refillRequests.some((item) => item.id === refillId),
    "the pharmacy counter keeps its shared queue",
  );

  const fulfilled = await call("POST", `/v1/provider/refills/${refillId}/fulfill`, {
    token: doctorToken,
    body: {},
  });
  assert.equal(fulfilled.status, 200, JSON.stringify(fulfilled.json));
  assert.equal(fulfilled.json.refillRequest.status, "fulfilled");
});

test("a lab order a doctor places is visible in the patient's own wallet", async () => {
  const created = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: {
      patientPhone: PATIENT_PHONE,
      test: "Complete blood count",
      reason: "Fatigue for two weeks",
      priority: "urgent",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const orderId = created.json.order.id;

  const wallet = await call("GET", "/v1/wallet", { token: patientToken });
  assert.equal(wallet.status, 200, JSON.stringify(wallet.json));
  const listed = (wallet.json.labOrders || []).find((item) => item.id === orderId);
  assert.ok(listed, "an open order must reach the patient wallet, not only the doctor queue");
  assert.equal(listed.status, "pending");
  assert.equal(listed.test, "Complete blood count");
  assert.equal(listed.priority, "urgent");
  assert.equal(listed.clinicianName, "Dr. Samuel Nkomo");

  const other = (wallet.json.labOrders || []).filter((item) => item.id !== orderId);
  assert.ok(
    other.every((item) => item.patientPhone === undefined),
    "the patient view exposes only their own order fields",
  );

  const closed = await call("POST", `/v1/provider/lab-orders/${orderId}/close`, {
    token: doctorToken,
    body: {
      status: "completed",
      summary: "White cell count normal",
      values: [{ name: "WBC", value: "6.4", unit: "10^9/L" }],
    },
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));

  const after = await call("GET", "/v1/wallet", { token: patientToken });
  const updated = (after.json.labOrders || []).find((item) => item.id === orderId);
  assert.equal(updated.status, "completed", "closing the order updates what the patient sees");
  const result = (after.json.records || []).find(
    (item) => item.id === closed.json.record.id && item.kind === "lab",
  );
  assert.ok(result, "a completed lab order must produce a patient-visible result");
  assert.match(result.summary, /White cell count normal/);
});

test("a lab result the patient books alone stays private from the linked doctor", async () => {
  let slot = "";
  for (let offset = 1; offset <= 8 && !slot; offset += 1) {
    const day = new Date(Date.now() + offset * 86400000 + 3600000).toISOString().slice(0, 10);
    const res = await call("GET", `/v1/labs/directory/clin-bonanjo/slots?date=${day}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    if (res.json.slots.length) slot = res.json.slots[0];
  }
  assert.ok(slot, "the seeded lab has an open slot in the next week");

  const booked = await call("POST", "/v1/lab-bookings", {
    token: patientToken,
    body: { labId: "clin-bonanjo", exams: ["malaria"], when: slot },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const booking = booked.json.booking;
  const labToken = await login("bonanjo", "123456");
  const confirmed = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/confirm`, {
    token: labToken,
    body: {},
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  const earlySample = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/sample`, {
    token: labToken,
    body: {},
  });
  assert.equal(earlySample.status, 409, "the lab cannot record a sample before the visit");
  await moveVisitIntoPast(booking.id);
  const sampled = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/sample`, {
    token: labToken,
    body: {},
  });
  assert.equal(sampled.status, 200, JSON.stringify(sampled.json));
  const result = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/result`, {
    token: labToken,
    body: {
      summary: "Malaria rapid test negative",
      values: [{ name: "Malaria RDT", value: "Negative", flag: "normal" }],
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const recordId = result.json.booking.resultRecordId;
  assert.ok(recordId);

  const wallet = await call("GET", "/v1/wallet", { token: patientToken });
  assert.ok(
    (wallet.json.records || []).some((item) => item.id === recordId),
    "the patient still sees their own result",
  );

  // The doctor has an active consent for this patient, but did not order this
  // test: it must stay out of their labs list, while their own ordered result stays.
  const doctorLabs = await call("GET", `/v1/provider/labs?phone=${PATIENT_PHONE}`, {
    token: doctorToken,
  });
  assert.equal(doctorLabs.status, 200, JSON.stringify(doctorLabs.json));
  assert.ok(
    !doctorLabs.json.labs.some((item) => item.id === recordId || item.labBookingId === booking.id),
    "a self-booked lab result must not reach a doctor",
  );
  const allDoctorLabs = await call("GET", "/v1/provider/labs", { token: doctorToken });
  assert.ok(
    !allDoctorLabs.json.labs.some((item) => item.id === recordId || item.labBookingId === booking.id),
    "the unfiltered list also keeps it private",
  );
  assert.ok(
    allDoctorLabs.json.labs.some((item) => item.kind === "lab" && item.labOrderId),
    "the doctor still sees a result for a test they ordered",
  );
  const otherLabs = await call("GET", "/v1/provider/labs", { token: otherDoctorToken });
  assert.ok(!otherLabs.json.labs.some((item) => item.id === recordId));
});

test("GET /v1/provider/access reports the scope, the expiry and the audit trail", async () => {
  const res = await call("GET", "/v1/provider/access", { token: doctorToken });
  assert.equal(res.status, 200);
  const entry = res.json.access.find((item) => item.patientPhone === PATIENT_PHONE);
  assert.ok(entry, "the linked patient is listed");
  assert.equal(entry.live, true);
  assert.equal(entry.consent.scope, "Record");
  assert.ok(entry.consent.expiresAt, "an expiry is exposed");
  assert.ok(entry.daysLeft >= 6 && entry.daysLeft <= 7, `unexpected daysLeft ${entry.daysLeft}`);
  assert.ok(Array.isArray(entry.recentLogs) && entry.recentLogs.length > 0, "audit trail present");
  for (const log of entry.recentLogs) {
    assert.equal(typeof log.action, "string");
    assert.equal(typeof log.at, "string");
  }

  const anonymous = await call("GET", "/v1/provider/access");
  assert.equal(anonymous.status, 401);
});

test("revoking the patient's consent closes every provider read until it is renewed", async () => {
  const revoked = await call("POST", `/v1/consents/${consentId}/revoke`, { token: patientToken });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));

  const roster = await call("GET", "/v1/care/patients", { token: doctorToken });
  assert.ok(
    !roster.json.patients.some((item) => item.patientPhone === PATIENT_PHONE),
    "a revoked consent must drop the patient from the roster",
  );

  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, { token: doctorToken });
  assert.equal(chart.status, 403, "the consented record must not be readable after a revoke");

  const labs = await call("GET", `/v1/provider/labs?phone=${PATIENT_PHONE}`, { token: doctorToken });
  assert.equal(labs.status, 403);

  const order = await call("POST", "/v1/provider/lab-orders", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, test: "Creatinine" },
  });
  assert.equal(order.status, 403, "no new order without a live consent");

  const access = await call("GET", "/v1/provider/access", { token: doctorToken });
  const entry = access.json.access.find((item) => item.patientPhone === PATIENT_PHONE);
  assert.equal(entry.live, false);
  assert.equal(entry.consent.status, "revoked");

  // The reminder that asks for the renewal is the one message that must still
  // reach the patient after the record itself is closed.
  const reminder = await call("POST", "/v1/messages", {
    token: doctorToken,
    body: { patientPhone: PATIENT_PHONE, body: "Please renew your Samba Health access." },
  });
  assert.equal(reminder.status, 201, JSON.stringify(reminder.json));

  const stranger = await call("POST", "/v1/messages", {
    token: otherDoctorToken,
    body: { patientPhone: PATIENT_PHONE, body: "Unrelated doctor" },
  });
  assert.equal(stranger.status, 403, "a clinician with no relationship still cannot message");

  const renewed = await call("POST", `/v1/consents/${consentId}/renew`, { token: patientToken });
  assert.equal(renewed.status, 200, JSON.stringify(renewed.json));

  const restored = await call("GET", "/v1/care/patients", { token: doctorToken });
  assert.ok(
    restored.json.patients.some((item) => item.patientPhone === PATIENT_PHONE),
    "renewing the consent restores access without re-linking",
  );
  const chartAgain = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, {
    token: doctorToken,
  });
  assert.equal(chartAgain.status, 200);
});

test("the patient's language is saved and rejects anything but en/fr", async () => {
  const anonymous = await call("PUT", "/v1/patient/language", { body: { language: "fr" } });
  assert.equal(anonymous.status, 401);

  const bad = await call("PUT", "/v1/patient/language", {
    token: patientToken,
    body: { language: "de" },
  });
  assert.equal(bad.status, 400);

  const saved = await call("PUT", "/v1/patient/language", {
    token: patientToken,
    body: { language: "fr" },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.language, "fr");

  const wallet = await call("GET", "/v1/wallet", { token: patientToken });
  assert.equal(wallet.status, 200);
  assert.equal(wallet.json.patient.language, "fr", "the choice is stored on the wallet");
});

test("a repeated Idempotency-Key returns the original message and writes once", async () => {
  const key = `message-retry-${Date.now()}`;
  const payload = { clinicianId: "clin-nkomo", body: "Retry-safe hello" };
  const first = await call("POST", "/v1/messages", {
    token: patientToken,
    body: payload,
    headers: { "Idempotency-Key": key },
  });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  const messageId = first.json.message.id;

  const replay = await call("POST", "/v1/messages", {
    token: patientToken,
    body: payload,
    headers: { "Idempotency-Key": key },
  });
  assert.equal(replay.status, 201, JSON.stringify(replay.json));
  assert.equal(replay.headers.get("idempotency-replayed"), "true");
  assert.equal(replay.json.message.id, messageId, "the original response is replayed");

  const conflict = await call("POST", "/v1/messages", {
    token: patientToken,
    body: { ...payload, body: "A different payload" },
    headers: { "Idempotency-Key": key },
  });
  assert.equal(conflict.status, 409, JSON.stringify(conflict.json));

  const thread = await call("GET", `/v1/messages/threads/th-${PATIENT_PHONE}-clin-nkomo`, {
    token: patientToken,
  });
  const copies = (thread.json.messages || []).filter((item) => item.body === payload.body);
  assert.equal(copies.length, 1, "the retry did not append a second message");
});

test("the renewal reminder leaves the app over SMS and email, once per cooldown", async () => {
  const before = await call("GET", "/v1/provider/access", { token: doctorToken });
  const entry = before.json.access.find((item) => item.patientPhone === PATIENT_PHONE);
  assert.ok(entry, "the care link is listed");
  assert.equal(entry.lastReminderAt, "", "no reminder has been sent yet");

  const sent = await call("POST", `/v1/provider/access/${entry.linkId}/remind`, {
    token: doctorToken,
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  assert.ok(sent.json.remindedAt, "the send time is returned");
  assert.match(sent.json.message.body, /Dr\. Samuel Nkomo/);
  assert.match(
    sent.json.message.body,
    /renouveler|renew/i,
    "the reminder follows the patient's saved language",
  );
  assert.match(sent.json.message.body, /Samba Health :/, "French copy, not the English one");

  const channels = sent.json.delivered.map((item) => item.channel).sort();
  assert.deepEqual(channels, ["email", "sms"], "both channels are attempted");
  for (const item of sent.json.delivered) {
    assert.equal(item.ok, true, JSON.stringify(item));
    assert.ok(item.maskedDest, "a masked destination is reported");
    assert.ok(!item.maskedDest.includes(PATIENT_PHONE), "the phone is masked");
    assert.ok(!item.maskedDest.includes("ngwa.test@"), "the email is masked");
  }

  const thread = await call("GET", `/v1/messages/threads/th-${PATIENT_PHONE}-clin-nkomo`, {
    token: doctorToken,
  });
  assert.equal(thread.status, 200);
  const messages = thread.json.messages || [];
  assert.equal(
    messages[messages.length - 1]?.body,
    sent.json.message.body,
    "the in-app copy matches what was texted",
  );

  const again = await call("POST", `/v1/provider/access/${entry.linkId}/remind`, {
    token: doctorToken,
  });
  assert.equal(again.status, 429, "a second send inside the cooldown is refused");
  assert.ok(again.json.retryAfterMinutes >= 1, "the wait is reported in minutes");

  const after = await call("GET", "/v1/provider/access", { token: doctorToken });
  const refreshed = after.json.access.find((item) => item.patientPhone === PATIENT_PHONE);
  assert.ok(refreshed.lastReminderAt, "the send time is stored on the care link");

  const chart = await call("GET", `/v1/provider/patient?phone=${PATIENT_PHONE}`, { token: doctorToken });
  const reminderLogs = (chart.json.logs || []).filter((item) =>
    item.action.startsWith("Renewal reminder sent"),
  );
  assert.equal(reminderLogs.length, 1, "the reminder is written to the patient's audit trail");
  assert.equal(
    reminderLogs[0].action,
    "Renewal reminder sent (app only)",
    "log mode must not claim an SMS or email delivery",
  );

  const stranger = await call("POST", `/v1/provider/access/${entry.linkId}/remind`, {
    token: otherDoctorToken,
  });
  assert.equal(stranger.status, 404, "another doctor cannot remind through this link");
});

test("the unattended sweep chases an expiring grant once, in the patient's language", async () => {
  const phone = "677900421";
  const registered = await call("POST", "/v1/auth/register", {
    body: {
      fullName: "Bello Ateba",
      username: "bello.sweep",
      phone,
      email: "bello.sweep@example.com",
      pin: "135791",
      city: "Douala",
      birthDate: "1988-02-03",
      bloodType: "A+",
      emergencyContactName: "Ada Ateba",
      emergencyContactPhone: "677900422",
      language: "fr",
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));

  const grant = await call("POST", "/v1/consents", {
    token: registered.json.token,
    body: {
      providerName: "Dr. Samuel Nkomo",
      role: "Doctor",
      scope: "Record",
      days: 1,
    },
  });
  assert.equal(grant.status, 201, JSON.stringify(grant.json));
  const linked = await call("POST", "/v1/care/link", {
    token: doctorToken,
    body: { patientPhone: phone, shareCode: grant.json.shareCode, relationship: "followup" },
  });
  assert.ok([200, 201].includes(linked.status), JSON.stringify(linked.json));

  const denied = await call("POST", "/v1/admin/reminders/sweep", { token: doctorToken });
  assert.equal(denied.status, 403, "only an operator can run the sweep on demand");

  const first = await call("POST", "/v1/admin/reminders/sweep", { token: adminToken });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const chased = first.json.sent.filter((item) => item.patientPhone === phone);
  assert.equal(chased.length, 1, "the expiring grant is chased");
  assert.equal(chased[0].language, "fr", "the language given at registration is honoured");
  assert.ok(first.json.checked >= 2, "the sweep looks at every care link");

  const second = await call("POST", "/v1/admin/reminders/sweep", { token: adminToken });
  assert.equal(second.status, 200);
  assert.ok(
    !second.json.sent.some((item) => item.patientPhone === phone),
    "the same expiry window is never chased twice",
  );

  const access = await call("GET", "/v1/provider/access", { token: doctorToken });
  const entry = access.json.access.find((item) => item.patientPhone === phone);
  assert.ok(entry?.lastReminderAt, "the automatic reminder is timestamped on the link");

  const chart = await call("GET", `/v1/provider/patient?phone=${phone}`, { token: doctorToken });
  const autoLogs = (chart.json.logs || []).filter((item) =>
    item.action.startsWith("Automatic renewal reminder sent"),
  );
  assert.equal(autoLogs.length, 1);
  assert.equal(autoLogs[0].action, "Automatic renewal reminder sent (app only)");

  const thread = await call("GET", `/v1/messages/threads/th-${phone}-clin-nkomo`, {
    token: doctorToken,
  });
  const last = thread.json.messages[thread.json.messages.length - 1];
  assert.match(last.body, /renouveler/i, "the threaded copy matches the SMS language");
});

test("the doctor can close a care relationship and it leaves every roster", async () => {
  const access = await call("GET", "/v1/provider/access", { token: doctorToken });
  const entry = access.json.access.find((item) => item.patientPhone === PATIENT_PHONE);
  assert.ok(entry, "the care link is listed before it is ended");

  const ended = await call("POST", `/v1/care/link/${entry.linkId}/end`, { token: doctorToken });
  assert.equal(ended.status, 200, JSON.stringify(ended.json));
  assert.equal(ended.json.link.status, "ended");

  const wallet = await call("GET", "/v1/wallet", { token: patientToken });
  const grant = (wallet.json.consents || []).find((item) => item.id === consentId);
  assert.equal(
    grant?.status,
    "revoked",
    "ending the relationship revokes the share grant so the code cannot be reused",
  );

  const after = await call("GET", "/v1/provider/access", { token: doctorToken });
  assert.ok(
    !after.json.access.some((item) => item.patientPhone === PATIENT_PHONE),
    "an ended link leaves the access list",
  );

  const roster = await call("GET", "/v1/care/patients", { token: doctorToken });
  assert.ok(!roster.json.patients.some((item) => item.patientPhone === PATIENT_PHONE));

  const remind = await call("POST", `/v1/provider/access/${entry.linkId}/remind`, {
    token: doctorToken,
  });
  assert.equal(remind.status, 409, "an ended relationship cannot be reminded");
});

test("a pharmacist cannot publish doctor availability", async () => {
  const token = await login("deido", "123456");
  const res = await call("PUT", "/v1/provider/availability", {
    token,
    body: { weekly: [{ day: 1, start: "09:00", end: "10:00" }] },
  });
  assert.equal(res.status, 403);
});

test("a doctor can choose which visit reminder stages apply", async () => {
  const initial = await call("GET", "/v1/provider/reminder-settings", { token: doctorToken });
  assert.equal(initial.status, 200, JSON.stringify(initial.json));
  assert.deepEqual(initial.json.settings.reminderLeads, ["14d", "7d", "1d", "2h"]);
  assert.deepEqual(initial.json.stages, ["14d", "7d", "1d", "2h"]);

  const saved = await call("PUT", "/v1/provider/reminder-settings", {
    token: doctorToken,
    body: { reminderLeads: ["2h", "1d"] },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.settings.reminderLeads, ["1d", "2h"]);

  const stored = await call("GET", "/v1/provider/reminder-settings", { token: doctorToken });
  assert.deepEqual(stored.json.settings.reminderLeads, ["1d", "2h"]);

  const invalid = await call("PUT", "/v1/provider/reminder-settings", {
    token: doctorToken,
    body: { reminderLeads: ["5m"] },
  });
  assert.equal(invalid.status, 400, JSON.stringify(invalid.json));

  const pharmacistToken = await login("deido", "123456");
  const forbidden = await call("GET", "/v1/provider/reminder-settings", {
    token: pharmacistToken,
  });
  assert.equal(forbidden.status, 403);

  const anonymous = await call("GET", "/v1/provider/reminder-settings");
  assert.equal(anonymous.status, 401);
});
