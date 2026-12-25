// The companion as an agent, end to end: the real Samba server, a throwaway store, and a fake
// OpenAI-compatible provider that scripts the companion's tool calls.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

const BACKEND = fileURLToPath(new URL(".", import.meta.url));
const API = 9833, LLM = 9834;
const BASE = `http://127.0.0.1:${API}`;
const TMP = mkdtempSync(join(tmpdir(), "samba-agent-e2e-"));
const PHONE = "677000555";
const seenRequests = [];

function nextOpenDay() {
  for (let i = 1; i <= 7; i++) {
    const d = new Date(Date.now() + i * 86400000 + 3600000);
    if (d.getUTCDay() !== 0) return d.toISOString().slice(0, 10);
  }
}

function nextDoctorDay() {
  for (let i = 1; i <= 7; i++) {
    const d = new Date(Date.now() + i * 86400000 + 3600000);
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6) return d.toISOString().slice(0, 10);
  }
}

function toolCall(name, args) {
  return { role: "assistant", content: null, tool_calls: [{ id: `c-${name}-${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] };
}

// The fake model: pick the next step from what the conversation already holds.
function decide(body) {
  const msgs = body.messages;
  const prompt = [...msgs].reverse().find((m) => m.role === "user")?.content || "";
  const tools = msgs.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content));
  const names = tools.map((t) => t.tool);
  const offered = (body.tools || []).map((t) => t.function.name);
  seenRequests.push({ prompt, offered, step: tools.length, system: msgs[0].content, lat: null });
  if (/blood test/i.test(prompt)) {
    if (!names.includes("get_my_lab_orders")) return toolCall("get_my_lab_orders", {});
    if (!names.includes("search_labs")) {
      const order = tools.find((t) => t.tool === "get_my_lab_orders").labOrders[0];
      return toolCall("search_labs", { exams: order.exams.map((e) => e.code ?? e) });
    }
    if (!names.includes("get_lab_slots")) return toolCall("get_lab_slots", { lab_id: "clin-bonanjo", date: nextOpenDay() });
    if (!names.includes("book_lab_visit")) {
      const order = tools.find((t) => t.tool === "get_my_lab_orders").labOrders[0];
      const slot = tools.find((t) => t.tool === "get_lab_slots").slots[0].iso;
      return toolCall("book_lab_visit", { lab_id: "clin-bonanjo", when: slot, lab_order_id: order.id });
    }
    if (!names.includes("set_reminder")) return toolCall("set_reminder", { text: "Fast before the blood test", time: "20:00", repeat: "daily", kind: "lab" });
    return { role: "assistant", content: "I booked your blood test at Bonanjo and set a reminder. The lab will confirm." };
  }
  if (/book.*(?:doctor|visit)|visit with/i.test(prompt)) {
    if (!names.includes("find_doctors")) return toolCall("find_doctors", { query: "Nkomo" });
    const doctors = tools.find((t) => t.tool === "find_doctors")?.doctors || [];
    const doctor = doctors.find((d) => /nkomo/i.test(d.name)) || doctors[0];
    if (!names.includes("get_doctor_slots")) {
      return toolCall("get_doctor_slots", { doctor_id: doctor.id, date: nextDoctorDay() });
    }
    if (!names.includes("book_doctor_visit")) {
      const slots = tools.find((t) => t.tool === "get_doctor_slots")?.slots || [];
      const slot = slots[0];
      return toolCall("book_doctor_visit", {
        doctor_id: doctor.id,
        when: slot?.when || slot?.iso,
        reason: "Follow-up visit",
      });
    }
    return { role: "assistant", content: "Your visit request was created; the doctor will confirm the time in Messages." };
  }
  if (/renew|Zestoretic/i.test(prompt)) {
    if (/Zestoretic/.test(prompt)) {
      if (!names.includes("lookup_medication")) return toolCall("lookup_medication", { name: "Zestoretic" });
      if (!names.includes("request_refill")) return toolCall("request_refill", { medication: "Zestoretic" });
      return { role: "assistant", content: "Zestoretic is lisinopril with hydrochlorothiazide; it is not in your prescriptions, so I can message your doctor." };
    }
    if (!names.includes("search_pharmacies")) return toolCall("search_pharmacies", { medication: "Amlor" });
    if (!names.includes("request_refill")) {
      const ph = tools.find((t) => t.tool === "search_pharmacies").pharmacies.find((p) => p.availability === "in_stock");
      return toolCall("request_refill", { medication: "Amlor", pharmacy_id: ph.id });
    }
    return { role: "assistant", content: "Your amlodipine renewal was sent to the pharmacy." };
  }
  return { role: "assistant", content: "Hello." };
}

const llm = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const message = decide(body);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
});
await new Promise((r) => llm.listen(LLM, "127.0.0.1", r));

let log = "";
const child = spawn(process.execPath, ["server.mjs"], {
  cwd: BACKEND,
  env: {
    ...process.env, NODE_ENV: "test", PORT: String(API), STORE_PATH: join(TMP, "store.json"),
    SAMBA_MEDIA_ROOT: join(TMP, "media"), SAMBA_WEB_ROOT: join(TMP, "x"), SAMBA_PROVIDER_WEB_ROOT: join(TMP, "y"),
    SEED_DEMO: "false", DEMO_CLINICIANS: "true", PIN_PEPPER: "agent-e2e-pepper-at-least-thirty-two-chars",
    AUTH_OTP_ECHO: "true", NOTIFY_MODE: "log", REMINDER_SWEEP_MINUTES: "0", OUTBOX_INTERVAL_MS: "0",
    RETENTION_SWEEP_MINUTES: "0", APPOINTMENT_REMINDER_MINUTES: "0", MEDIA_ERASURE_SWEEP_MINUTES: "0", MONGODB_URI: "",
    AI_API_KEY: "fake-key", AI_BASE_URL: `http://127.0.0.1:${LLM}/v1`, AI_MODEL: "fake-model",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (c) => (log += c));
child.stderr.on("data", (c) => (log += c));

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const ok = () => {};
test("the companion acts through the real API: lab booking, reminder, refill, out-of-catalog", async () => {
try {
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`${BASE}/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  const reg = await call("POST", "/v1/auth/register", { body: {
    fullName: "Agent Test Patient", username: "agente2e", phone: PHONE, email: "agente2e@example.com", pin: "246810",
    city: "Douala", birthDate: "1985-05-05", bloodType: "O+", sex: "female", emergencyContactName: "Test Contact", emergencyContactPhone: "677000113", language: "en" } });
  assert.equal(reg.status, 201, reg.text);
  const patient = reg.json.token;
  const admin = (await call("POST", "/v1/auth/provider", { body: { username: "admin", pin: "123456" } })).json.token;
  assert.equal((await call("POST", "/v1/provider/lab-orders", { token: admin, body: { patientPhone: PHONE, test: "NFS, glycémie", priority: "routine" } })).status, 201);
  assert.equal((await call("POST", "/v1/prescriptions", { token: admin, body: { phone: PHONE, medication: "Amlodipine 5 mg", dose: "1 daily" } })).status, 201);
  const t1 = await call("POST", "/v1/companion", { token: patient, body: { prompt: "Book my blood test near me", lat: 4.0511, lng: 9.7043 } });
  assert.equal(t1.status, 200, t1.text);
  assert.deepEqual(t1.json.toolsUsed, ["get_my_lab_orders", "search_labs", "get_lab_slots", "book_lab_visit", "set_reminder"]);
  ok(`tools run in order: ${t1.json.toolsUsed.join(" → ")}`);
  assert.deepEqual(t1.json.actions.slice(0, 2).map((a) => a.type), ["lab_booking", "reminder"]);
  assert.equal(t1.json.actions[0].route, "/labs");
  assert.equal(t1.json.actions[1].route, "/reminders");
  assert.ok(t1.json.actions.slice(2).some((a) => a.type === "lab_booking" && a.prompt), "search results offer tappable booking buttons");
  ok(`actions returned: ${t1.json.actions.map((a) => `${a.type} "${a.label}"`).join(", ")}`);
  const firstReq = seenRequests[0];
  assert.ok(firstReq.offered.includes("book_lab_visit") && firstReq.offered.includes("request_refill"));
  assert.match(firstReq.system, /AGENT MODE/);
  ok(`agent tools offered (${firstReq.offered.length}) and agent prompt sent`);

  const bookings = await call("GET", "/v1/lab-bookings", { token: patient });
  assert.equal(bookings.json.bookings.length, 1);
  assert.equal(bookings.json.bookings[0].status, "requested");
  assert.ok(bookings.json.bookings[0].labOrderId);
  ok(`booking really exists: ${bookings.json.bookings[0].labName}, ${bookings.json.bookings[0].when}, linked to the doctor's order`);
  const reminders = await call("GET", "/v1/reminders", { token: patient });
  assert.equal(reminders.json.reminders[0].createdBy, "companion");
  ok(`reminder really exists: "${reminders.json.reminders[0].text}" at ${reminders.json.reminders[0].time}, set by the assistant`);
  const labQueue = await call("GET", "/v1/lab-workspace/bookings?status=active", { token: (await call("POST", "/v1/auth/provider", { body: { username: "bonanjo", pin: "123456" } })).json.token });
  assert.equal(labQueue.json.bookings.length, 1);
  ok("the lab sees the assistant's booking in its queue");

  const thread = await call("GET", "/v1/companion/thread", { token: patient });
  const last = thread.json.messages.at(-1);
  assert.deepEqual(last.actions.slice(0, 2).map((a) => a.type), ["lab_booking", "reminder"]);
  assert.ok(last.actions.length >= 2, "actions persist in the saved conversation (chips survive reopening the app)");
  const t2 = await call("POST", "/v1/companion", { token: patient, body: { prompt: "Renew my Amlor at a pharmacy near me" } });
  assert.equal(t2.status, 200, t2.text);
  assert.equal(t2.json.actions[0]?.type, "refill");
  const refills = await call("GET", "/v1/refills", { token: patient });
  assert.ok(refills.json.refillRequests[0].pharmacyId, "the assistant chose an in-stock pharmacy");
  assert.match(refills.json.refillRequests[0].medication, /Amlodipine/i, "the brand Amlor matched the amlodipine prescription");
  ok(`refill created for "${refills.json.refillRequests[0].medication}" at ${refills.json.refillRequests[0].pharmacyName} (brand Amlor matched to the amlodipine prescription)`);
  const t3 = await call("POST", "/v1/companion", { token: patient, body: { prompt: "Can you renew my Zestoretic?" } });
  assert.equal(t3.status, 200, t3.text);
  assert.equal(t3.json.actions.some((a) => a.tool === "request_refill"), false, "no fake refill action was recorded");
  assert.ok(t3.json.actions.some((a) => a.type === "message"), "the answer offers a tappable message button");
  ok("the refill tool refused, nothing was claimed as done, and a message button is offered");
  assert.match(t3.json.reply, /lisinopril/);
  ok("the reply still explains the medicine instead of a dead end");

  const t4 = await call("POST", "/v1/companion", {
    token: patient,
    body: { prompt: "Book a visit with Dr. Nkomo for a follow-up" },
  });
  assert.equal(t4.status, 200, t4.text);
  assert.ok(t4.json.toolsUsed.includes("book_doctor_visit"), "the agent used the real booking tool");
  assert.ok(t4.json.actions.some((a) => a.type === "appointment"), "an appointment action is returned");
  const appointments = await call("GET", "/v1/appointments", { token: patient });
  assert.ok(
    appointments.json.appointments.some(
      (item) => item.status === "negotiating" && /nkomo/i.test(item.clinician || item.clinicianId),
    ),
    "a real appointment request was created by the companion",
  );

  const nudges = await call("GET", "/v1/companion/nudges", { token: patient });
  ok(`nudges: ${nudges.json.nudges.map((n) => n.kind).join(", ") || "(none)"}`);
} catch (error) {
  error.message += "\n" + log.slice(-2000);
  throw error;
}
});

after(() => {
  child.kill();
  llm.close();
});
