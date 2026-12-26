// End-to-end checks for the care network: laboratories (patient search,
// booking, laboratory workspace, results), pharmacies near the patient,
// refills sent to a chosen pharmacy, personal reminders and the answer to an
// appointment reminder. Runs the real server against a throwaway JSON store.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
      TRUST_PROXY: "true",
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

async function call(method, path, { token, body, ip } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(ip ? { "X-Forwarded-For": ip } : {}),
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
  await waitForServer();
}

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
  const directory = await call(
    "GET",
    `/v1/labs/directory?exams=nfs,glycemie&lat=${DOUALA.lat}&lng=${DOUALA.lng}`,
    { token: tokens.patient },
  );
  const labs = directory.json.labs;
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

  const referenceLab = labs.find((item) => item.id === "fac-akwa-lab");
  assert.ok(referenceLab, "a listed reference lab is in the directory");
  assert.equal(referenceLab.bookable, true, "reference labs can be booked");
  assert.equal(referenceLab.totalPrice, 7500, "reference labs show their prices");
  assert.ok(referenceLab.hoursLabel, "reference labs show their opening hours");

  // Akwa Lab is closed on Sunday while Bonanjo is open; pick its own slot so
  // the test does not break when the next day is a Sunday.
  const referenceWhen = await firstOpenSlot("fac-akwa-lab");
  const reference = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "fac-akwa-lab", exams: ["nfs"], when: referenceWhen },
  });
  assert.equal(reference.status, 201, JSON.stringify(reference.json));
  assert.equal(reference.json.booking.status, "confirmed", "a reference booking is confirmed at once");
  assert.equal(reference.json.booking.totalPrice, 5000);
  const twice = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "fac-akwa-lab", exams: ["nfs"], when: referenceWhen },
  });
  assert.equal(twice.status, 409, "the same reference slot cannot be booked twice");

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

  const confirmed = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/confirm`, {
    token: tokens.lab,
    body: {},
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  assert.equal(confirmed.json.booking.status, "confirmed");

  for (const action of ["sample", "result"]) {
    const earlyStep = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/${action}`, {
      token: tokens.lab,
      body: action === "result" ? { summary: "too soon" } : {},
    });
    assert.equal(earlyStep.status, 409, `${action} must wait for the booked visit time`);
    assert.match(earlyStep.json.error, /booked for/i);
  }

  await moveVisitIntoPast(bookingId);
  const sampled = await call("POST", `/v1/lab-workspace/bookings/${bookingId}/sample`, {
    token: tokens.lab,
    body: {},
  });
  assert.equal(sampled.status, 200, JSON.stringify(sampled.json));
  assert.equal(sampled.json.booking.status, "sample_received");
  assert.ok(sampled.json.booking.sampleAt, "sample time is saved");
  const labNotes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(labNotes.status, 200);
  const bookingNotes = labNotes.json.notifications.filter((item) => item.labBookingId === bookingId);
  assert.equal(bookingNotes.length, 1, "only the latest status is kept for the lab booking");
  assert.match(bookingNotes[0].title, /Sample received/);
  assert.equal(bookingNotes[0].status, "sample_received");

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
  assert.match(record.details.Haemoglobin, /\[Low\]/, "the abnormal flag is visible");
  assert.match(record.summary, /Haemoglobin 10\.9/, "the list subtitle shows the result value");
  assert.match(record.summary, /Mild anaemia/, "the written note is kept after the value");
  assert.match(record.details["Fasting glucose"], /\[Normal\]/, "the normal flag is visible");
  assert.equal(record.values.length, 2, "structured values are kept");
  assert.ok(record.sampleAt, "the result carries its sample date");
  assert.equal(record.date, record.sampleAt, "the record date is the sample date, not posting time");
  assert.ok(record.postedAt, "the posting time is kept separately");
  const resultNotes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const finalNotes = resultNotes.json.notifications.filter((item) => item.labBookingId === bookingId);
  assert.equal(finalNotes.length, 1, "the result replaces the old sample notice");
  assert.match(finalNotes[0].title, /Results ready/);
  assert.equal(finalNotes[0].status, "completed");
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

  const french = await call(
    "GET",
    `/v1/pharmacies?medication=Amlor&lat=${DOUALA.lat}&lng=${DOUALA.lng}&lang=fr`,
  );
  assert.equal(french.status, 200);
  const deidoFr = french.json.pharmacies.find((item) => item.id === "clin-deido");
  assert.match(deidoFr.hoursLabel, /^(Tous les jours|Lun|Dim)/, "hours are shown in French");
  assert.doesNotMatch(deidoFr.hoursLabel, /Daily|Mon-Sat/, "no English hours remain in French");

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

test("a stale negotiation from a past date no longer blocks a new booking", async () => {
  const oldWhen = doualaNaive(2, 10, 30);
  const oldBooked = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when: oldWhen, reason: "Stale negotiation check" },
  });
  assert.equal(oldBooked.status, 201, JSON.stringify(oldBooked.json));
  const oldId = oldBooked.json.request.id;

  if (child && child.exitCode == null) {
    const previous = child;
    await new Promise((resolve) => {
      previous.once("exit", resolve);
      previous.kill();
    });
  }
  const file = join(TMP, "store.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  const stale = (data.appointments || []).find((item) => item.id === oldId);
  assert.ok(stale);
  stale.when = new Date(Date.now() - 2 * 86400000).toISOString();
  writeFileSync(file, JSON.stringify(data));
  child = startServer();
  await waitForServer();

  const freshWhen = doualaNaive(4, 10, 30);
  const fresh = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when: freshWhen, reason: "After stale negotiation" },
  });
  assert.equal(fresh.status, 201, JSON.stringify(fresh.json));
  assert.notEqual(fresh.json.request.id, oldId);
  const cancelled = await call("POST", `/v1/appointments/${fresh.json.request.id}/cancel`, {
    token: tokens.patient,
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
});

test("a declined future request stays visible in the wallet and is not an upcoming reminder", async () => {
  const when = doualaNaive(2, 10, 30);
  const booked = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when, reason: "Declined visibility check" },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const appointmentId = booked.json.request.id;
  const beforeDecline = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const requestNote = beforeDecline.json.notifications.find((item) => item.appointmentId === appointmentId);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const declined = await call("POST", `/v1/appointments/${appointmentId}/negotiate`, {
    token: tokens.doctor,
    body: { action: "decline", note: "Doctor is away" },
  });
  assert.equal(declined.status, 200, JSON.stringify(declined.json));
  assert.equal(declined.json.appointment.status, "declined");

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  assert.equal(wallet.status, 200);
  assert.equal(wallet.json.appointment.id, appointmentId);
  assert.equal(wallet.json.appointment.status, "declined");
  assert.equal(wallet.json.appointment.declineReason, "Doctor is away");
  assert.ok(
    (wallet.json.appointments || []).some((item) => item.id === appointmentId),
    "the declined request is included in the wallet appointments list",
  );
  assert.equal(
    (wallet.json.reminders || []).some((item) => item.id === `rem-appt-${appointmentId}`),
    false,
    "a declined request is not shown as an upcoming visit reminder",
  );

  const summary = await call("GET", "/v1/wallet/summary", { token: tokens.patient });
  assert.equal(summary.status, 200);
  assert.equal(summary.json.appointment.id, appointmentId);
  assert.equal(summary.json.appointment.status, "declined");
  assert.equal(summary.json.appointment.declineReason, "Doctor is away");

  const notes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const declineNote = notes.json.notifications.find((item) => item.appointmentId === appointmentId);
  assert.ok(declineNote, "a decline creates an appointment notification");
  assert.match(declineNote.title, /declined/i);
  assert.match(declineNote.body, /Doctor is away/);
  assert.ok(requestNote, "the request created a notification first");
  assert.ok(
    Date.parse(declineNote.createdAt) > Date.parse(requestNote.createdAt),
    "the updated notification carries the time of the decline, not the request",
  );

  const newerWhen = doualaNaive(5, 10, 30);
  const bookedNewer = await call("POST", "/v1/appointments", {
    token: tokens.patient,
    body: { clinicianId: "clin-nkomo", when: newerWhen, reason: "Declined newer request" },
  });
  assert.equal(bookedNewer.status, 201, JSON.stringify(bookedNewer.json));
  const newerId = bookedNewer.json.request.id;
  const declinedNewer = await call("POST", `/v1/appointments/${newerId}/negotiate`, {
    token: tokens.doctor,
    body: { action: "decline", note: "Second decline" },
  });
  assert.equal(declinedNewer.status, 200, JSON.stringify(declinedNewer.json));
  const newerWallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  assert.equal(newerWallet.json.appointment.id, newerId, "the newest declined request is shown");
  assert.equal(newerWallet.json.appointment.declineReason, "Second decline");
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

test("two confirmed visits at the same date and time each get their own reminder", async () => {
  const doctor = await call("POST", "/v1/auth/provider/register", {
    ip: "10.0.0.101",
    body: {
      username: "dr.sameday",
      pin: "123456",
      fullName: "Dr. Same Day",
      title: "Dr.",
      specialty: "General practice",
      licenseNumber: "CM-MED-SAMEDAY-1",
      facility: "Same Day Clinic",
      city: "Douala",
      phone: "677000191",
      email: "sameday@example.com",
    },
  });
  assert.equal(doctor.status, 201, JSON.stringify(doctor.json));
  const doctorToken = doctor.json.token;
  const clinicianId = doctor.json.profile.id;
  const when = new Date(Date.now() + 20 * 3600000).toISOString();
  const appointmentIds = [];
  let threadId = "";
  for (const reason of ["Morning visit", "Second visit at the same time"]) {
    const booked = await call("POST", "/v1/appointments", {
      token: tokens.patient,
      body: { clinicianId, when, reason },
    });
    assert.equal(booked.status, 201, JSON.stringify(booked.json));
    appointmentIds.push(booked.json.request.id);
    threadId = booked.json.threadId;
    const approved = await call("POST", `/v1/appointments/${booked.json.request.id}/negotiate`, {
      token: doctorToken,
      body: { action: "confirm" },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.json));
    assert.equal(approved.json.appointment.status, "approved");
    assert.equal(approved.json.appointment.when, when);
  }
  const sweep = await call("POST", "/v1/admin/appointment-reminders/sweep", { token: tokens.admin });
  assert.equal(sweep.status, 200, JSON.stringify(sweep.json));
  const thread = await call("GET", `/v1/messages/threads/${encodeURIComponent(threadId)}`, {
    token: tokens.patient,
  });
  assert.equal(thread.status, 200, JSON.stringify(thread.json));
  const reminders = thread.json.messages.filter((item) => item.kind === "reminder");
  assert.equal(reminders.length, 2, "each visit at the same time gets its own reminder");
  assert.deepEqual(
    [...new Set(reminders.map((item) => item.meta.appointmentId))].sort(),
    [...appointmentIds].sort(),
  );
  const feed = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const appointmentNotes = feed.json.notifications.filter((item) => item.kind === "appointment");
  assert.ok(appointmentNotes.length >= 2, "both reminders reach the notification feed");
  const remindersPage = await call("GET", "/v1/wallet", { token: tokens.patient });
  const upcoming = (remindersPage.json.reminders || []).filter((item) => item.kind === "appointment");
  assert.ok(upcoming.length >= 2, "the Reminders list shows both confirmed visits");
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

  const afterMove = await call("GET", `/v1/messages/threads/${encodeURIComponent(threadId)}`, {
    token: tokens.patient,
  });
  const stale = afterMove.json.messages.filter((item) => item.kind === "reminder");
  for (const reminder of stale) assert.deepEqual(reminder.meta.actions, [], "stale reminder buttons are removed");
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

test("a refill request goes to the doctor whose name is on the prescription", async () => {
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: {
      phone: PHONE,
      medication: "QA Prescriber Match",
      dose: "1 tablet daily",
      duration: "1 month",
      actor: "Dr. Samuel Nkomo",
    },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const refill = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId: prescribed.json.prescription.id, pharmacyId: "clin-deido" },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  assert.equal(
    refill.json.refillRequest.prescribedBy,
    "Dr. Samuel Nkomo",
    "the request keeps the name shown on the prescription",
  );
  assert.equal(
    refill.json.refillRequest.prescriberId,
    "clin-nkomo",
    "the prescriber is the doctor named on the prescription, not the admin who entered it",
  );
  const threads = await call("GET", "/v1/messages/threads", { token: tokens.patient });
  const doctorThread = threads.json.threads.find((item) => item.clinicianId === "clin-nkomo");
  assert.ok(doctorThread, "the refill opens a conversation with that doctor");
  const thread = await call("GET", `/v1/messages/threads/${encodeURIComponent(doctorThread.id)}`, {
    token: tokens.patient,
  });
  assert.ok(
    thread.json.messages.some((item) => item.meta?.refillId === refill.json.refillRequest.id),
    "the refill message lands in the prescriber's chat",
  );
});

test("declining a refill replaces the old \"request sent\" notification", async () => {
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: {
      phone: PHONE,
      medication: "QA Refill Decline Notice",
      dose: "1 tablet daily",
      duration: "1 month",
    },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const refill = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId: prescribed.json.prescription.id, pharmacyId: "clin-deido" },
  });
  assert.equal(refill.status, 201, JSON.stringify(refill.json));
  const refillId = refill.json.refillRequest.id;
  const before = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const pendingNotice = before.json.notifications.find(
    (item) => item.refillId === refillId && /Refill request sent/i.test(item.title),
  );
  assert.ok(pendingNotice, "the pending notice exists before the decision");
  await new Promise((resolve) => setTimeout(resolve, 5));
  const declined = await call("POST", `/v1/provider/refills/${refillId}/decline`, {
    token: tokens.pharmacy,
    body: { reason: "Out of stock" },
  });
  assert.equal(declined.status, 200, JSON.stringify(declined.json));
  const after = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const notices = after.json.notifications.filter((item) => item.refillId === refillId);
  assert.equal(notices.length, 1, "the old request notice is replaced, not stacked");
  assert.match(notices[0].title, /refill request declined/i);
  assert.match(notices[0].body, /Out of stock/);
  assert.equal(notices[0].status, "declined");
  assert.ok(
    Date.parse(notices[0].createdAt) > Date.parse(pendingNotice.createdAt),
    "the declined notice carries the time of the decision, not the request",
  );
  assert.equal(/You can withdraw it/i.test(notices[0].body || ""), false);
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
      fullName: "Closing Doctor",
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
test("a patient can withdraw a pending refill and gets an in-app notice", async () => {
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: { phone: PHONE, medication: "Metformin 500 mg", dose: "1 tablet twice daily", duration: "2 months" },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const recordId = prescribed.json.prescription.id;
  const created = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId, pharmacyId: "clin-deido", delivery: false },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const refillId = created.json.refillRequest.id;

  const notes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(notes.status, 200);
  assert.ok(notes.json.notifications.some((item) => item.kind === "refill" && /Refill request sent/i.test(item.title)));
  const refillThreads = await call("GET", "/v1/messages/threads", { token: tokens.patient });
  const refillThread = refillThreads.json.threads.find((item) => item.clinicianId === "clin-admin");
  assert.ok(refillThread, "a refill request opens a message to the prescriber");
  const refillMessages = await call("GET", `/v1/messages/threads/${encodeURIComponent(refillThread.id)}`, { token: tokens.patient });
  assert.ok(refillMessages.json.messages.some((item) => item.meta?.refillId === refillId));

  const queueBefore = await call("GET", "/v1/provider/refills", { token: tokens.pharmacy });
  assert.ok(queueBefore.json.refillRequests.some((item) => item.id === refillId));

  const withdrawn = await call("POST", `/v1/refills/${refillId}/cancel`, { token: tokens.patient });
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.json));
  assert.equal(withdrawn.json.refillRequest.status, "cancelled");

  const queueAfter = await call("GET", "/v1/provider/refills", { token: tokens.pharmacy });
  assert.equal(queueAfter.json.refillRequests.some((item) => item.id === refillId), false);
  const afterNotes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const staleNotice = afterNotes.json.notifications.find(
    (item) => item.refillId === refillId && /You can withdraw it/i.test(item.body || ""),
  );
  assert.equal(staleNotice, undefined, "the old request notice is replaced after withdrawal");
  const withdrawnNotice = afterNotes.json.notifications.find((item) => item.refillId === refillId);
  assert.ok(withdrawnNotice);
  assert.match(withdrawnNotice.title, /Refill request withdrawn/i);
  assert.ok(withdrawnNotice.readAt, "the withdrawn notice is no longer unread");

  const again = await call("POST", `/v1/refills/${refillId}/cancel`, { token: tokens.patient });
  assert.equal(again.status, 409);

  const unread = await call("POST", "/v1/patient/notifications/read", {
    token: tokens.patient,
    body: {},
  });
  assert.equal(unread.status, 200);
});

test("a new laboratory registers, waits for approval, publishes and completes a booking end to end", async () => {
  const registered = await call("POST", "/v1/auth/provider/register", {
    ip: "10.0.0.102",
    body: {
      username: "newlab2",
      pin: "123456",
      fullName: "New Life Laboratory",
      title: "Dr.",
      specialty: "",
      licenseNumber: "CM-LAB-NEW-2",
      facility: "New Life Laboratory",
      city: "Douala",
      phone: "677000193",
      email: "newlife2@example.com",
      role: "lab",
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  assert.equal(registered.json.profile.title, "", "a laboratory never gets the Dr. title");
  assert.equal(registered.json.profile.specialty, "Medical laboratory");
  assert.equal(registered.json.profile.approval.status, "pending");
  const labToken = registered.json.token;
  assert.ok(labToken, "a pending lab can sign in to prepare its profile");

  const profile = {
    lat: 4.0512,
    lng: 9.7088,
    address: "Rue des Ecoles, Douala",
    city: "Douala",
    phone: "677000193",
    hours: { open: "08:00", close: "12:00", days: [0, 1, 2, 3, 4, 5, 6] },
    published: true,
    exams: [{ code: "malaria", price: 2500, turnaroundHours: 4 }],
  };
  const early = await call("PUT", "/v1/lab-workspace/profile", { token: labToken, body: profile });
  assert.equal(early.status, 403);
  assert.equal(early.json.code, "APPROVAL_PENDING");
  const draft = await call("PUT", "/v1/lab-workspace/profile", {
    token: labToken,
    body: { ...profile, published: false },
  });
  assert.equal(draft.status, 200, JSON.stringify(draft.json));

  const approved = await call("POST", "/v1/admin/clinicians/clin-newlab2/approve", {
    token: tokens.admin,
    body: {},
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const me = await call("GET", "/v1/provider/me", { token: labToken });
  assert.equal(me.status, 200, JSON.stringify(me.json));
  assert.equal(me.json.profile.title, "", "a laboratory never gets the Dr. title");
  assert.equal(me.json.profile.availability, null, "a laboratory has no doctor hours");

  const saved = await call("PUT", "/v1/lab-workspace/profile", { token: labToken, body: profile });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.profile.published, true);

  const search = await call(
    "GET",
    `/v1/labs/directory?exams=malaria&lat=${DOUALA.lat}&lng=${DOUALA.lng}`,
    { token: tokens.patient },
  );
  assert.equal(search.status, 200, JSON.stringify(search.json));
  const found = search.json.labs.find((item) => item.id === "clin-newlab2");
  assert.ok(found, "the newly published lab appears in the lab search");
  assert.equal(found.bookable, true);
  assert.equal(found.totalPrice, 2500, "the published price is shown");
  assert.match(found.hoursLabel, /Daily/, "all seven opening days are shown");

  let sunday = "";
  for (let offset = 1; offset <= 8 && !sunday; offset += 1) {
    const day = new Date(Date.now() + offset * 86400000 + 3600000).toISOString().slice(0, 10);
    if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0) sunday = day;
  }
  assert.ok(sunday, "compute the next Sunday");
  const slots = await call("GET", `/v1/labs/directory/clin-newlab2/slots?date=${sunday}`);
  assert.equal(slots.status, 200, JSON.stringify(slots.json));
  assert.ok(slots.json.slots.length > 0, "a lab open all seven days offers Sunday slots");

  const booked = await call("POST", "/v1/lab-bookings", {
    token: tokens.patient,
    body: { labId: "clin-newlab2", exams: ["malaria"], when: slots.json.slots[0] },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const booking = booked.json.booking;
  assert.equal(booking.status, "requested");
  assert.equal(booking.totalPrice, 2500);

  const mine = await call("GET", "/v1/lab-bookings", { token: tokens.patient });
  assert.ok(mine.json.bookings.some((item) => item.id === booking.id), "My lab visits lists the new booking");
  const bookedNotes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.ok(jobNotesContains(bookedNotes, /Lab booking requested/i), "the booking reaches the Inbox feed");

  const queue = await call("GET", "/v1/lab-workspace/bookings?status=active", { token: labToken });
  assert.ok(queue.json.bookings.some((item) => item.id === booking.id), "the lab receives the booking");

  const confirmed = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/confirm`, {
    token: labToken,
    body: {},
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  const earlySample = await call("POST", `/v1/lab-workspace/bookings/${booking.id}/sample`, {
    token: labToken,
    body: {},
  });
  assert.equal(earlySample.status, 409, "a lab cannot receive a sample before the booked visit");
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
      values: [{ name: "Malaria RDT", value: "Negative", flag: "high" }],
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.booking.status, "completed");
  assert.ok(result.json.booking.sampleAt);

  const wallet = await call("GET", "/v1/wallet", { token: tokens.patient });
  const record = (wallet.json.records || []).find((item) => item.id === result.json.booking.resultRecordId);
  assert.ok(record, "the posted result is in the patient's wallet immediately");
  assert.equal(record.kind, "lab");
  assert.match(record.details["Malaria RDT"], /\[High\]/, "the flag is visible to the patient");
  assert.equal(record.date, record.sampleAt, "the result date is the sample date");
  const afterNotes = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  const bookingNotes = afterNotes.json.notifications.filter((item) => item.labBookingId === booking.id);
  assert.equal(bookingNotes.length, 1, "only the latest lab status remains in the notification list");
  assert.match(bookingNotes[0].title, /Results ready/);
  assert.equal(
    afterNotes.json.notifications.some(
      (item) => item.labBookingId === booking.id && /Sample received|Lab visit confirmed/i.test(item.title),
    ),
    false,
    "the older lab notices are replaced",
  );
});

test("French patients get French booking, decline and lab copy with French dates", async () => {
  const french = await call("POST", "/v1/auth/register", {
    ip: "10.0.0.111",
    body: {
      fullName: "Patient Francais",
      username: "patientfr2",
      phone: "677000893",
      email: "patient.fr2@example.com",
      pin: "246810",
      city: "Douala",
      birthDate: "1990-01-02",
      bloodType: "A+",
      sex: "female",
      emergencyContactName: "Contact FR",
      emergencyContactPhone: "677000114",
      language: "fr",
    },
  });
  assert.equal(french.status, 201, JSON.stringify(french.json));
  const frToken = french.json.token;

  const when = doualaNaive(2, 10, 30);
  const booked = await call("POST", "/v1/appointments", {
    token: frToken,
    body: { clinicianId: "clin-nkomo", when, reason: "Contrôle" },
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.match(booked.json.policy, /Votre horaire préféré/);
  assert.match(booked.json.message.body, /Je souhaite réserver une visite/);
  assert.match(booked.json.message.body, /déc\./);
  assert.doesNotMatch(booked.json.message.body, /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),/);
  const declined = await call("POST", `/v1/appointments/${booked.json.request.id}/negotiate`, {
    token: tokens.doctor,
    body: { action: "decline", note: "Absent" },
  });
  assert.equal(declined.status, 200, JSON.stringify(declined.json));
  assert.match(declined.json.message.body, /Je ne peux pas accepter/);
  const frNotes = await call("GET", "/v1/patient/notifications", { token: frToken });
  const declineNote = frNotes.json.notifications.find(
    (item) => item.appointmentId === booked.json.request.id,
  );
  assert.ok(declineNote, "the French patient gets a decline notification");
  assert.match(declineNote.title, /Demande de rendez-vous refusée/);
  assert.match(declineNote.body, /Absent/);
  assert.match(declineNote.body, /déc\./);
  assert.doesNotMatch(declineNote.body, /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),/);

  const slot = await firstOpenSlot("clin-bonanjo");
  const labBooked = await call("POST", "/v1/lab-bookings", {
    token: frToken,
    body: { labId: "clin-bonanjo", exams: ["malaria"], when: slot },
  });
  assert.equal(labBooked.status, 201, JSON.stringify(labBooked.json));
  const labBooking = labBooked.json.booking;
  const labNotes = await call("GET", "/v1/patient/notifications", { token: frToken });
  const bookingNote = labNotes.json.notifications.find(
    (item) => item.labBookingId === labBooking.id,
  );
  assert.ok(bookingNote);
  assert.match(bookingNote.body, /déc\./);
  assert.doesNotMatch(bookingNote.body, /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),/);

  const confirmed = await call("POST", `/v1/lab-workspace/bookings/${labBooking.id}/confirm`, {
    token: tokens.lab,
    body: {},
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  await moveVisitIntoPast(labBooking.id);
  const sampled = await call("POST", `/v1/lab-workspace/bookings/${labBooking.id}/sample`, {
    token: tokens.lab,
    body: {},
  });
  assert.equal(sampled.status, 200, JSON.stringify(sampled.json));
  const result = await call("POST", `/v1/lab-workspace/bookings/${labBooking.id}/result`, {
    token: tokens.lab,
    body: {
      summary: "Paludisme négatif",
      values: [{ name: "TDR paludisme", value: "Négatif", flag: "normal" }],
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const wallet = await call("GET", "/v1/wallet", { token: frToken });
  const record = (wallet.json.records || []).find(
    (item) => item.id === result.json.booking.resultRecordId,
  );
  assert.ok(record);
  assert.match(record.title, /^Paludisme/, "the French exam name is used in the result");
  assert.doesNotMatch(record.title, /Malaria/i);
  assert.match(record.subtitle, /^Résultat de /);
  const afterNotes = await call("GET", "/v1/patient/notifications", { token: frToken });
  const finalNote = afterNotes.json.notifications.find(
    (item) => item.labBookingId === labBooking.id,
  );
  assert.ok(finalNote);
  assert.match(finalNote.title, /Résultats disponibles/);
  assert.doesNotMatch(finalNote.title, /Sample received|Lab visit confirmed/i);
});

function jobNotesContains(response, pattern) {
  return (response.json.notifications || []).some(
    (item) => item.kind === "lab" && pattern.test(item.title),
  );
}

test("marking notifications read clears one item or all, and never another patient's", async () => {
  // Start from a fresh unread notification: an earlier test marked everything read.
  const prescribed = await call("POST", "/v1/prescriptions", {
    token: tokens.admin,
    body: { phone: PHONE, medication: "Amlodipine 5 mg", dose: "1 tablet in the morning", duration: "1 month" },
  });
  assert.equal(prescribed.status, 201, JSON.stringify(prescribed.json));
  const refilled = await call("POST", "/v1/refills", {
    token: tokens.patient,
    body: { recordId: prescribed.json.prescription.id, pharmacyId: "clin-deido", delivery: false },
  });
  assert.equal(refilled.status, 201, JSON.stringify(refilled.json));

  const before = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(before.status, 200, JSON.stringify(before.json));
  assert.ok(before.json.unread > 0, "there are unread notifications to clear");
  const firstUnread = before.json.notifications.find((item) => !item.readAt);
  assert.ok(firstUnread);

  const other = await call("POST", "/v1/auth/register", {
    ip: "10.0.0.103",
    body: {
      fullName: "Other Notify Patient",
      username: "othernotify",
      phone: "677000877",
      email: "othernotify@example.com",
      pin: "246810",
      city: "Douala",
      birthDate: "1991-01-01",
      bloodType: "O+",
      sex: "female",
      emergencyContactName: "Test Contact",
      emergencyContactPhone: "677000113",
      language: "en",
    },
  });
  assert.equal(other.status, 201, JSON.stringify(other.json));
  const stranger = await call("POST", "/v1/patient/notifications/read", {
    token: other.json.token,
    body: { id: firstUnread.id },
  });
  assert.equal(stranger.status, 200);
  const unchanged = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(unchanged.json.unread, before.json.unread, "another patient cannot mark this item read");
  assert.equal(unchanged.json.notifications.find((item) => item.id === firstUnread.id).readAt, null);

  const one = await call("POST", "/v1/patient/notifications/read", {
    token: tokens.patient,
    body: { id: firstUnread.id },
  });
  assert.equal(one.status, 200);
  const afterOne = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(afterOne.json.unread, before.json.unread - 1);
  assert.ok(afterOne.json.notifications.find((item) => item.id === firstUnread.id).readAt);

  const all = await call("POST", "/v1/patient/notifications/read", {
    token: tokens.patient,
    body: {},
  });
  assert.equal(all.status, 200);
  const afterAll = await call("GET", "/v1/patient/notifications", { token: tokens.patient });
  assert.equal(afterAll.json.unread, 0);
  assert.ok(afterAll.json.notifications.every((item) => item.readAt));
  assert.equal(
    afterAll.json.notifications.length,
    before.json.notifications.length,
    "read notifications stay in the history list",
  );
});
