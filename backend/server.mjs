import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const STORE_PATH = process.env.STORE_PATH || join(__dirname, "store.json");
const AVATAR_DIR = process.env.AVATAR_DIR || join(dirname(STORE_PATH), "avatars");
const MAX_AVATAR_BYTES = Number(process.env.MAX_AVATAR_BYTES || 900 * 1024);
const WEB_ROOT = process.env.SAMBA_WEB_ROOT
  ? process.env.SAMBA_WEB_ROOT
  : join(__dirname, "..", "apps", "patient", "build", "web");
const PROVIDER_WEB_ROOT = process.env.SAMBA_PROVIDER_WEB_ROOT
  ? process.env.SAMBA_PROVIDER_WEB_ROOT
  : join(__dirname, "..", "apps", "provider-web", "dist");
const SEED_DEMO = String(process.env.SEED_DEMO || "false").toLowerCase() === "true";
const PIN_PEPPER = process.env.PIN_PEPPER || "samba-health-pin-pepper";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function emptyAppointment() {
  return {
    id: "none",
    facility: "Not scheduled",
    clinician: "Your clinician",
    when: new Date().toISOString(),
    reason: "No appointment scheduled",
  };
}

function emptyWalletSlot() {
  return {
    patient: null,
    auth: null,
    appointment: null,
    records: [],
    consents: [],
    logs: [],
  };
}

const demoPatient = {
  sambaId: "SH-CM-2026-004821",
  fullName: "Amina Fouda",
  phone: "+237 6 77 12 44 08",
  birthDate: "1992-03-18",
  city: "Douala",
  bloodType: "O+",
  heightCm: 165,
  weightKg: 71,
  allergies: ["Penicillin"],
  conditions: ["Hypertension"],
  certifications: {
    bloodType: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "O+",
    },
    heightCm: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "165",
    },
    weightKg: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "71",
    },
  },
};

const seedProviders = {
  nkomo: {
    name: "Dr. Samuel Nkomo",
    role: "doctor",
    facility: "Deido Health Centre",
    pin: "123456",
    title: "Dr.",
    specialty: "Internal medicine",
    licenseNumber: "CM-MED-004821",
    city: "Douala",
    phone: "677000100",
    email: "nkomo@deido.health",
    yearsExperience: 12,
    languages: ["French", "English"],
    bio: "Hypertension and chronic care at Deido Health Centre.",
  },
  deido: {
    name: "Deido Pharmacy",
    role: "pharmacist",
    facility: "Deido Pharmacy",
    pin: "123456",
    title: "",
    specialty: "Pharmacy",
    licenseNumber: "CM-PHARM-1001",
    city: "Douala",
    phone: "677000200",
    email: "counter@deido.pharmacy",
    yearsExperience: 8,
    languages: ["French"],
    bio: "Community pharmacy linked to Samba consent codes.",
  },
  bonanjo: {
    name: "Bonanjo Laboratory",
    role: "lab",
    facility: "Bonanjo Laboratory",
    pin: "123456",
    title: "",
    specialty: "Clinical laboratory",
    licenseNumber: "CM-LAB-2201",
    city: "Douala",
    phone: "677000300",
    email: "results@bonanjo.lab",
    yearsExperience: 10,
    languages: ["French", "English"],
    bio: "Labs and renal panels for Samba-linked patients.",
  },
  admin: {
    name: "Awa Mengue",
    role: "admin",
    facility: "Samba Health",
    pin: "123456",
    title: "",
    specialty: "Operations",
    licenseNumber: "CM-OPS-0001",
    city: "Douala",
    phone: "677000400",
    email: "awa@samba.health",
    yearsExperience: 6,
    languages: ["French", "English"],
    bio: "Clinic operations and integrity oversight.",
  },
};

const store = loadStore();
ensureSeedClinicians();

function normalizePhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  // Drop Cameroon country code when the user typed +237 into the phone field.
  if (digits.startsWith("237") && digits.length >= 11) {
    digits = digits.slice(3);
  }
  if (digits.startsWith("0") && digits.length === 10) {
    digits = digits.slice(1);
  }
  return digits;
}

function hashPin(pin) {
  return createHash("sha256").update(`${PIN_PEPPER}:${String(pin)}`).digest("hex");
}

function newSambaId() {
  const stamp = Date.now().toString().slice(-6);
  return `SH-CM-${new Date().getFullYear()}-${stamp}`;
}

function loadStore() {
  const empty = { wallets: {}, clinicians: {}, careLinks: [], messages: [] };
  if (!existsSync(STORE_PATH)) {
    if (SEED_DEMO) {
      empty.wallets["677124408"] = {
        patient: structuredClone(demoPatient),
        auth: { phone: "677124408", pinHash: hashPin("123456"), token: null },
        appointment: {
          id: "rdv-1",
          facility: "Deido Health Centre",
          clinician: "Dr. Samuel Nkomo",
          when: "2026-08-26T09:30:00",
          reason: "Blood pressure follow-up",
        },
        records: [],
        consents: [],
        logs: [],
      };
    }
    return empty;
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_PATH, "utf8"));
    if (raw.wallets && typeof raw.wallets === "object") {
      return {
        wallets: raw.wallets,
        clinicians: raw.clinicians && typeof raw.clinicians === "object" ? raw.clinicians : {},
        careLinks: Array.isArray(raw.careLinks) ? raw.careLinks : [],
        messages: Array.isArray(raw.messages) ? raw.messages : [],
      };
    }
    // Migrate legacy single-patient store into wallets-by-phone.
    const migrated = { wallets: {}, clinicians: {}, careLinks: [], messages: [] };
    if (raw.patient || raw.auth) {
      const phone = normalizePhone(raw.auth?.phone || raw.patient?.phone);
      if (phone) {
        migrated.wallets[phone] = {
          patient: raw.patient ?? null,
          auth: raw.auth ?? null,
          appointment: raw.appointment ?? null,
          records: Array.isArray(raw.records) ? raw.records : [],
          consents: Array.isArray(raw.consents) ? raw.consents : [],
          logs: Array.isArray(raw.logs) ? raw.logs : [],
        };
      }
    }
    return migrated;
  } catch {
    return empty;
  }
}

function persist() {
  mkdirSync(dirname(STORE_PATH), { recursive: true });
  if (!Array.isArray(store.messages)) store.messages = [];
  writeFileSync(
    STORE_PATH,
    JSON.stringify(
      {
        wallets: store.wallets,
        clinicians: store.clinicians,
        careLinks: store.careLinks,
        messages: store.messages,
      },
      null,
      2,
    ),
  );
}

function clinicianPublic(clinician) {
  if (!clinician) return null;
  return {
    id: clinician.id,
    username: clinician.username,
    fullName: clinician.fullName,
    title: clinician.title || "",
    role: clinician.role,
    specialty: clinician.specialty || "",
    licenseNumber: clinician.licenseNumber || "",
    facility: clinician.facility || "",
    city: clinician.city || "",
    phone: clinician.phone || "",
    email: clinician.email || "",
    yearsExperience: Number(clinician.yearsExperience || 0),
    languages: Array.isArray(clinician.languages) ? clinician.languages : [],
    bio: clinician.bio || "",
    photoUrl: clinician.photoUrl || "",
  };
}

function ensureAvatarDir() {
  mkdirSync(AVATAR_DIR, { recursive: true });
}

function parseDataUrl(raw) {
  const value = String(raw || "").trim();
  const match = /^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(value);
  if (!match) return null;
  const mime = match[1].toLowerCase().replace("image/jpg", "image/jpeg");
  const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg";
  const buffer = Buffer.from(match[3], "base64");
  if (!buffer.length || buffer.length > MAX_AVATAR_BYTES) return null;
  return { mime, ext, buffer };
}

function saveAvatarFile(kind, id, dataUrl) {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return { ok: false, error: "Choose a PNG, JPG or WEBP photo under 900 KB." };
  ensureAvatarDir();
  const safeId = String(id || "user").replace(/[^a-zA-Z0-9_-]/g, "");
  const filename = `${kind}-${safeId}${parsed.ext}`;
  writeFileSync(join(AVATAR_DIR, filename), parsed.buffer);
  return { ok: true, photoUrl: `/v1/media/avatars/${filename}` };
}

function splitList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value || "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function pickText(value, fallback = "") {
  if (value == null) return String(fallback ?? "");
  return String(value);
}

function listPublicClinicians(query = "", role = "doctor") {
  const needle = String(query || "").trim().toLowerCase();
  return Object.values(store.clinicians || {})
    .filter((item) => {
      if (role && item.role !== role) return false;
      if (!needle) return true;
      const haystack = [
        item.fullName,
        item.title,
        item.specialty,
        item.facility,
        item.city,
        item.username,
        item.bio,
        ...(Array.isArray(item.languages) ? item.languages : []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .map(clinicianPublic)
    .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
}

function findClinicianById(id) {
  return Object.values(store.clinicians || {}).find((item) => item.id === id) || null;
}

function clinicianDisplayName(clinician) {
  const rawName = String(clinician?.fullName || "").trim();
  const title = String(clinician?.title || "").trim();
  if (title && !rawName.toLowerCase().startsWith(title.toLowerCase())) {
    return `${title} ${rawName}`.trim();
  }
  return rawName || title || "Doctor";
}

function ensureMessages() {
  if (!Array.isArray(store.messages)) store.messages = [];
}

function threadIdFor(patientPhone, clinicianId) {
  return `th-${patientPhone}-${clinicianId}`;
}

function messagesForThread(threadId) {
  ensureMessages();
  return store.messages
    .filter((item) => item.threadId === threadId)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

function buildThreadSummary(patientPhone, clinicianId, viewer) {
  const clinician = findClinicianById(clinicianId);
  if (!clinician) return null;
  const wallet = walletByPhone(patientPhone);
  const threadId = threadIdFor(patientPhone, clinicianId);
  const items = messagesForThread(threadId);
  const last = items[items.length - 1] || null;
  const unread = items.filter((item) => {
    if (item.readAt) return false;
    if (viewer === "patient") return item.sender === "clinician";
    return item.sender === "patient";
  }).length;
  return {
    id: threadId,
    clinicianId,
    patientPhone,
    patientName: wallet?.patient?.fullName || `Patient ${patientPhone}`,
    patientSambaId: wallet?.patient?.sambaId || "",
    clinicianName: clinicianDisplayName(clinician),
    clinicianSpecialty: clinician.specialty || "",
    clinicianFacility: clinician.facility || "",
    lastMessage: last
      ? {
          id: last.id,
          sender: last.sender,
          body: last.body,
          createdAt: last.createdAt,
        }
      : null,
    updatedAt: last?.createdAt || null,
    unreadCount: unread,
    messageCount: items.length,
  };
}

function canPatientMessageClinician(patientPhone, clinicianId) {
  const clinician = findClinicianById(clinicianId);
  if (!clinician || clinician.role !== "doctor") return false;
  if (activeCareLink(clinicianId, patientPhone)) return true;
  const wallet = walletByPhone(patientPhone);
  if (wallet?.appointment?.clinicianId === clinicianId) return true;
  ensureMessages();
  return store.messages.some(
    (item) => item.patientPhone === patientPhone && item.clinicianId === clinicianId,
  );
}

function listThreadsForPatient(patientPhone) {
  ensureMessages();
  const ids = new Set(
    store.messages
      .filter((item) => item.patientPhone === patientPhone)
      .map((item) => item.clinicianId),
  );
  const wallet = walletByPhone(patientPhone);
  if (wallet?.appointment?.clinicianId) ids.add(wallet.appointment.clinicianId);
  for (const link of store.careLinks || []) {
    if (link.patientPhone === patientPhone && link.status === "active") {
      ids.add(link.clinicianId);
    }
  }
  return [...ids]
    .map((clinicianId) => buildThreadSummary(patientPhone, clinicianId, "patient"))
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

function listThreadsForClinician(clinicianId) {
  ensureMessages();
  const phones = new Set(
    store.messages
      .filter((item) => item.clinicianId === clinicianId)
      .map((item) => item.patientPhone),
  );
  for (const link of linksForClinician(clinicianId)) {
    if (link.status === "active") phones.add(link.patientPhone);
  }
  return [...phones]
    .map((phone) => buildThreadSummary(phone, clinicianId, "clinician"))
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

function markThreadRead(threadId, viewer) {
  ensureMessages();
  let changed = false;
  for (const item of store.messages) {
    if (item.threadId !== threadId || item.readAt) continue;
    if (viewer === "patient" && item.sender === "clinician") {
      item.readAt = new Date().toISOString();
      changed = true;
    }
    if (viewer === "clinician" && item.sender === "patient") {
      item.readAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) persist();
}

function ensureSeedClinicians() {
  if (!store.clinicians || typeof store.clinicians !== "object") store.clinicians = {};
  if (!Array.isArray(store.careLinks)) store.careLinks = [];
  let changed = false;
  for (const [username, seed] of Object.entries(seedProviders)) {
    if (store.clinicians[username]) continue;
    store.clinicians[username] = {
      id: `clin-${username}`,
      username,
      pinHash: hashPin(seed.pin),
      token: null,
      fullName: seed.name,
      title: seed.title,
      role: seed.role,
      specialty: seed.specialty,
      licenseNumber: seed.licenseNumber,
      facility: seed.facility,
      city: seed.city,
      phone: seed.phone,
      email: seed.email,
      yearsExperience: seed.yearsExperience,
      languages: seed.languages,
      bio: seed.bio,
      createdAt: new Date().toISOString(),
    };
    changed = true;
  }
  if (changed) persist();
}

function clinicianByToken(token) {
  if (!token) return null;
  return Object.values(store.clinicians || {}).find((item) => item.token && item.token === token) || null;
}

function requireClinicianAuth(req, res) {
  const token = bearerToken(req);
  const clinician = clinicianByToken(token);
  if (!clinician) {
    send(res, 401, { error: "Clinician sign in required." });
    return null;
  }
  return clinician;
}

function activeCareLink(clinicianId, patientPhone) {
  return (store.careLinks || []).find(
    (item) =>
      item.clinicianId === clinicianId &&
      item.patientPhone === patientPhone &&
      item.status === "active",
  );
}

function linksForClinician(clinicianId) {
  return (store.careLinks || []).filter((item) => item.clinicianId === clinicianId);
}

function allWallets() {
  return Object.values(store.wallets || {});
}

function walletByPhone(phone) {
  return store.wallets[phone] || null;
}

function walletByToken(token) {
  if (!token) return null;
  return allWallets().find((item) => item.auth?.token && item.auth.token === token) || null;
}

function ensureWallet(phone) {
  if (!store.wallets[phone]) {
    store.wallets[phone] = emptyWalletSlot();
  }
  return store.wallets[phone];
}

function bearerToken(req) {
  const header = String(req.headers.authorization || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function requirePatientAuth(req, res) {
  const token = bearerToken(req);
  const wallet = walletByToken(token);
  if (!wallet) {
    send(res, 401, { error: "Sign in required." });
    return null;
  }
  return wallet;
}

function integrityHash(payload) {
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  return `0x${digest.slice(0, 4)}…${digest.slice(-4)}`;
}

function addLog(wallet, actor, action) {
  if (!Array.isArray(wallet.logs)) wallet.logs = [];
  wallet.logs.unshift({
    id: randomUUID(),
    actor,
    action,
    at: new Date().toISOString(),
    pending: false,
  });
}

function explain(wallet, prompt, contextText) {
  const q = String(prompt || "").toLowerCase();
  const extra = String(contextText || "").trim();
  const records = wallet.records || [];
  const latestLab = records.find((item) => item.kind === "lab");
  const latestVisit = records.find((item) => item.kind === "visit");
  const latestRx = records.find((item) => item.kind === "prescription");
  if (q.includes("amlodipine") || q.includes("prescription") || q.includes("medicine")) {
    const rx = latestRx ? ` In your wallet now: ${latestRx.title}. ${latestRx.summary}` : "";
    return `Amlodipine helps blood vessels relax, which lowers blood pressure.${rx} Possible effects include swollen ankles or headache. This is not a new prescription. If you feel unwell, talk to your doctor or pharmacist.`;
  }
  if (q.includes("pressure") || q.includes("hypertension") || q.includes("diagnos") || q.includes("visit")) {
    const visit = latestVisit ? ` Latest visit: ${latestVisit.summary}` : "";
    return `Hypertension means the pressure of blood in your arteries is too high too often.${visit} That is not an emergency on its own, but it needs follow-up. Less salt, walking, and the morning tablet help. The companion explains. It does not replace Dr. Nkomo.`;
  }
  if (q.includes("lab") || q.includes("creatinine") || q.includes("result")) {
    const lab = latestLab ? ` Latest lab: ${latestLab.title}. ${latestLab.summary}` : "";
    return `Lab results describe how organs are working, they are not a diagnosis.${lab} Discuss any change with your clinician.`;
  }
  if (extra) {
    return `I looked at your Samba Health record. ${extra.split(" | ")[0]} I can explain a diagnosis, a prescription or a lab result in plain language. I do not diagnose and I do not replace a health professional.`;
  }
  return "I can explain a diagnosis, a prescription or a lab result in plain language. I use your Samba Health record. I do not diagnose and I do not replace a health professional.";
}

function walletPayload(wallet) {
  const appointment = wallet.appointment || emptyAppointment();
  const unscheduled =
    !appointment ||
    appointment.id === "none" ||
    String(appointment.reason || "").toLowerCase().includes("no appointment");
  if (wallet.patient) {
    wallet.patient = normalizePatientRecord(wallet.patient);
  }
  return {
    patient: wallet.patient,
    appointment: unscheduled
      ? { ...emptyAppointment(), ...appointment, when: new Date().toISOString(), id: "none" }
      : appointment,
    records: wallet.records || [],
    consents: wallet.consents || [],
    logs: wallet.logs || [],
  };
}

function formatVitalValue(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "";
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
}

function normalizePatientRecord(patient) {
  if (!patient || typeof patient !== "object") return patient;
  const next = { ...patient };
  if (next.heightCm != null && next.heightCm !== "") {
    const height = Number(next.heightCm);
    next.heightCm = Number.isFinite(height) ? height : null;
  } else {
    next.heightCm = next.heightCm ?? null;
  }
  if (next.weightKg != null && next.weightKg !== "") {
    const weight = Number(next.weightKg);
    next.weightKg = Number.isFinite(weight) ? weight : null;
  } else {
    next.weightKg = next.weightKg ?? null;
  }
  if (!next.certifications || typeof next.certifications !== "object") {
    next.certifications = {};
  }
  return next;
}

function certificationStamp(clinician, value) {
  return {
    clinicianId: clinician.id,
    clinicianName: clinician.fullName,
    facility: clinician.facility || "",
    certifiedAt: new Date().toISOString(),
    value: String(value),
  };
}

function ledgerFor(wallet) {
  return {
    network: "samba-health",
    note: "Clinical data stays off-chain. Only integrity hashes are recorded.",
    entries: (wallet.records || []).map((item) => ({
      id: item.id,
      kind: item.kind,
      date: item.date,
      actor: item.actor,
      hash: item.hash,
    })),
  };
}

function fhirPatient(wallet) {
  const p = wallet?.patient;
  if (!p) {
    return { resourceType: "Patient", id: "none" };
  }
  const sex = String(p.sex || "unspecified").toLowerCase();
  const gender =
    sex === "male" || sex === "female" || sex === "other" ? sex : "unknown";
  return {
    resourceType: "Patient",
    id: p.sambaId,
    identifier: [{ system: "https://samba.health/id", value: p.sambaId }],
    name: [{ text: p.fullName }],
    telecom: [{ system: "phone", value: p.phone }],
    gender,
    birthDate: p.birthDate,
    address: [{ city: p.city, country: "CM" }],
  };
}

function fhirBundle(items) {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total: items.length,
    entry: items.map((resource) => ({ resource })),
  };
}

function fhirFromRecord(wallet, item) {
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
  if (item.kind === "radiology") {
    return {
      resourceType: "DiagnosticReport",
      id: item.id,
      status: "final",
      code: { text: item.title },
      category: [{ coding: [{ code: "RAD", display: "Radiology" }] }],
      subject: { reference: `Patient/${patientId}` },
      effectiveDateTime: item.date,
      conclusion: item.summary,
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

function findGrant(code, role) {
  for (const wallet of allWallets()) {
    const grant = (wallet.consents || []).find(
      (item) =>
        item.shareCode === code &&
        item.role === role &&
        item.status === "active",
    );
    if (grant) return { wallet, grant };
  }
  return null;
}

function findWalletBySambaId(sambaId) {
  return allWallets().find((item) => item.patient?.sambaId === sambaId) || null;
}

function resolveProviderWallet(body) {
  const phone = normalizePhone(body.phone);
  if (phone && store.wallets[phone]) return store.wallets[phone];
  if (body.sambaId) {
    const byId = findWalletBySambaId(String(body.sambaId));
    if (byId) return byId;
  }
  const withPatient = allWallets().filter((item) => item.patient);
  if (withPatient.length === 1) return withPatient[0];
  return null;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, OPTIONS",
  };
}

function send(res, status, body) {
  if (status === 204) {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    ...corsHeaders(),
  });
  res.end(data);
}

function safeStaticPath(root, urlPath) {
  const cleaned = decodeURIComponent(urlPath.split("?")[0] || "/");
  const relative = cleaned === "/" ? "index.html" : cleaned.replace(/^\/+/, "");
  const full = normalize(join(root, relative));
  if (!full.startsWith(normalize(root))) return null;
  return full;
}

function wantsSpaFallback(urlPath) {
  const cleaned = decodeURIComponent((urlPath || "/").split("?")[0] || "/");
  const base = cleaned.split("/").pop() || "";
  // Only HTML navigations fall back to index.html. Missing JS/CSS/assets must 404
  // so Flutter service workers and browsers do not cache the wrong content-type.
  if (!base || base === "/" || cleaned.endsWith("/")) return true;
  return !base.includes(".");
}

function serveStatic(req, res, root, urlPath) {
  if (!existsSync(root)) return false;
  let filePath = safeStaticPath(root, urlPath);
  if (!filePath) return false;

  const missing =
    !existsSync(filePath) || (existsSync(filePath) && statSync(filePath).isDirectory());
  if (missing) {
    if (!wantsSpaFallback(urlPath)) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-cache",
      });
      res.end("Not found");
      return true;
    }
    filePath = join(root, "index.html");
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return false;

  const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
  const isHtml = filePath.endsWith("index.html");
  const isEntrypoint =
    filePath.endsWith("main.dart.js") ||
    filePath.endsWith("flutter_bootstrap.js") ||
    filePath.endsWith("flutter.js") ||
    filePath.endsWith("flutter_service_worker.js") ||
    filePath.endsWith("version.json");
  res.writeHead(200, {
    "Content-Type": type,
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": isHtml || isEntrypoint ? "no-cache" : "public, max-age=3600",
  });
  createReadStream(filePath).pipe(res);
  return true;
}

function serveWeb(req, res, urlPath) {
  return serveStatic(req, res, WEB_ROOT, urlPath);
}

function serveProvider(req, res, urlPath) {
  const relative = urlPath.replace(/^\/provider\/?/, "/") || "/";
  return serveStatic(req, res, PROVIDER_WEB_ROOT, relative);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    send(res, 204, null);
    return;
  }

  try {
    if (method === "GET" && path === "/health") {
      const webMain = join(WEB_ROOT, "main.dart.js");
      send(res, 200, {
        ok: true,
        service: "samba-health-api",
        wallets: Object.keys(store.wallets || {}).length,
        webRoot: WEB_ROOT,
        webBundle: existsSync(webMain),
      });
      return;
    }

    const avatarMatch = path.match(/^\/v1\/media\/avatars\/([^/]+)$/);
    if (method === "GET" && avatarMatch) {
      const filename = decodeURIComponent(avatarMatch[1]);
      if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
        send(res, 400, { error: "Invalid avatar path." });
        return;
      }
      const full = join(AVATAR_DIR, filename);
      if (!existsSync(full)) {
        send(res, 404, { error: "Avatar not found." });
        return;
      }
      const type = MIME[extname(full).toLowerCase()] || "application/octet-stream";
      const stats = statSync(full);
      res.writeHead(200, {
        "Content-Type": type,
        "Content-Length": stats.size,
        "Cache-Control": "public, max-age=86400",
        ...corsHeaders(),
      });
      createReadStream(full).pipe(res);
      return;
    }

    if (method === "GET" && path === "/v1/wallet") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return;
      }
      send(res, 200, walletPayload(wallet));
      return;
    }

    if (method === "GET" && path === "/v1/clinicians") {
      // Public doctor directory for patients booking appointments.
      const q = url.searchParams.get("q") || "";
      const role = url.searchParams.get("role") || "doctor";
      send(res, 200, { clinicians: listPublicClinicians(q, role) });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/clinicians/")) {
      const id = decodeURIComponent(path.slice("/v1/clinicians/".length));
      const clinician = findClinicianById(id);
      if (!clinician) {
        send(res, 404, { error: "Clinician profile not found." });
        return;
      }
      send(res, 200, { clinician: clinicianPublic(clinician) });
      return;
    }

    if (method === "POST" && path === "/v1/appointments") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return;
      }
      const body = await readBody(req);
      const clinicianId = String(body.clinicianId || "").trim();
      const reason = String(body.reason || "Consultation").trim() || "Consultation";
      const whenRaw = String(body.when || "").trim();
      const whenDate = whenRaw ? new Date(whenRaw) : null;
      if (!clinicianId) {
        send(res, 400, { error: "Select a doctor to book." });
        return;
      }
      if (!whenDate || Number.isNaN(whenDate.getTime())) {
        send(res, 400, { error: "Choose a valid appointment date and time." });
        return;
      }
      if (whenDate.getTime() < Date.now() - 5 * 60 * 1000) {
        send(res, 400, { error: "Pick a time in the future." });
        return;
      }
      const clinician = findClinicianById(clinicianId);
      if (!clinician || clinician.role !== "doctor") {
        send(res, 404, { error: "That doctor profile was not found." });
        return;
      }
      const rawName = String(clinician.fullName || "").trim();
      const title = String(clinician.title || "").trim();
      const displayName =
        title && !rawName.toLowerCase().startsWith(title.toLowerCase())
          ? `${title} ${rawName}`.trim()
          : rawName || title || "Doctor";
      const appointment = {
        id: randomUUID(),
        clinicianId: clinician.id,
        clinician: displayName,
        facility: clinician.facility || "Clinic",
        specialty: clinician.specialty || "",
        city: clinician.city || "",
        when: whenDate.toISOString(),
        reason,
        bookedAt: new Date().toISOString(),
      };
      wallet.appointment = appointment;
      addLog(wallet, wallet.patient.fullName, `Booked visit with ${displayName}`);
      persist();
      send(res, 201, { appointment, wallet: walletPayload(wallet) });
      return;
    }

    if (method === "GET" && path === "/v1/messages/threads") {
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      if (patient?.auth?.phone) {
        send(res, 200, { threads: listThreadsForPatient(patient.auth.phone) });
        return;
      }
      if (clinician) {
        send(res, 200, { threads: listThreadsForClinician(clinician.id) });
        return;
      }
      send(res, 401, { error: "Sign in required." });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/messages/threads/")) {
      const threadId = decodeURIComponent(path.slice("/v1/messages/threads/".length));
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      const parts = threadId.split("-");
      // thread id format: th-{phone}-{clinicianId} where clinicianId may contain dashes
      if (!threadId.startsWith("th-")) {
        send(res, 400, { error: "Invalid thread." });
        return;
      }
      const rest = threadId.slice(3);
      const clinicianMatch = Object.values(store.clinicians || {}).find((item) =>
        rest.endsWith(`-${item.id}`),
      );
      if (!clinicianMatch) {
        send(res, 404, { error: "Thread not found." });
        return;
      }
      const patientPhone = rest.slice(0, rest.length - clinicianMatch.id.length - 1);
      const viewer = patient?.auth?.phone === patientPhone
        ? "patient"
        : clinician?.id === clinicianMatch.id
          ? "clinician"
          : null;
      if (!viewer) {
        send(res, 403, { error: "You cannot open this conversation." });
        return;
      }
      markThreadRead(threadId, viewer);
      const thread = buildThreadSummary(patientPhone, clinicianMatch.id, viewer);
      send(res, 200, {
        thread,
        messages: messagesForThread(threadId).map((item) => ({
          id: item.id,
          threadId: item.threadId,
          sender: item.sender,
          body: item.body,
          createdAt: item.createdAt,
          readAt: item.readAt || null,
        })),
      });
      return;
    }

    if (method === "POST" && path === "/v1/messages") {
      const body = await readBody(req);
      const text = String(body.body || "").trim();
      if (text.length < 1) {
        send(res, 400, { error: "Write a message before sending." });
        return;
      }
      if (text.length > 2000) {
        send(res, 400, { error: "Keep messages under 2000 characters." });
        return;
      }

      const patient = walletByToken(bearerToken(req));
      const clinicianActor = clinicianByToken(bearerToken(req));

      let patientPhone = "";
      let clinicianId = "";
      let sender = "";

      if (patient?.auth?.phone) {
        sender = "patient";
        patientPhone = patient.auth.phone;
        clinicianId = String(body.clinicianId || "").trim();
        if (!clinicianId && body.threadId) {
          const threadId = String(body.threadId);
          const match = Object.values(store.clinicians || {}).find((item) =>
            threadId.endsWith(`-${item.id}`),
          );
          if (match) clinicianId = match.id;
        }
        if (!clinicianId) {
          send(res, 400, { error: "Choose a doctor for this message." });
          return;
        }
        if (!canPatientMessageClinician(patientPhone, clinicianId) && !findClinicianById(clinicianId)) {
          send(res, 404, { error: "Doctor not found." });
          return;
        }
        const doctor = findClinicianById(clinicianId);
        if (!doctor || doctor.role !== "doctor") {
          send(res, 404, { error: "Doctor not found." });
          return;
        }
      } else if (clinicianActor) {
        sender = "clinician";
        clinicianId = clinicianActor.id;
        patientPhone = normalizePhone(body.patientPhone);
        if (!patientPhone && body.threadId) {
          const threadId = String(body.threadId);
          const suffix = `-${clinicianId}`;
          if (threadId.startsWith("th-") && threadId.endsWith(suffix)) {
            patientPhone = threadId.slice(3, threadId.length - suffix.length);
          }
        }
        if (!patientPhone) {
          send(res, 400, { error: "Choose a patient for this message." });
          return;
        }
        const allowed =
          activeCareLink(clinicianId, patientPhone) ||
          messagesForThread(threadIdFor(patientPhone, clinicianId)).length > 0 ||
          walletByPhone(patientPhone)?.appointment?.clinicianId === clinicianId;
        if (!allowed) {
          send(res, 403, {
            error: "Link this patient with a consent code, or wait for them to message you first.",
          });
          return;
        }
      } else {
        send(res, 401, { error: "Sign in required." });
        return;
      }

      ensureMessages();
      const threadId = threadIdFor(patientPhone, clinicianId);
      const message = {
        id: randomUUID(),
        threadId,
        clinicianId,
        patientPhone,
        sender,
        body: text,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      store.messages.push(message);
      persist();
      const viewer = sender === "patient" ? "patient" : "clinician";
      send(res, 201, {
        message,
        thread: buildThreadSummary(patientPhone, clinicianId, viewer),
      });
      return;
    }

    if (method === "GET" && path === "/v1/ledger") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(res, 200, ledgerFor(wallet));
      return;
    }

    if (method === "GET" && path === "/v1/ops") {
      send(res, 200, {
        wallets: Object.keys(store.wallets || {}).length,
        clinicians: Object.keys(store.clinicians || {}).length,
        careLinks: (store.careLinks || []).filter((item) => item.status === "active").length,
        providers: Object.keys(store.clinicians || {}),
      });
      return;
    }

    if (method === "GET" && path.startsWith("/fhir/Patient")) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(res, 200, fhirPatient(wallet));
      return;
    }

    if (method === "GET" && path === "/fhir/Encounter") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(
        res,
        200,
        fhirBundle(
          (wallet.records || [])
            .filter((item) => item.kind === "visit")
            .map((item) => fhirFromRecord(wallet, item)),
        ),
      );
      return;
    }

    if (method === "GET" && path === "/fhir/MedicationRequest") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(
        res,
        200,
        fhirBundle(
          (wallet.records || [])
            .filter((item) => item.kind === "prescription")
            .map((item) => fhirFromRecord(wallet, item)),
        ),
      );
      return;
    }

    if (method === "GET" && path === "/fhir/Observation") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(
        res,
        200,
        fhirBundle(
          (wallet.records || [])
            .filter((item) => item.kind === "lab")
            .map((item) => fhirFromRecord(wallet, item)),
        ),
      );
      return;
    }

    if (method === "POST" && path === "/v1/auth/provider/register") {
      const body = await readBody(req);
      const username = String(body.username || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();
      const fullName = String(body.fullName || "").trim();
      const title = String(body.title || "Dr.").trim() || "Dr.";
      const specialty = String(body.specialty || "").trim();
      const licenseNumber = String(body.licenseNumber || "").trim().toUpperCase();
      const facility = String(body.facility || "").trim();
      const city = String(body.city || "").trim();
      const phone = normalizePhone(body.phone);
      const email = String(body.email || "").trim().toLowerCase();
      const yearsExperience = Number(body.yearsExperience || 0);
      const languages = Array.isArray(body.languages)
        ? body.languages.map((item) => String(item).trim()).filter(Boolean)
        : String(body.languages || "")
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
      const bio = String(body.bio || "").trim();
      const role = String(body.role || "doctor").trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        send(res, 400, {
          error:
            "Choose a username with 3 to 32 letters, numbers, dots or underscores. No spaces or @.",
        });
        return;
      }
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return;
      }
      if (specialty.length < 2) {
        send(res, 400, { error: "Select your specialty." });
        return;
      }
      if (licenseNumber.length < 4) {
        send(res, 400, { error: "Enter a valid license number." });
        return;
      }
      if (facility.length < 2) {
        send(res, 400, { error: "Enter your facility or hospital." });
        return;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return;
      }
      if (phone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number, for example 677000100." });
        return;
      }
      if (!/^\d{6}$/.test(pin)) {
        send(res, 400, { error: "Choose a 6-digit PIN." });
        return;
      }
      if (!["doctor", "pharmacist", "lab", "admin"].includes(role)) {
        send(res, 400, { error: "Unsupported clinician role." });
        return;
      }
      if (store.clinicians[username]) {
        send(res, 409, { error: "That username is already registered. Sign in instead." });
        return;
      }
      const duplicateLicense = Object.values(store.clinicians).find(
        (item) => item.licenseNumber && item.licenseNumber === licenseNumber,
      );
      if (duplicateLicense) {
        send(res, 409, { error: "That license number is already on Samba Health." });
        return;
      }
      const token = randomUUID();
      const clinician = {
        id: `clin-${username}`,
        username,
        pinHash: hashPin(pin),
        token,
        fullName,
        title,
        role,
        specialty,
        licenseNumber,
        facility,
        city,
        phone,
        email,
        yearsExperience: Number.isFinite(yearsExperience) ? yearsExperience : 0,
        languages,
        bio,
        photoUrl: "",
        createdAt: new Date().toISOString(),
      };
      store.clinicians[username] = clinician;
      persist();
      send(res, 201, {
        token,
        name: clinician.fullName,
        role: clinician.role,
        facility: clinician.facility,
        profile: clinicianPublic(clinician),
      });
      return;
    }

    if (method === "POST" && path === "/v1/auth/provider") {
      const body = await readBody(req);
      const key = String(body.username || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();
      const found = store.clinicians[key];
      if (!found || found.pinHash !== hashPin(pin)) {
        send(res, 401, { error: "Incorrect username or PIN." });
        return;
      }
      found.token = randomUUID();
      persist();
      send(res, 200, {
        token: found.token,
        name: found.fullName,
        role: found.role,
        facility: found.facility,
        profile: clinicianPublic(found),
      });
      return;
    }

    if (method === "GET" && path === "/v1/provider/me") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      send(res, 200, {
        profile: clinicianPublic(clinician),
        careLinks: linksForClinician(clinician.id).length,
      });
      return;
    }

    if (method === "PUT" && path === "/v1/provider/profile") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const body = await readBody(req);
      const fullName = pickText(body.fullName, clinician.fullName).trim();
      const title = pickText(body.title, clinician.title).trim();
      const specialty = pickText(body.specialty, clinician.specialty).trim();
      const facility = pickText(body.facility, clinician.facility).trim();
      const city = pickText(body.city, clinician.city).trim();
      const phone = normalizePhone(body.phone != null ? body.phone : clinician.phone);
      const email = pickText(body.email, clinician.email).trim().toLowerCase();
      const licenseNumber = pickText(body.licenseNumber, clinician.licenseNumber).trim();
      const bio = pickText(body.bio, clinician.bio).trim();
      const yearsExperience = Number(
        body.yearsExperience != null ? body.yearsExperience : clinician.yearsExperience || 0,
      );
      const languages =
        body.languages != null ? splitList(body.languages) : clinician.languages || [];
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return;
      }
      if (specialty.length < 2) {
        send(res, 400, { error: "Enter your specialty." });
        return;
      }
      if (facility.length < 2) {
        send(res, 400, { error: "Enter your facility." });
        return;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return;
      }
      if (phone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number." });
        return;
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        send(res, 400, { error: "Enter a valid email address." });
        return;
      }
      let photoUrl = clinician.photoUrl || "";
      if (body.photoBase64) {
        const saved = saveAvatarFile("clinician", clinician.username || clinician.id, body.photoBase64);
        if (!saved.ok) {
          send(res, 400, { error: saved.error });
          return;
        }
        photoUrl = saved.photoUrl;
      } else if (body.clearPhoto === true) {
        photoUrl = "";
      }
      clinician.fullName = fullName;
      clinician.title = title;
      clinician.specialty = specialty;
      clinician.facility = facility;
      clinician.city = city;
      clinician.phone = phone;
      clinician.email = email;
      clinician.licenseNumber = licenseNumber;
      clinician.bio = bio;
      clinician.yearsExperience = Number.isFinite(yearsExperience) ? yearsExperience : 0;
      clinician.languages = languages;
      clinician.photoUrl = photoUrl;
      persist();
      send(res, 200, {
        ok: true,
        name: clinician.fullName,
        role: clinician.role,
        facility: clinician.facility,
        profile: clinicianPublic(clinician),
      });
      return;
    }

    if (method === "GET" && path === "/v1/care/patients") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const patients = linksForClinician(clinician.id)
        .filter((item) => item.status === "active")
        .map((link) => {
          const wallet = walletByPhone(link.patientPhone);
          return {
            linkId: link.id,
            relationship: link.relationship,
            linkedAt: link.linkedAt,
            shareCode: link.shareCode,
            patientPhone: link.patientPhone,
            sambaId: wallet?.patient?.sambaId || "",
            fullName: wallet?.patient?.fullName || "Unknown patient",
            phone: wallet?.patient?.phone || `+237 ${link.patientPhone}`,
            city: wallet?.patient?.city || "",
            bloodType: wallet?.patient?.bloodType || "",
          };
        });
      send(res, 200, { patients, clinician: clinicianPublic(clinician) });
      return;
    }

    if (method === "POST" && path === "/v1/care/link") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can open a care relationship." });
        return;
      }
      const body = await readBody(req);
      let phone = normalizePhone(body.patientPhone || body.phone);
      const shareCode = String(body.shareCode || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "");
      const relationship = String(body.relationship || "attending").trim().toLowerCase();
      const notes = String(body.notes || "").trim();
      const allowed = new Set(["attending", "consultant", "followup", "referring"]);
      if (!shareCode) {
        send(res, 400, { error: "Patient share code is required." });
        return;
      }
      if (!allowed.has(relationship)) {
        send(res, 400, { error: "Choose attending, consultant, followup or referring." });
        return;
      }

      let wallet = phone ? walletByPhone(phone) : null;
      let grant = null;
      if (wallet) {
        grant = (wallet.consents || []).find(
          (item) =>
            String(item.shareCode || "").toUpperCase().replace(/\s+/g, "") === shareCode &&
            item.status === "active",
        );
      }
      // Share code alone can resolve the patient wallet.
      if (!grant) {
        for (const [walletPhone, candidate] of Object.entries(store.wallets || {})) {
          const found = (candidate.consents || []).find(
            (item) =>
              String(item.shareCode || "").toUpperCase().replace(/\s+/g, "") === shareCode &&
              item.status === "active",
          );
          if (found) {
            wallet = candidate;
            grant = found;
            phone = walletPhone;
            break;
          }
        }
      }
      if (!wallet?.patient) {
        send(res, 404, {
          error: "No patient wallet matches that share code. Ask the patient to open Access and generate a code.",
        });
        return;
      }
      if (!grant) {
        send(res, 403, {
          error: "Share code not found or inactive. Ask the patient to tap Share with doctor again.",
        });
        return;
      }
      const role = String(grant.role || "").toLowerCase();
      if (!role.includes("doctor") && !role.includes("clinician") && clinician.role === "doctor") {
        send(res, 403, {
          error: "That code is not a Doctor access grant. Ask the patient to choose role Doctor.",
        });
        return;
      }
      if (new Date(grant.expiresAt).getTime() < Date.now()) {
        send(res, 403, { error: "That consent code has expired. Ask the patient to renew Access." });
        return;
      }
      const existing = activeCareLink(clinician.id, phone);
      if (existing) {
        existing.relationship = relationship;
        existing.shareCode = shareCode;
        existing.notes = notes;
        existing.linkedAt = new Date().toISOString();
        persist();
        send(res, 200, { link: existing, patient: wallet.patient });
        return;
      }
      const link = {
        id: randomUUID(),
        clinicianId: clinician.id,
        clinicianName: clinician.fullName,
        patientPhone: phone,
        patientSambaId: wallet.patient.sambaId,
        relationship,
        status: "active",
        shareCode,
        notes,
        linkedAt: new Date().toISOString(),
      };
      store.careLinks.unshift(link);
      addLog(wallet, clinician.fullName, `Care relationship opened (${relationship})`);
      persist();
      send(res, 201, { link, patient: wallet.patient });
      return;
    }

    if (method === "POST" && path.match(/^\/v1\/care\/link\/[^/]+\/end$/)) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const linkId = path.split("/")[4];
      const link = (store.careLinks || []).find((item) => item.id === linkId);
      if (!link || link.clinicianId !== clinician.id) {
        send(res, 404, { error: "Care relationship not found." });
        return;
      }
      link.status = "ended";
      link.endedAt = new Date().toISOString();
      const wallet = walletByPhone(link.patientPhone);
      if (wallet) addLog(wallet, clinician.fullName, "Care relationship ended");
      persist();
      send(res, 200, { link });
      return;
    }

    if (method === "GET" && path === "/v1/provider/patient") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const phone = normalizePhone(url.searchParams.get("phone"));
      if (!phone) {
        send(res, 400, { error: "Phone is required." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      send(res, 200, { ...walletPayload(wallet), careLink: link || null });
      return;
    }

    if (method === "POST" && path === "/v1/care/certify") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can certify sensitive clinical fields." });
        return;
      }
      const body = await readBody(req);
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      const patient = normalizePatientRecord(wallet.patient);
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      const updates = [];
      if (body.bloodType != null && String(body.bloodType).trim() !== "") {
        const bloodType = String(body.bloodType).trim();
        if (!allowedBlood.has(bloodType)) {
          send(res, 400, { error: "Enter a valid blood group." });
          return;
        }
        patient.bloodType = bloodType;
        patient.certifications.bloodType = certificationStamp(clinician, bloodType);
        updates.push(`blood group ${bloodType}`);
      }
      if (body.heightCm != null && String(body.heightCm).trim() !== "") {
        const height = Number(body.heightCm);
        if (!Number.isFinite(height) || height < 40 || height > 250) {
          send(res, 400, { error: "Height must be between 40 and 250 cm." });
          return;
        }
        patient.heightCm = Math.round(height * 10) / 10;
        const value = formatVitalValue(patient.heightCm);
        patient.certifications.heightCm = certificationStamp(clinician, value);
        updates.push(`height ${value} cm`);
      }
      if (body.weightKg != null && String(body.weightKg).trim() !== "") {
        const weight = Number(body.weightKg);
        if (!Number.isFinite(weight) || weight < 2 || weight > 400) {
          send(res, 400, { error: "Weight must be between 2 and 400 kg." });
          return;
        }
        patient.weightKg = Math.round(weight * 10) / 10;
        const value = formatVitalValue(patient.weightKg);
        patient.certifications.weightKg = certificationStamp(clinician, value);
        updates.push(`weight ${value} kg`);
      }
      if (updates.length === 0) {
        send(res, 400, {
          error: "Provide blood group, height or weight to certify.",
        });
        return;
      }
      wallet.patient = patient;
      addLog(wallet, clinician.fullName, `Certified ${updates.join(", ")}`);
      persist();
      send(res, 200, {
        ok: true,
        patient: wallet.patient,
        ...walletPayload(wallet),
      });
      return;
    }

    if (method === "POST" && path === "/v1/auth/register") {
      const body = await readBody(req);
      const fullName = String(body.fullName || "").trim();
      const phone = normalizePhone(body.phone);
      const pin = String(body.pin || "").trim();
      const city = String(body.city || "").trim();
      const birthDate = String(body.birthDate || "").trim();
      const bloodType = String(body.bloodType || "").trim();
      const sex = String(body.sex || "unspecified").trim() || "unspecified";
      const emergencyContactName = String(body.emergencyContactName || "").trim();
      const emergencyContactPhone = String(body.emergencyContactPhone || "").trim();
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      if (
        fullName.length < 3 ||
        phone.length < 8 ||
        !/^\d{6}$/.test(pin) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
        city.length < 2 ||
        !allowedBlood.has(bloodType)
      ) {
        send(res, 400, {
          error: "Full name, phone, date of birth, city, blood group and a 6-digit PIN are required.",
        });
        return;
      }
      const existing = walletByPhone(phone);
      if (existing?.auth?.pinHash) {
        send(res, 409, {
          error: "This phone already has a wallet. Sign in with your PIN.",
        });
        return;
      }
      const token = randomUUID();
      const wallet = ensureWallet(phone);
      wallet.patient = {
        sambaId: wallet.patient?.sambaId || newSambaId(),
        fullName,
        phone: `+237 ${phone}`,
        birthDate: birthDate,
        city,
        bloodType,
        heightCm: null,
        weightKg: null,
        sex,
        allergies: Array.isArray(body.allergies)
          ? body.allergies.map((item) => String(item).trim()).filter(Boolean)
          : [],
        conditions: Array.isArray(body.conditions)
          ? body.conditions.map((item) => String(item).trim()).filter(Boolean)
          : [],
        emergencyContactName,
        emergencyContactPhone,
        photoUrl: "",
        certifications: {},
      };
      wallet.auth = {
        phone,
        pinHash: hashPin(pin),
        token,
      };
      if (!wallet.appointment) wallet.appointment = emptyAppointment();
      if (!Array.isArray(wallet.records)) wallet.records = [];
      if (!Array.isArray(wallet.consents)) wallet.consents = [];
      if (!Array.isArray(wallet.logs)) wallet.logs = [];
      addLog(wallet, fullName, "Patient wallet created");
      persist();
      send(res, 201, { token, patient: wallet.patient, ...walletPayload(wallet) });
      return;
    }

    if (method === "POST" && path === "/v1/auth/patient") {
      const body = await readBody(req);
      const phone = normalizePhone(body.phone);
      const pin = String(body.pin || "").trim();
      const wallet = walletByPhone(phone);
      if (!wallet?.auth?.pinHash || !wallet.patient) {
        send(res, 404, { error: "No wallet found. Create one first." });
        return;
      }
      if (wallet.auth.phone !== phone || wallet.auth.pinHash !== hashPin(pin)) {
        send(res, 401, { error: "Incorrect phone or PIN." });
        return;
      }
      wallet.auth.token = randomUUID();
      persist();
      send(res, 200, {
        token: wallet.auth.token,
        patient: wallet.patient,
        ...walletPayload(wallet),
      });
      return;
    }

    if (method === "PUT" && path === "/v1/patient/profile") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      const body = await readBody(req);
      const fullName = pickText(body.fullName, wallet.patient.fullName).trim();
      const city = pickText(body.city, wallet.patient.city).trim();
      const birthDate = pickText(body.birthDate, wallet.patient.birthDate).trim();
      const bloodType = pickText(body.bloodType, wallet.patient.bloodType).trim();
      const sex = pickText(body.sex, wallet.patient.sex || "unspecified").trim() || "unspecified";
      const emergencyContactName = pickText(
        body.emergencyContactName,
        wallet.patient.emergencyContactName,
      ).trim();
      const emergencyContactPhone = pickText(
        body.emergencyContactPhone,
        wallet.patient.emergencyContactPhone,
      ).trim();
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        send(res, 400, { error: "Enter a valid date of birth." });
        return;
      }
      if (!allowedBlood.has(bloodType)) {
        send(res, 400, { error: "Select a valid blood group." });
        return;
      }
      let photoUrl = wallet.patient.photoUrl || "";
      if (body.photoBase64) {
        const saved = saveAvatarFile("patient", wallet.auth?.phone || wallet.patient.sambaId, body.photoBase64);
        if (!saved.ok) {
          send(res, 400, { error: saved.error });
          return;
        }
        photoUrl = saved.photoUrl;
      } else if (body.clearPhoto === true) {
        photoUrl = "";
      }
      wallet.patient = {
        ...wallet.patient,
        fullName,
        city,
        birthDate,
        bloodType,
        sex,
        allergies: body.allergies != null ? splitList(body.allergies) : wallet.patient.allergies || [],
        conditions:
          body.conditions != null ? splitList(body.conditions) : wallet.patient.conditions || [],
        emergencyContactName,
        emergencyContactPhone,
        photoUrl,
      };
      addLog(wallet, fullName, "Patient profile updated");
      persist();
      send(res, 200, { patient: wallet.patient, ...walletPayload(wallet) });
      return;
    }

    if (method === "POST" && path === "/v1/consents") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const now = new Date();
      const days = Number(body.days || 7);
      const token = String(body.providerName || "PROV").replaceAll(" ", "").toUpperCase();
      const prefix = (token.slice(0, 4) || "CARE").replace(/[^A-Z0-9]/g, "X");
      const suffix = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
      const grant = {
        id: randomUUID(),
        providerName: body.providerName || "Provider",
        role: body.role || "Doctor",
        status: "active",
        scope: body.scope || "Record",
        grantedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + days * 86400000).toISOString(),
        shareCode: `SH-${prefix}-${suffix}`,
      };
      if (!Array.isArray(wallet.consents)) wallet.consents = [];
      wallet.consents.unshift(grant);
      addLog(wallet, grant.providerName, `Consent granted (${days} days)`);
      persist();
      send(res, 201, grant);
      return;
    }

    const revoke = path.match(/^\/v1\/consents\/([^/]+)\/revoke$/);
    if (method === "POST" && revoke) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const grant = (wallet.consents || []).find((item) => item.id === revoke[1]);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return;
      }
      grant.status = "revoked";
      addLog(wallet, grant.providerName, "Consent revoked");
      persist();
      send(res, 200, grant);
      return;
    }

    const renew = path.match(/^\/v1\/consents\/([^/]+)\/renew$/);
    if (method === "POST" && renew) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const grant = (wallet.consents || []).find((item) => item.id === renew[1]);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return;
      }
      const now = new Date();
      grant.status = "active";
      grant.grantedAt = now.toISOString();
      grant.expiresAt = new Date(now.getTime() + 90 * 86400000).toISOString();
      addLog(wallet, grant.providerName, "Consent renewed for 90 days");
      persist();
      send(res, 200, grant);
      return;
    }

    const pharmacyDispense = path.match(/^\/v1\/pharmacy\/([^/]+)\/dispense$/);
    if (method === "POST" && pharmacyDispense) {
      const code = decodeURIComponent(pharmacyDispense[1]).toUpperCase();
      const found = findGrant(code, "Pharmacist");
      if (!found) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return;
      }
      const { wallet, grant } = found;
      const prescription = (wallet.records || []).find((item) => item.kind === "prescription");
      if (!prescription) {
        send(res, 404, { error: "No prescription in the wallet." });
        return;
      }
      prescription.details = { ...prescription.details, Status: "Dispensed" };
      prescription.subtitle = `${prescription.subtitle} (dispensed)`;
      addLog(wallet, grant.providerName, `Dispensed ${prescription.title}`);
      persist();
      send(res, 200, { patient: wallet.patient, prescription, grant });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/pharmacy/")) {
      const code = decodeURIComponent(path.slice("/v1/pharmacy/".length)).toUpperCase();
      const found = findGrant(code, "Pharmacist");
      if (!found) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return;
      }
      const { wallet, grant } = found;
      const prescription = (wallet.records || []).find((item) => item.kind === "prescription");
      addLog(wallet, grant.providerName, "Read prescription");
      persist();
      send(res, 200, { patient: wallet.patient, prescription, grant });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/lab/")) {
      const code = decodeURIComponent(path.slice("/v1/lab/".length)).toUpperCase();
      const found = findGrant(code, "Laboratory");
      if (!found) {
        for (const wallet of allWallets()) {
          const known = (wallet.consents || []).find(
            (item) => item.shareCode === code && item.role === "Laboratory",
          );
          if (known && known.status !== "active") {
            send(res, 403, { error: "Consent expired. Ask the patient to renew access." });
            return;
          }
        }
        send(res, 403, { error: "Invalid code or outside laboratory scope." });
        return;
      }
      const { wallet, grant } = found;
      addLog(wallet, grant.providerName, "Opened lab request");
      persist();
      send(res, 200, {
        patient: wallet.patient,
        grant,
        request: {
          title: "Renal panel follow-up",
          reason: "Hypertension treatment monitoring",
        },
      });
      return;
    }

    if (method === "POST" && path === "/v1/labs") {
      const body = await readBody(req);
      const code = String(body.code || "").trim().toUpperCase();
      const found = findGrant(code, "Laboratory");
      if (!found) {
        send(res, 403, { error: "Consent required before a result can be posted." });
        return;
      }
      const { wallet, grant } = found;
      const details = body.details && typeof body.details === "object" ? body.details : {};
      const summary = String(body.summary || "").trim() || "Laboratory report uploaded.";
      const event = {
        id: randomUUID(),
        kind: "lab",
        title: String(body.title || "Laboratory report"),
        subtitle: String(body.subtitle || "Posted by laboratory"),
        facility: body.facility || grant.providerName,
        actor: body.actor || grant.providerName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash({ summary, details, actor: grant.providerName }),
        details,
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, `Uploaded ${event.title}`);
      persist();
      send(res, 201, event);
      return;
    }

    if (method === "POST" && path === "/v1/visits") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const body = await readBody(req);
      const summary = String(body.summary || "").trim();
      const phone = normalizePhone(body.phone || body.patientPhone);
      if (!summary) {
        send(res, 400, { error: "Summary is required." });
        return;
      }
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before posting a visit note." });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      const event = {
        id: randomUUID(),
        kind: "visit",
        title: "Consultation note",
        subtitle: link?.relationship ? `${link.relationship} clinician` : "Clinician update",
        facility: body.facility || clinician.facility || "Clinic",
        actor: body.actor || clinician.fullName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash(summary),
        details: {
          Source: "Provider portal",
          Clinician: clinician.fullName,
          Specialty: clinician.specialty || "",
          Relationship: link?.relationship || "admin",
        },
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, "Uploaded visit summary");
      persist();
      send(res, 201, event);
      return;
    }

    if (method === "POST" && path === "/v1/companion") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      send(res, 200, { reply: explain(wallet, body.prompt, body.context) });
      return;
    }

    if (method === "GET" && path === "/provider") {
      res.writeHead(302, { Location: "/provider/" });
      res.end();
      return;
    }

    if (method === "GET" && path.startsWith("/provider/")) {
      if (serveProvider(req, res, path)) return;
    }

    if (method === "GET" && serveWeb(req, res, path)) {
      return;
    }

    send(res, 404, { error: "Not found." });
  } catch {
    send(res, 400, { error: "Bad request." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  const webReady = existsSync(WEB_ROOT);
  const webMain = existsSync(join(WEB_ROOT, "main.dart.js"));
  const providerReady = existsSync(PROVIDER_WEB_ROOT);
  process.stdout.write(`Samba Health API on http://0.0.0.0:${PORT}\n`);
  process.stdout.write(`Store: ${STORE_PATH}\n`);
  process.stdout.write(`SEED_DEMO=${SEED_DEMO}\n`);
  process.stdout.write(`Wallets: ${Object.keys(store.wallets || {}).length}\n`);
  process.stdout.write(
    webReady && webMain
      ? `Patient web app served from ${WEB_ROOT} (main.dart.js present)\n`
      : `Patient web build incomplete at ${WEB_ROOT}. main.dart.js missing. Redeploy the Dockerfile build.\n`,
  );
  process.stdout.write(
    providerReady
      ? `Provider portal served from ${PROVIDER_WEB_ROOT} at /provider\n`
      : `Provider portal build missing. Build apps/provider-web or deploy with the Dockerfile.\n`,
  );
});
