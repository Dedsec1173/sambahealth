import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const STORE_PATH = join(__dirname, "store.json");
const WEB_ROOT = process.env.SAMBA_WEB_ROOT
  ? process.env.SAMBA_WEB_ROOT
  : join(__dirname, "..", "apps", "patient", "build", "web");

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

const seed = {
  patient: {
    sambaId: "SH-CM-2026-004821",
    fullName: "Amina Fouda",
    phone: "+237 6 77 12 44 08",
    birthDate: "1992-03-18",
    city: "Douala",
    bloodType: "O+",
    allergies: ["Penicillin"],
    conditions: ["Hypertension"],
  },
  appointment: {
    id: "rdv-1",
    facility: "Deido Health Centre",
    clinician: "Dr. Samuel Nkomo",
    when: "2026-08-26T09:30:00",
    reason: "Blood pressure follow-up",
  },
  records: [
    {
      id: "v-1",
      kind: "visit",
      title: "Follow-up consultation",
      subtitle: "Hypertension",
      facility: "Deido Health Centre",
      actor: "Dr. Samuel Nkomo",
      date: "2026-08-12T10:15:00",
      summary:
        "Blood pressure 148/92. Continue amlodipine. Reduce salt and return in 14 days.",
      hash: "0x8f3a…c21b",
      details: {
        Reason: "HTN follow-up",
        "Blood pressure": "148/92 mmHg",
        Weight: "71 kg",
        Plan: "Continue amlodipine 5 mg",
      },
    },
    {
      id: "p-1",
      kind: "prescription",
      title: "Amlodipine 5 mg",
      subtitle: "1 tablet in the morning, 30 days",
      facility: "Deido Health Centre",
      actor: "Dr. Samuel Nkomo",
      date: "2026-08-12T10:40:00",
      summary: "Antihypertensive. Take every morning, with or without food.",
      hash: "0x91c2…aa04",
      details: { Dose: "5 mg once daily", Duration: "30 days", Status: "To dispense" },
    },
    {
      id: "l-1",
      kind: "lab",
      title: "Renal panel and electrolytes",
      subtitle: "Creatinine within range",
      facility: "Bonanjo Laboratory",
      actor: "Bonanjo Lab",
      date: "2026-08-13T08:20:00",
      summary: "Creatinine and potassium are within expected values.",
      hash: "0xb77e…19d0",
      details: { Creatinine: "78 umol/L", Potassium: "4.1 mmol/L", Sodium: "139 mmol/L" },
    },
    {
      id: "vx-1",
      kind: "vaccine",
      title: "Tetanus toxoid booster",
      subtitle: "Booster dose",
      facility: "Deido Health Centre",
      actor: "Nurse Grace Ewane",
      date: "2026-05-09T14:00:00",
      summary: "Booster given with no incident. Next dose per national schedule.",
      hash: "0x22d1…f80a",
      details: { Antigen: "Tetanus toxoid", Site: "Left arm" },
    },
  ],
  consents: [
    {
      id: "c-1",
      providerName: "Dr. Samuel Nkomo",
      role: "Doctor",
      status: "active",
      scope: "Record, prescriptions, labs",
      grantedAt: "2026-08-12T09:50:00",
      expiresAt: "2026-11-12T00:00:00",
      shareCode: "SH-GRANT-NKOM",
    },
    {
      id: "c-2",
      providerName: "Deido Pharmacy",
      role: "Pharmacist",
      status: "active",
      scope: "Current prescriptions",
      grantedAt: "2026-08-12T16:05:00",
      expiresAt: "2026-09-12T00:00:00",
      shareCode: "SH-GRANT-DEID",
    },
    {
      id: "c-3",
      providerName: "Bonanjo Laboratory",
      role: "Laboratory",
      status: "expired",
      scope: "Lab requests",
      grantedAt: "2026-07-02T00:00:00",
      expiresAt: "2026-08-02T00:00:00",
      shareCode: "SH-GRANT-BONA",
    },
  ],
  logs: [
    {
      id: "l-1",
      actor: "Dr. Samuel Nkomo",
      action: "Read visit summary",
      at: "2026-08-12T10:16:00",
      pending: false,
    },
    {
      id: "l-2",
      actor: "Deido Pharmacy",
      action: "Read Amlodipine prescription",
      at: "2026-08-12T16:12:00",
      pending: false,
    },
  ],
};

const store = loadStore();

const providers = {
  nkomo: { name: "Dr. Samuel Nkomo", role: "doctor", facility: "Deido Health Centre", pin: "123456" },
  deido: { name: "Deido Pharmacy", role: "pharmacist", facility: "Deido Pharmacy", pin: "123456" },
  bonanjo: { name: "Bonanjo Laboratory", role: "lab", facility: "Bonanjo Laboratory", pin: "123456" },
  admin: { name: "Awa Mengue", role: "admin", facility: "Samba Health", pin: "123456" },
};

function loadStore() {
  if (!existsSync(STORE_PATH)) {
    return structuredClone(seed);
  }
  try {
    return { ...structuredClone(seed), ...JSON.parse(readFileSync(STORE_PATH, "utf8")) };
  } catch {
    return structuredClone(seed);
  }
}

function persist() {
  writeFileSync(
    STORE_PATH,
    JSON.stringify(
      {
        patient: store.patient,
        appointment: store.appointment,
        records: store.records,
        consents: store.consents,
        logs: store.logs,
      },
      null,
      2,
    ),
  );
}

function integrityHash(payload) {
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  return `0x${digest.slice(0, 4)}…${digest.slice(-4)}`;
}

function addLog(actor, action) {
  store.logs.unshift({
    id: randomUUID(),
    actor,
    action,
    at: new Date().toISOString(),
    pending: false,
  });
}

function explain(prompt, contextText) {
  const q = String(prompt || "").toLowerCase();
  const extra = String(contextText || "").trim();
  const latestLab = store.records.find((item) => item.kind === "lab");
  const latestVisit = store.records.find((item) => item.kind === "visit");
  const latestRx = store.records.find((item) => item.kind === "prescription");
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

function wallet() {
  return {
    patient: store.patient,
    appointment: store.appointment,
    records: store.records,
    consents: store.consents,
    logs: store.logs,
  };
}

function ledger() {
  return {
    network: "permissioned-demo",
    note: "Clinical data stays off-chain. Only integrity hashes are recorded.",
    entries: store.records.map((item) => ({
      id: item.id,
      kind: item.kind,
      date: item.date,
      actor: item.actor,
      hash: item.hash,
    })),
  };
}

function fhirPatient() {
  const p = store.patient;
  return {
    resourceType: "Patient",
    id: p.sambaId,
    identifier: [{ system: "https://samba.health/id", value: p.sambaId }],
    name: [{ text: p.fullName }],
    telecom: [{ system: "phone", value: p.phone }],
    gender: "female",
    birthDate: p.birthDate,
    address: [{ city: p.city, country: "CM" }],
  };
}

function fhirBundle(resourceType, items) {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total: items.length,
    entry: items.map((resource) => ({ resource })),
  };
}

function fhirFromRecord(item) {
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
      subject: { reference: `Patient/${store.patient.sambaId}` },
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
      subject: { reference: `Patient/${store.patient.sambaId}` },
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
      subject: { reference: `Patient/${store.patient.sambaId}` },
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
    patient: { reference: `Patient/${store.patient.sambaId}` },
    occurrenceDateTime: item.date,
    identifier: [integrity],
  };
}

function findGrant(code, role) {
  return store.consents.find(
    (item) =>
      item.shareCode === code &&
      item.role === role &&
      item.status === "active",
  );
}

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(data);
}

function safeWebPath(urlPath) {
  const cleaned = decodeURIComponent(urlPath.split("?")[0] || "/");
  const relative = cleaned === "/" ? "index.html" : cleaned.replace(/^\/+/, "");
  const full = normalize(join(WEB_ROOT, relative));
  if (!full.startsWith(normalize(WEB_ROOT))) return null;
  return full;
}

function serveWeb(req, res, urlPath) {
  if (!existsSync(WEB_ROOT)) return false;
  let filePath = safeWebPath(urlPath);
  if (!filePath) return false;

  if (!existsSync(filePath) || (existsSync(filePath) && statSync(filePath).isDirectory())) {
    // SPA fallback for Flutter routes
    filePath = join(WEB_ROOT, "index.html");
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return false;

  const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": filePath.endsWith("index.html")
      ? "no-cache"
      : "public, max-age=3600",
  });
  createReadStream(filePath).pipe(res);
  return true;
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
    send(res, 204, {});
    return;
  }

  try {
    if (method === "GET" && path === "/health") {
      send(res, 200, { ok: true, service: "samba-health-api" });
      return;
    }

    if (method === "GET" && path === "/v1/wallet") {
      send(res, 200, wallet());
      return;
    }

    if (method === "GET" && path === "/v1/ledger") {
      send(res, 200, ledger());
      return;
    }

    if (method === "GET" && path === "/v1/ops") {
      send(res, 200, { ...wallet(), ledger: ledger(), providers: Object.keys(providers) });
      return;
    }

    if (method === "GET" && (path === "/fhir/Patient" || path === `/fhir/Patient/${store.patient.sambaId}`)) {
      send(res, 200, fhirPatient());
      return;
    }

    if (method === "GET" && path === "/fhir/Encounter") {
      send(
        res,
        200,
        fhirBundle(
          "Encounter",
          store.records.filter((item) => item.kind === "visit").map(fhirFromRecord),
        ),
      );
      return;
    }

    if (method === "GET" && path === "/fhir/MedicationRequest") {
      send(
        res,
        200,
        fhirBundle(
          "MedicationRequest",
          store.records.filter((item) => item.kind === "prescription").map(fhirFromRecord),
        ),
      );
      return;
    }

    if (method === "GET" && path === "/fhir/Observation") {
      send(
        res,
        200,
        fhirBundle(
          "Observation",
          store.records.filter((item) => item.kind === "lab").map(fhirFromRecord),
        ),
      );
      return;
    }

    if (method === "POST" && path === "/v1/auth/provider") {
      const body = await readBody(req);
      const key = String(body.username || "").trim().toLowerCase();
      const found = providers[key];
      if (!found || found.pin !== String(body.pin || "")) {
        send(res, 401, { error: "Incorrect username or PIN." });
        return;
      }
      send(res, 200, { name: found.name, role: found.role, facility: found.facility });
      return;
    }

    if (method === "POST" && path === "/v1/auth/patient") {
      send(res, 200, { patient: store.patient, token: "demo-patient" });
      return;
    }

    if (method === "POST" && path === "/v1/consents") {
      const body = await readBody(req);
      const now = new Date();
      const days = Number(body.days || 7);
      const token = String(body.providerName || "PROV").replaceAll(" ", "").toUpperCase();
      const prefix = token.slice(0, 4);
      const grant = {
        id: randomUUID(),
        providerName: body.providerName || "Provider",
        role: body.role || "Doctor",
        status: "active",
        scope: body.scope || "Record",
        grantedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + days * 86400000).toISOString(),
        shareCode: `SH-GRANT-${prefix}`,
      };
      store.consents.unshift(grant);
      addLog(grant.providerName, `Consent granted (${days} days)`);
      persist();
      send(res, 201, grant);
      return;
    }

    const revoke = path.match(/^\/v1\/consents\/([^/]+)\/revoke$/);
    if (method === "POST" && revoke) {
      const grant = store.consents.find((item) => item.id === revoke[1]);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return;
      }
      grant.status = "revoked";
      addLog(grant.providerName, "Consent revoked");
      persist();
      send(res, 200, grant);
      return;
    }

    const renew = path.match(/^\/v1\/consents\/([^/]+)\/renew$/);
    if (method === "POST" && renew) {
      const grant = store.consents.find((item) => item.id === renew[1]);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return;
      }
      const now = new Date();
      grant.status = "active";
      grant.grantedAt = now.toISOString();
      grant.expiresAt = new Date(now.getTime() + 90 * 86400000).toISOString();
      addLog(grant.providerName, "Consent renewed for 90 days");
      persist();
      send(res, 200, grant);
      return;
    }

    const pharmacyDispense = path.match(/^\/v1\/pharmacy\/([^/]+)\/dispense$/);
    if (method === "POST" && pharmacyDispense) {
      const code = decodeURIComponent(pharmacyDispense[1]).toUpperCase();
      const grant = findGrant(code, "Pharmacist");
      if (!grant) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return;
      }
      const prescription = store.records.find((item) => item.kind === "prescription");
      if (!prescription) {
        send(res, 404, { error: "No prescription in the wallet." });
        return;
      }
      prescription.details = { ...prescription.details, Status: "Dispensed" };
      prescription.subtitle = `${prescription.subtitle} (dispensed)`;
      addLog(grant.providerName, `Dispensed ${prescription.title}`);
      persist();
      send(res, 200, { patient: store.patient, prescription, grant });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/pharmacy/")) {
      const code = decodeURIComponent(path.slice("/v1/pharmacy/".length)).toUpperCase();
      const grant = findGrant(code, "Pharmacist");
      if (!grant) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return;
      }
      const prescription = store.records.find((item) => item.kind === "prescription");
      addLog(grant.providerName, "Read Amlodipine prescription");
      persist();
      send(res, 200, { patient: store.patient, prescription, grant });
      return;
    }

    if (method === "GET" && path.startsWith("/v1/lab/")) {
      const code = decodeURIComponent(path.slice("/v1/lab/".length)).toUpperCase();
      const grant = findGrant(code, "Laboratory");
      if (!grant) {
        const known = store.consents.find((item) => item.shareCode === code && item.role === "Laboratory");
        if (known && known.status !== "active") {
          send(res, 403, { error: "Consent expired. Ask the patient to renew access." });
          return;
        }
        send(res, 403, { error: "Invalid code or outside laboratory scope." });
        return;
      }
      addLog(grant.providerName, "Opened lab request");
      persist();
      send(res, 200, {
        patient: store.patient,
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
      const grant = findGrant(code, "Laboratory");
      if (!grant) {
        send(res, 403, { error: "Consent required before a result can be posted." });
        return;
      }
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
      store.records.unshift(event);
      addLog(event.actor, `Uploaded ${event.title}`);
      persist();
      send(res, 201, event);
      return;
    }

    if (method === "POST" && path === "/v1/visits") {
      const body = await readBody(req);
      const summary = String(body.summary || "").trim();
      if (!summary) {
        send(res, 400, { error: "Summary is required." });
        return;
      }
      const event = {
        id: randomUUID(),
        kind: "visit",
        title: "Consultation note",
        subtitle: "Clinician update",
        facility: body.facility || "Deido Health Centre",
        actor: body.actor || "Dr. Samuel Nkomo",
        date: new Date().toISOString(),
        summary,
        hash: integrityHash(summary),
        details: { Source: "Provider portal" },
      };
      store.records.unshift(event);
      addLog(event.actor, "Uploaded visit summary");
      persist();
      send(res, 201, event);
      return;
    }

    if (method === "POST" && path === "/v1/companion") {
      const body = await readBody(req);
      send(res, 200, { reply: explain(body.prompt, body.context) });
      return;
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
  process.stdout.write(`Samba Health API on http://0.0.0.0:${PORT}\n`);
  process.stdout.write(
    webReady
      ? `Patient web app served from ${WEB_ROOT}\n`
      : `Patient web build missing. Run: cd apps/patient && flutter build web\n`,
  );
});
