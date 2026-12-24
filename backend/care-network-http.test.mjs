// End-to-end checks for the care network: laboratories (patient search,
// booking, laboratory workspace, results), pharmacies near the patient,
// refills sent to a chosen pharmacy, personal reminders and the answer to an
// appointment reminder. Runs the real server against a throwaway JSON store.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const PEPPER = "care-network-test-pepper-at-least-32-chars";
const PORT = 9827;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-care-network-"));
const PHONE = "677000876";
const DOUALA = { lat: 4.0511, lng: 9.7043 };
let child = null;
let childLog = "";
const tokens = {};

function startServer() {
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(PORT),
      STORE_PATH: join(TMP, "store.json"),
      SAMBA_MEDIA_ROOT: join(TMP, "media"),
      SAMBA_WEB_ROOT: join(TMP, "no-web"),
      SAMBA_PROVIDER_WEB_ROOT: join(TMP, "no-provider"),
      SEED_DEMO: "false",
      DEMO_CLINICIANS: "true",
      PIN_PEPPER: PEPPER,
      AUTH_OTP_ECHO: "true",
      NOTIFY_MODE: "log",
      REMINDER_SWEEP_MINUTES: "0",
      OUTBOX_INTERVAL_MS: "0",
      RETENTION_SWEEP_MINUTES: "0",
      APPOINTMENT_REMINDER_MINUTES: "0",
      MEDIA_ERASURE_SWEEP_MINUTES: "0",
      MONGODB_URI: "",
      AI_API_KEY: "",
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
  const buffer = Buffer.from(await res.arrayBuffer());
  const text = buffer.toString("utf8");
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, json, text, buffer, headers: res.headers };
}

async function providerLogin(username) {
  const res = await call("POST", "/v1/auth/provider", { body: { username, pin: "123456" } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.token;
}

before(async () => {
  child = startServer();
  await waitForServer();
  const registered = await call("POST", "/v1/auth/register", {
    body: {
      fullName: "Care Network Patient",
      username: "carenetworktest",
      phone: PHONE,
      email: "carenetwork@example.com",
      pin: "246810",
      city: "Douala",
      birthDate: "1988-03-04",
      bloodType: "A+",
      sex: "male",
      emergencyContactName: "Test Contact",
      emergencyContactPhone: "677000112",
      language: "en",
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  tokens.patient = registered.json.token;
  tokens.admin = await providerLogin("admin");
  tokens.lab = await providerLogin("bonanjo");
  tokens.pharmacy = await providerLogin("deido");
  tokens.doctor = await providerLogin("nkomo");
});

after(() => {
  if (child && child.exitCode == null) child.kill();
});

// The first day in the coming week with open collection slots.
async function firstOpenSlot(labId) {
  for (let offset = 1; offset <= 8; offset += 1) {
    const day = new Date(Date.now() + offset * 86400000 + 3600000).toISOString().slice(0, 10);
    const res = await call("GET", `/v1/labs/directory/${labId}/slots?date=${day}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    if (res.json.slots.length) return res.json.slots[0];
  }
  throw new Error("no open slot in the next week");
}

test("the exam catalog answers in French and English", async () => {
  const res = await call("GET", "/v1/labs/exams?q=glyc");
  assert.equal(res.status, 200);
  assert.ok(res.json.exams.some((item) => item.code === "glycemie"));
});

let labOrderId = "";
let bookingId = "";
let reportId = "";

test("a doctor's order names catalog exams and labs that do them come nearest first", async () => {
  const order = await call("POST", "/v1/provider/lab-orders", {
    token: tokens.admin,
    body: { patientPhone: PHONE, test: "NFS + glycémie à jeun", reason: "Fatigue", priority: "routine" },
  });
  assert.equal(order.status, 201, JSON.stringify(order.json));
  assert.deepEqual(order.json.order.exams, ["nfs", "glycemie"]);
  labOrderId = order.json.order.id;

  const mine = await call("GET", "/v1/patient/lab-orders", { token: tokens.patient });
  assert.equal(mine.status, 200);
  const seen = mine.json.labOrders.find((item) => item.id === labOrderId);
  assert.ok(seen, "the order is visible to the patient");
  assert.deepEqual(seen.exams.map((item) => item.code), ["nfs", "glycemie"]);
  assert.equal(seen.booking, null);

  const search = await call(
    "GET",
    `/v1/labs/directory?exams=nfs,glycemie&lat=${DOUALA.lat}&lng=${DOUALA.lng}`,
    { token: tokens.patient },
  );
  assert.equal(search.status, 200, JSON.stringify(search.json));
  assert.equal(search.json.origin.source, "gps");
  const labs = search.json.labs;
  assert.ok(labs.length >= 2);
  const bonanjo = labs.find((item) => item.id === "clin-bonanjo");
  assert.ok(bonanjo, "the published lab account is listed");
  assert.equal(bonanjo.bookable, true);
  assert.equal(bonanjo.totalPrice, 7000);
  assert.deepEqual(bonanjo.missing, []);
  assert.equal(typeof bonanjo.distanceKm, "number");
  // Labs covering every exam come first, nearest first among them.
  const complete = labs.filter((item) => item.missing.length === 0);
  for (let i = 1; i < complete.length; i += 1) {
    if (complete[i].distanceKm == null) continue;
    assert.ok(complete[i - 1].distanceKm <= complete[i].distanceKm);
  }

  const detail = await call("GET", `/v1/labs/directory/clin-bonanjo?lat=${DOUALA.lat}&lng=${DOUALA.lng}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.json.lab.hoursLabel);
  assert.ok(detail.json.lab.exams.some((item) => item.code === "nfs" && item.price === 5000));
});

test("the patient books a collection slot for the order, once", async () => {
  const when = await firstOpenSlot("clin-bonanjo");
  const booked = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "clin-bonanjo", labOrderId, when },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.equal(booked.json.booking.status, "requested");
  assert.equal(booked.json.booking.totalPrice, 7000);
  bookingId = booked.json.booking.id;

  const again = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "clin-bonanjo", labOrderId, when },
  });
  assert.equal(again.status, 409);

  const reference = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "fac-akwa-lab", exams: ["nfs"], when },
  });
  assert.equal(reference.status, 409, "reference labs are walk-in only");

  const notOffered = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "clin-bonanjo", exams: ["ultrasound"], when },
  });
  assert.equal(notOffered.status, 409);
});

test("only laboratory accounts open the laboratory workspace", async () => {
  const asDoctor = await call("GET", "/v1/lab-workspace/bookings", { token: tokens.doctor });
  assert.equal(asDoctor.status, 403);
  const asPatient = await call("GET", "/v1/lab-workspace/bookings", { token: tokens.patient });
  assert.ok([401, 403].includes(asPatient.status));

  const profile = await call("GET", "/v1/lab-workspace/profile", { token: tokens.lab });
  assert.equal(profile.status, 200);
  assert.equal(profile.json.profile.published, true);
  assert.ok(profile.json.catalog.length > 10);

  const badPublish = await call("PUT", "/v1/lab-workspace/profile", {
    token: tokens.lab,
    body: { exams: [{ code: "not-a-test", price: 100 }] },
  });
  assert.equal(badPublish.status, 400);
});

test("the lab confirms, receives the sample and posts results to the wallet", async () => {
  const queue = await call("GET", "/v1/lab-workspace/bookings?status=active", { token: tokens.lab });
  assert.equal(queue.status, 200);
  const item = queue.json.bookings.find((entry) => entry.id === bookingId);
  assert.ok(item);
  assert.equal(item.patientName, "Care Network Patient");

  const early = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/result`, {
    token: tokens.lab,
    body: { summary: "too soon" },
  });
  assert.equal(early.status, 409, "results wait for confirmation or a sample");

  for (const [action, status] of [
    ["confirm", "confirmed"],
    ["sample", "sample_received"],
  ]) {
    const res = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/${action}`, {
      token: tokens.lab,
      body: {},
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(res.json.booking.status, status);
  }

  const pdf = Buffer.from("%PDF-1.4\n% test report\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
  const result = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/result`, {
    token: tokens.lab,
    body: {
      summary: "Mild anaemia, fasting glucose normal.",
      values: [
        { name: "Haemoglobin", value: "10.9", unit: "g/dL", range: "13–17", flag: "low" },
        { name: "Fasting glucose", value: "0.92", unit: "g/L", range: "0.70–1.10", flag: "normal" },
      ],
      attachment: {
        name: "result.pdf",
        dataUrl: `data:application/pdf;base64,${pdf.toString("base64")}`,
      },
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.booking.status, "completed");
  assert.ok(result.json.booking.resultRecordId);
  reportId = result.json.booking.reportId;
  assert.ok(reportId, "the PDF is stored");

  const orders = await call("GET", "/v1/patient/lab-orders", { token: tokens.patient });
  const order = orders.json.labOrders.find((entry) => entry.id === labOrderId);
  assert.equal(order.status, "completed", "the doctor's order closes with the result");
  assert.equal(order.resultRecordId, result.json.booking.resultRecordId);

  // The prescriber follows the order: where it was booked and how far it got.
  const prescriber = await call("GET", "/v1/provider/lab-orders", { token: tokens.admin });
  const followed = prescriber.json.orders.find((entry) => entry.id === labOrderId);
  assert.equal(followed.labBooking.status, "completed");
  assert.equal(followed.labBooking.reportId, reportId);

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  const records = wallet.json.records || wallet.json.wallet?.records || [];
  const record = records.find((entry) => entry.id === order.resultRecordId);
  assert.ok(record, "the result is a wallet record");
  assert.equal(record.kind, "lab");
  assert.match(record.details.Haemoglobin, /10\.9 g\/dL/);
});

test("the PDF report is private to the patient, the lab and treating doctors", async () => {
  const mine = await call("GET", `/v1/lab-reports/${reportId}`, { token: tokens.patient });
  assert.equal(mine.status, 200);
  assert.match(mine.headers.get("content-type") || "", /application\/pdf/);
  assert.equal(mine.buffer.subarray(0, 5).toString(), "%PDF-");

  const lab = await call("GET", `/v1/lab-reports/${reportId}`, { token: tokens.lab });
  assert.equal(lab.status, 200);

  const stranger = await call("GET", `/v1/lab-reports/${reportId}`, { token: tokens.doctor });
  assert.equal(stranger.status, 404, "a doctor without a care link cannot read it");

  const anonymous = await call("GET", `/v1/lab-reports/${reportId}`);
  assert.equal(anonymous.status, 401);
});

test("pharmacies near the patient show stock, and out of stock goes last", async () => {
  const amlodipine = await call(
    "GET",
    `/v1/pharmacies?medication=Amlor&lat=${DOUALA.lat}&lng=${DOUALA.lng}`,
  );
  assert.equal(amlodipine.status, 200);
  const deido = amlodipine.json.pharmacies.find((item) => item.id === "clin-deido");
  assert.ok(deido);
  assert.equal(deido.availability, "in_stock", "a brand name finds the generic in stock");
  assert.equal(deido.price, 1500);
  assert.equal(amlodipine.json.medication.inCatalog, true);

  const augmentin = await call(
    "GET",
    `/v1/pharmacies?medication=Augmentin&lat=${DOUALA.lat}&lng=${DOUALA.lng}`,
  );
  const list = augmentin.json.pharmacies;
  assert.equal(list.at(-1).id, "clin-deido");
  assert.equal(list.at(-1).availability, "out");
});

test("a refill carries the pharmacy the patient chose, and that pharmacy sees it", async () => {
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: { phone: PHONE, medication: "Amlodipine 5 mg", dose: "1 tablet daily", duration: "3 months" },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const recordId = prescribed.json.prescription.id;

  const missing = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId, pharmacyId: "no-such-pharmacy" },
  });
  assert.equal(missing.status, 404);

  const refill = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId, pharmacyId: "clin-deido", delivery: true },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  assert.equal(refill.json.refillRequest.pharmacyId, "clin-deido");
  assert.ok(refill.json.refillRequest.pharmacyName);
  assert.equal(refill.json.refillRequest.delivery, true);

  const queue = await call("GET", "/v1/provider/refills", { token: tokens.pharmacy });
  assert.equal(queue.status, 200);
  assert.ok(queue.json.refillRequests.some((item) => item.id === refill.json.refillRequest.id));
});

test("an out-of-catalog medicine still gets guidance and the closest matches", async () => {
  const res = await call("GET", "/v1/medications/lookup?q=Zestoretic");
  assert.equal(res.status, 200);
  assert.equal(res.json.inCatalog, false);
  assert.ok(res.json.guidance);
  assert.ok(Array.isArray(res.json.closestCatalogMatches));

  const known = await call("GET", "/v1/medications/lookup?q=Coartem");
  assert.equal(known.json.inCatalog, true);
  assert.equal(known.json.medication.id, "artemether_lumefantrine");
});

test("personal reminders are created once, listed and deleted", async () => {
  const body = { text: "Take Amlodipine", time: "08:00", repeat: "daily" };
  const created = await call("POST", "/v1/reminders", { token: tokens.patient, body });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const again = await call("POST", "/v1/reminders", { token: tokens.patient, body });
  assert.equal(again.status, 200);
  assert.equal(again.json.reminder.id, created.json.reminder.id);

  const bad = await call("POST", "/v1/reminders", {
    token: tokens.patient,
    body: { text: "x", time: "25:99" },
  });
  assert.equal(bad.status, 400);

  const list = await call("GET", "/v1/reminders", { token: tokens.patient });
  assert.equal(list.json.reminders.length, 1);

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  assert.equal(wallet.status, 200);
  const homeItem = (wallet.json.reminders || []).find(
    (item) => item.route === "/reminders" && item.body === "Take Amlodipine",
  );
  assert.ok(homeItem, "personal reminders appear in the Home reminders list");
  assert.equal(homeItem.kind, "custom");
  const removed = await call("DELETE", `/v1/reminders/${created.json.reminder.id}`, {
    token: tokens.patient,
  });
  assert.equal(removed.status, 200);
  const empty = await call("GET", "/v1/reminders", { token: tokens.patient });
  assert.equal(empty.json.reminders.length, 0);
});

// A Douala wall-clock value without an offset, on a day a few days ahead.
function doualaNaive(daysAhead, hour, minute) {
  const day = new Date(Date.now() + daysAhead * 86400000 + 3600000)
    .toISOString()
    .slice(0, 10);
  return `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

test("appointment times without an offset are Douala wall-clock on both sides", async () => {
  const naive = doualaNaive(2, 10, 30);
  const expected = new Date(`${naive}+01:00`).toISOString();
  const booked = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when: naive, reason: "Timezone check" },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.equal(booked.json.request.when, expected, "naive booking time is Douala (UTC+1)");
  assert.equal(booked.json.appointment.when, expected);
  assert.match(booked.json.message.body, /10:30/, "the chat message shows the Douala hour");

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  assert.equal(wallet.status, 200);
  assert.equal(wallet.json.appointment.id, booked.json.request.id);
  assert.equal(wallet.json.appointment.when, expected);

  const cancelled = await call(
    "POST",
    `/v1/appointments/${booked.json.request.id}/cancel`,
    { token: tokens.patient },
  );
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.appointment.status, "cancelled");
});

test("the patient accepts a doctor-proposed time and can cancel the visit", async () => {
  const initial = doualaNaive(3, 9, 0);
  const proposed = doualaNaive(4, 15, 0);
  const proposedInstant = new Date(`${proposed}+01:00`).toISOString();
  const booked = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when: initial, reason: "Accept proposed time" },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const appointmentId = booked.json.request.id;

  const offer = await call("POST", `/v1/appointments/${appointmentId}/negotiate`, {
    token: tokens.doctor,
    body: { action: "propose", when: proposed },
  });
  assert.equal(offer.status, 200, JSON.stringify(offer.json));
  assert.equal(offer.json.appointment.when, proposedInstant);
  assert.match(offer.json.message.body, /15:00/);

  const accepted = await call("POST", `/v1/appointments/${appointmentId}/negotiate`, {
    token: tokens.patient,
    body: { action: "confirm" },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal(accepted.json.appointment.status, "approved");
  assert.equal(accepted.json.appointment.when, proposedInstant);
  assert.equal(accepted.json.appointment.decidedBy, PHONE);
  assert.equal(accepted.json.message.sender, "patient");

  const cancelled = await call("POST", `/v1/appointments/${appointmentId}/cancel`, {
    token: tokens.patient,
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.appointment.status, "cancelled");

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  assert.equal(wallet.json.appointment.id, "none", "a cancelled visit leaves the wallet");
});

test("the care team includes a doctor the patient only talks to in the Inbox", async () => {
  const inboxDoctor = await call("POST", "/v1/auth/provider/register", {
    body: {
      username: "dr.inbox",
      pin: "123456",
      fullName: "Dr. Inbox Test",
      title: "Dr.",
      specialty: "General medicine",
      licenseNumber: "CM-MED-INBOX-1",
      facility: "Inbox Clinic",
      city: "Douala",
      phone: "677000190",
      email: "inbox.doctor@example.com",
    },
  });
  assert.equal(inboxDoctor.status, 201, JSON.stringify(inboxDoctor.json));
  const clinicianId = inboxDoctor.json.profile.id;

  const sent = await call("POST", "/v1/messages", {
    token: tokens.patient,
    body: { clinicianId, body: "Hello doctor, I have a question." },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));

  const team = await call("GET", "/v1/wallet/care-team", { token: tokens.patient });
  assert.equal(team.status, 200, JSON.stringify(team.json));
  const listed = team.json.careTeam.find((item) => item.id === clinicianId);
  assert.ok(listed, "a doctor in the Inbox belongs on the care team");
  assert.equal(listed.source, "messages");
});

test("an appointment reminder lands in Messages and the patient can confirm or move the visit", async () => {
  const when = new Date(Date.now() + 20 * 3600000).toISOString();
  const booked = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when, reason: "Blood pressure review" },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const appointmentId = booked.json.request.id;
  const threadId = booked.json.threadId;

  const tooEarly = await call("POST", `/v1/appointments/${appointmentId}/respond`, {
    token: tokens.patient,
    body: { action: "confirm" },
  });
  assert.equal(tooEarly.status, 409, "only an approved visit can be answered");

  const approved = await call("POST", `/v1/appointments/${appointmentId}/negotiate`, {
    token: tokens.doctor,
    body: { action: "confirm" },
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));

  const sweep = await call("POST", "/v1/admin/appointment-reminders/sweep", { token: tokens.admin });
  assert.equal(sweep.status, 200, JSON.stringify(sweep.json));
  const second = await call("POST", "/v1/admin/appointment-reminders/sweep", { token: tokens.admin });
  assert.equal(second.status, 200);

  const thread = await call("GET", `/v1/messages/threads/${encodeURIComponent(threadId)}`, {
    token: tokens.patient,
  });
  assert.equal(thread.status, 200, JSON.stringify(thread.json));
  const reminders = thread.json.messages.filter((item) => item.kind === "reminder");
  assert.equal(reminders.length, 1, "the day-before stage is sent once");
  assert.equal(reminders[0].meta.stage, "1d");
  assert.deepEqual(reminders[0].meta.actions, ["confirm", "reschedule"]);

  const confirmed = await call("POST", `/v1/appointments/${appointmentId}/respond`, {
    token: tokens.patient,
    body: { action: "confirm" },
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  assert.ok(confirmed.json.appointment.patientConfirmedAt);

  const stranger = await call("POST", `/v1/appointments/${appointmentId}/respond`, {
    token: tokens.doctor,
    body: { action: "confirm" },
  });
  assert.equal(stranger.status, 401);

  const newWhen = new Date(Date.now() + 3 * 86400000).toISOString();
  const moved = await call("POST", `/v1/appointments/${appointmentId}/respond`, {
    token: tokens.patient,
    body: { action: "reschedule", when: newWhen },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(moved.json.appointment.status, "negotiating");
});

test("the companion offers proactive nudges", async () => {
  const res = await call("GET", "/v1/companion/nudges", { token: tokens.patient });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.json.nudges));
  assert.ok(res.json.nudges.length <= 4);
  for (const nudge of res.json.nudges) {
    assert.ok(nudge.text || nudge.title);
  }
});

test("a lab that signs up stays hidden until an admin approves it", async () => {
  const signup = await call("POST", "/v1/auth/provider/register", {
    body: {
      username: "newlab",
      pin: "135790",
      fullName: "New Lab Manager",
      licenseNumber: "LAB-NEW-0001",
      facility: "Akwa New Laboratory",
      city: "Douala",
      phone: "677000901",
      role: "lab",
    },
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  assert.equal(signup.json.profile.title, "", "a lab is not called Dr.");
  assert.equal(signup.json.profile.approval.status, "pending");
  const token = signup.json.token;
  const profile = {
    lat: 4.05, lng: 9.70, published: true,
    hours: { open: "07:00", close: "18:00", days: [0, 1, 2, 3, 4, 5, 6] },
    exams: [{ code: "malaria", price: 2500 }],
  };
  const early = await call("PUT", "/v1/lab-workspace/profile", { token, body: profile });
  assert.equal(early.status, 403);
  assert.equal(early.json.code, "APPROVAL_PENDING");
  const draft = await call("PUT", "/v1/lab-workspace/profile", { token, body: { ...profile, published: false } });
  assert.equal(draft.status, 200, "a pending lab can still prepare its profile");

  const queue = await call("GET", "/v1/admin/clinicians?status=pending", { token: tokens.admin });
  assert.ok(queue.json.clinicians.some((item) => item.id === "clin-newlab"));
  const approved = await call("POST", "/v1/admin/clinicians/clin-newlab/approve", { token: tokens.admin, body: {} });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const asDoctor = await call("POST", "/v1/admin/clinicians/clin-newlab/approve", { token: tokens.doctor, body: {} });
  assert.equal(asDoctor.status, 403);

  const published = await call("PUT", "/v1/lab-workspace/profile", { token, body: profile });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  const search = await call("GET", "/v1/labs/directory?exams=malaria&city=Douala");
  const listed = search.json.labs.find((item) => item.id === "clin-newlab");
  assert.ok(listed, "the approved lab is listed");
  assert.equal(listed.hoursLabel, "Daily 07:00–18:00", "a lab open every day says so");

  const rejected = await call("POST", "/v1/admin/clinicians/clin-newlab/reject", { token: tokens.admin, body: {} });
  assert.equal(rejected.status, 200);
  const after = await call("GET", "/v1/labs/directory?exams=malaria&city=Douala");
  assert.ok(!after.json.labs.some((item) => item.id === "clin-newlab"), "a rejected lab leaves the search");
});

test("lab prices must be whole numbers above zero", async () => {
  for (const price of [-100, 0, "abc", "", null, 12.5]) {
    const res = await call("PUT", "/v1/lab-workspace/profile", {
      token: tokens.lab,
      body: { exams: [{ code: "nfs", price }] },
    });
    assert.equal(res.status, 400, `price ${JSON.stringify(price)} was accepted`);
  }
});

test("lab updates and refills appear in the patient's Messages", async () => {
  const threads = await call("GET", "/v1/messages/threads", { token: tokens.patient });
  const labThread = threads.json.threads.find((item) => item.clinicianId === "clin-bonanjo");
  assert.ok(labThread, "a conversation with the lab exists");
  const thread = await call("GET", `/v1/messages/threads/${encodeURIComponent(labThread.id)}`, { token: tokens.patient });
  const statuses = thread.json.messages.filter((item) => item.kind === "update").map((item) => item.meta.status);
  for (const status of ["confirmed", "sample_received", "completed"]) {
    assert.ok(statuses.includes(status), `missing ${status} update`);
  }
  const pharmacyThread = threads.json.threads.find((item) => item.clinicianId === "clin-deido");
  assert.ok(pharmacyThread, "the chosen pharmacy confirms the refill in Messages");
});

test("a patient can withdraw a pending refill, once", async () => {
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: { phone: PHONE, medication: "Metformin 500 mg", dose: "1 tablet twice daily", duration: "3 months" },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const refill = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId: prescribed.json.prescription.id, pharmacyId: "clin-deido" },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  const id = refill.json.refillRequest.id;
  const cancelled = await call("POST", `/v1/refills/${id}/cancel`, { token: tokens.patient, body: {} });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.refillRequest.status, "cancelled");
  const again = await call("POST", `/v1/refills/${id}/cancel`, { token: tokens.patient, body: {} });
  assert.equal(again.status, 409);
  const queue = await call("GET", "/v1/provider/refills", { token: tokens.pharmacy });
  assert.ok(!queue.json.refillRequests.some((item) => item.id === id), "a withdrawn refill leaves the pharmacy queue");
});

test("a reminder for a visit that moved no longer offers Confirm", async () => {
  const threads = await call("GET", "/v1/messages/threads", { token: tokens.patient });
  const doctorThread = threads.json.threads.find((item) => item.clinicianId === "clin-nkomo");
  const thread = await call("GET", `/v1/messages/threads/${encodeURIComponent(doctorThread.id)}`, { token: tokens.patient });
  const reminder = thread.json.messages.find((item) => item.kind === "reminder");
  assert.ok(reminder);
  assert.equal(reminder.meta.state, "moved", "the patient proposed another time, so the old reminder is history");
});

test("a closed doctor account leaves the directory, takes no bookings and cannot sign in", async () => {
  const signup = await call("POST", "/v1/auth/provider/register", {
    body: {
      username: "dr.closing",
      pin: "246813",
      fullName: "Closing Test Doctor",
      licenseNumber: "CM-MED-CLOSE-1",
      facility: "Closing Clinic",
      city: "Douala",
      phone: "677000955",
      specialty: "General medicine",
    },
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  const id = signup.json.profile.id;
  const token = signup.json.token;
  const listed = await call("GET", "/v1/clinicians?q=Closing");
  assert.ok(listed.json.clinicians.some((item) => item.id === id));

  const wrongPin = await call("POST", "/v1/provider/account/close", { token, body: { confirm: "CLOSE", pin: "000000" } });
  assert.equal(wrongPin.status, 401);
  const unconfirmed = await call("POST", "/v1/provider/account/close", { token, body: { pin: "246813" } });
  assert.equal(unconfirmed.status, 400);
  const closed = await call("POST", "/v1/provider/account/close", { token, body: { confirm: "CLOSE", pin: "246813" } });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));

  assert.equal((await call("GET", "/v1/provider/me", { token })).status, 401, "the session ends");
  const relog = await call("POST", "/v1/auth/provider", { body: { username: "dr.closing", pin: "246813" } });
  assert.equal(relog.status, 403);
  assert.equal(relog.json.code, "ACCOUNT_CLOSED");
  const after = await call("GET", "/v1/clinicians?q=Closing");
  assert.ok(!after.json.clinicians.some((item) => item.id === id), "gone from the directory");
  assert.equal((await call("GET", `/v1/clinicians/${id}`)).status, 404);

  const list = await call("GET", "/v1/admin/clinicians?status=closed&q=closing", { token: tokens.admin });
  assert.equal(list.status, 200);
  assert.ok(list.json.clinicians.some((item) => item.id === id && item.closedAt));
});

test("an admin closes a clinician account by search", async () => {
  const signup = await call("POST", "/v1/auth/provider/register", {
    body: {
      username: "qa.doctor.x",
      pin: "246813",
      fullName: "QA Doctor X",
      licenseNumber: "CM-MED-QA-1",
      facility: "QA Clinic",
      city: "Douala",
      phone: "677000956",
      specialty: "General medicine",
    },
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  const found = await call("GET", "/v1/admin/clinicians?status=approved&q=qa.doctor", { token: tokens.admin });
  const target = found.json.clinicians.find((item) => item.username === "qa.doctor.x");
  assert.ok(target, "found by username");
  const notAdmin = await call("POST", `/v1/admin/clinicians/${target.id}/close`, { token: signup.json.token, body: {} });
  assert.equal(notAdmin.status, 403);
  const closed = await call("POST", `/v1/admin/clinicians/${target.id}/close`, { token: tokens.admin, body: { reason: "QA test account" } });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  const again = await call("POST", `/v1/admin/clinicians/${target.id}/close`, { token: tokens.admin, body: {} });
  assert.equal(again.status, 409);
  const listed = await call("GET", "/v1/clinicians?q=QA%20Doctor%20X");
  assert.equal(listed.json.clinicians.length, 0);
});
