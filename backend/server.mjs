import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { touchSession } from "./session-touch.mjs";
import { buildLegacySession } from "./legacy-session.mjs";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createGzip, gzip } from "node:zlib";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deliverOtpCode as deliverOtpCodeLive,
  maskDestination,
  providerStatus as notifyProviderStatus,
  sendEmail as sendEmailLive,
  sendSms as sendSmsLive,
} from "./notify.mjs";
import {
  buildRenewalReminder,
  cooldownMinutes,
  describeDelivery,
  normalizeLanguage,
  reminderCooldownRemaining,
  shouldAutoRemind,
} from "./access-reminders.mjs";
import { checkOtpSendRate as guardCheckOtpSendRate, recordOtpSend as guardRecordOtpSend, isOtpSendLocked, pruneOtpSendState as guardPruneOtpSendState } from "./otp-guards.mjs";
import {
  applyRemoteDocument,
  createStoreSync,
  hydrateCollectionDefaults,
  OTP_SEND_STATE_KEY,
  STORE_COLLECTIONS,
} from "./store.mjs";
import {
  IDEMPOTENCY_MAX_RESPONSE_BYTES,
  idempotencyExpiresAt,
  idempotencyId,
  idempotencyState,
  normalizeIdempotencyKey,
  requestFingerprint,
} from "./idempotency.mjs";
import { createMutationTracker } from "./mutation-tracker.mjs";
import { newOutboxRecord, processOutbox } from "./outbox.mjs";
import {
  appointmentReminderDue,
  appointmentReminderMarker,
  appointmentReminderTemplate,
  normalizeNotificationPrefs,
  quietDeferralMs,
  updateNotificationPrefs,
} from "./appointment-reminders.mjs";
import { createPushSender } from "./push.mjs";
import { queueMediaErasure, retryMediaErasures } from "./media-erasure-queue.mjs";
import { paginateItems, parsePageRequest } from "./pagination.mjs";
import { createS3Client, loadS3Config } from "./s3-media.mjs";
import { startBackupScheduler } from "./backup.mjs";
import {
  CLINIC_TZ,
  clinicDayKey,
  defaultAvailability,
  isWithinAvailability,
  listOpenSlots,
  normalizeAvailability,
  normalizeTimeOff,
  normalizeWindow,
} from "./availability.mjs";
import { careLinkIsLive, daysLeft, grantForCareLink, grantIsLive } from "./consent-liveness.mjs";
import { closeStatus, normalizeLabOrder, sortLabOrders } from "./lab-orders.mjs";
import {
  canRespond,
  isDuplicateReferral,
  normalizeReferralInput,
  resolveReferralTarget,
  responseStatus,
  splitReferrals,
} from "./referrals.mjs";
import {
  AiError,
  buildRecordContext,
  describeAi,
  loadAiConfig,
  runCompanionAgent,
  sanitizeHistory,
} from "./ai.mjs";
import { DEFAULT_PIN_PEPPER, validateProductionConfig } from "./config.mjs";
import { createUsernameIndex } from "./username-index.mjs";
import {
  hashOtpCode,
  hashPin,
  hashPinSync,
  hashSessionToken,
  newSessionToken,
  tokenFingerprint,
  verifyPin,
} from "./auth.mjs";
import { loginKeys } from "./login-guard.mjs";
import { createSharedLoginGuard } from "./login-guard-store.mjs";
import {
  acceptsGzip,
  badJsonError,
  bodyLimitError,
  clientIp,
  corsHeaders,
  isOriginAllowed,
  isTextContentType,
  parseAllowedOrigins,
  securityHeaders,
} from "./http-hardening.mjs";
import { createObservability } from "./observability.mjs";
import {
  appendAuditEvent,
  backfillAuditChain,
  buildPatientExport,
  buildReadableExport,
  DEFAULT_INACTIVE_RETENTION_DAYS,
  DEFAULT_RETENTION_SWEEP_MINUTES,
  deletionDecision,
  legalHoldIsActive,
  patientRefFor,
  retentionDue,
  verifyAuditChain,
} from "./patient-rights.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const STORE_PATH = process.env.STORE_PATH || join(__dirname, "store.json");
const MEDIA_ROOT = process.env.SAMBA_MEDIA_ROOT || join(dirname(STORE_PATH), "media");
const WEB_ROOT = process.env.SAMBA_WEB_ROOT
  ? process.env.SAMBA_WEB_ROOT
  : join(__dirname, "..", "apps", "patient", "build", "web");
const PROVIDER_WEB_ROOT = process.env.SAMBA_PROVIDER_WEB_ROOT
  ? process.env.SAMBA_PROVIDER_WEB_ROOT
  : join(__dirname, "..", "apps", "provider-web", "dist");
const SEED_DEMO = String(process.env.SEED_DEMO || "false").toLowerCase() === "true";
// Demo clinician logins (nkomo / deido / bonanjo / admin, PIN 123456) are test
// fixtures, not production accounts. They are OFF unless DEMO_CLINICIANS is
// explicitly enabled, and production startup rejects them (see config.mjs).
const DEMO_CLINICIANS = String(process.env.DEMO_CLINICIANS ?? "false").toLowerCase() === "true";
const PIN_PEPPER = process.env.PIN_PEPPER || DEFAULT_PIN_PEPPER;
const OTP_TTL_MS = Number(process.env.OTP_TTL_MS || 10 * 60 * 1000);
const AVATAR_MAX_BYTES = 900 * 1024;
// Phase 2 / P0-09: avatars go to S3-compatible storage when configured; the
// local media directory remains the zero-config development fallback.
const S3_MEDIA = createS3Client({ config: loadS3Config() });
// Phase 4 / P1-10: the gateway owns FCM/APNs credentials; without it the
// outbox reports a configuration error and dead-letters the row.
const PUSH_SENDER = createPushSender({
  gatewayUrl: process.env.PUSH_GATEWAY_URL || "",
  authToken: process.env.PUSH_GATEWAY_TOKEN || "",
});

// --- Phase 1: sessions, throttling and HTTP limits -------------------------
const PRODUCTION = String(process.env.NODE_ENV || "development") === "production";

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Patient sessions last a month; a clinician shift lasts 12 hours by default.
const PATIENT_SESSION_TTL_MS =
  positiveNumber(process.env.PATIENT_SESSION_DAYS, 30) * 86400000;
const PROVIDER_SESSION_TTL_MS =
  positiveNumber(process.env.PROVIDER_SESSION_HOURS, 12) * 3600000;
const MAX_SESSIONS_PER_ACCOUNT = positiveNumber(
  process.env.MAX_SESSIONS_PER_ACCOUNT,
  10,
);
const MAX_JSON_BYTES = positiveNumber(process.env.MAX_JSON_BYTES, 1024 * 1024);
// Profile/avatar routes carry a base64 image; the decoded image is still capped
// at AVATAR_MAX_BYTES by saveAvatarFile().
const MAX_MEDIA_JSON_BYTES = positiveNumber(
  process.env.MAX_MEDIA_JSON_BYTES,
  8 * 1024 * 1024,
);
const TRUST_PROXY = String(process.env.TRUST_PROXY || "false").toLowerCase() === "true";
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.ALLOWED_ORIGINS, {
  production: PRODUCTION,
});
const FORCE_HTTPS =
  process.env.FORCE_HTTPS != null
    ? String(process.env.FORCE_HTTPS).toLowerCase() === "true"
    : PRODUCTION;
function ensureLoginCounters() {
  if (
    !store.loginCounters ||
    typeof store.loginCounters !== "object" ||
    Array.isArray(store.loginCounters)
  ) {
    store.loginCounters = {};
  }
  return store.loginCounters;
}

async function saveLoginCounter(key, entry) {
  ensureLoginCounters()[key] = entry;
  await persistCriticalNow();
}

async function removeLoginCounter(key) {
  const counters = ensureLoginCounters();
  if (!(key in counters)) return;
  delete counters[key];
  await persistCriticalNow();
}

// L-08: counters live in the store, so a restart or another instance sees the
// same lockout. The login routes await every guard call.
const loginGuard = createSharedLoginGuard({
  load: (key) => ensureLoginCounters()[key] || null,
  save: saveLoginCounter,
  remove: removeLoginCounter,
  list: () => Object.entries(ensureLoginCounters()).map(([key, entry]) => ({ key, entry })),
});
const IDEMPOTENCY_HEADER = "idempotency-key";
const metrics = {
  startedAt: new Date().toISOString(),
  requests: 0,
  responses5xx: 0,
  loginFailures: 0,
  loginLockouts: 0,
  sessionsIssued: 0,
  sessionsRevoked: 0,
  idempotencyReplays: 0,
  idempotencyConflicts: 0,
};
const observability = createObservability({
  service: "samba-health-api",
  metrics,
  enabled: String(process.env.REQUEST_LOG ?? "true").toLowerCase() !== "false",
  slowMs: positiveNumber(process.env.SLOW_REQUEST_MS, 1000),
});
// How often the unattended consent-reminder sweep runs. 0 disables the timer
// (the admin route still works), which is what the HTTP tests use.
const sweepEnv = Number(process.env.REMINDER_SWEEP_MINUTES ?? 60);
const REMINDER_SWEEP_MINUTES = Number.isFinite(sweepEnv) ? Math.max(0, sweepEnv) : 60;
// Reminder sends are queued and drained by this worker. 0 disables the timer
// (rows stay pending); useful for HTTP tests that never want background work.
const outboxEnv = Number(process.env.OUTBOX_INTERVAL_MS ?? 3000);
const OUTBOX_INTERVAL_MS = Number.isFinite(outboxEnv) ? Math.max(0, outboxEnv) : 3000;
// Phase 4 / P1-10: how often approved visits are checked for a 24 h reminder.
const appointmentSweepEnv = Number(process.env.APPOINTMENT_REMINDER_MINUTES ?? 15);
const APPOINTMENT_REMINDER_MINUTES = Number.isFinite(appointmentSweepEnv)
  ? Math.max(0, appointmentSweepEnv)
  : 15;
// L-26: retry avatar objects whose erase failed during account deletion.
const mediaErasureEnv = Number(process.env.MEDIA_ERASURE_SWEEP_MINUTES ?? 60);
const MEDIA_ERASURE_SWEEP_MINUTES = Number.isFinite(mediaErasureEnv)
  ? Math.max(0, mediaErasureEnv)
  : 60;
// Phase 4 / P0-16: inactive accounts are anonymised after this window. The
// default is deliberately conservative; legal must approve the final period.
const RETENTION_SWEEP_MINUTES = Number.isFinite(
  Number(process.env.RETENTION_SWEEP_MINUTES ?? DEFAULT_RETENTION_SWEEP_MINUTES),
)
  ? Math.max(0, Number(process.env.RETENTION_SWEEP_MINUTES ?? DEFAULT_RETENTION_SWEEP_MINUTES))
  : DEFAULT_RETENTION_SWEEP_MINUTES;
const RETENTION_INACTIVE_DAYS = positiveNumber(
  process.env.RETENTION_INACTIVE_DAYS,
  DEFAULT_INACTIVE_RETENTION_DAYS,
);

// --- OTP delivery + verification abuse guards (env-tunable, sensible defaults) ---
// NOTIFY_MODE=log   → never call live providers, always log (kill-switch)
// NOTIFY_MODE=live  → deliver through the configured providers
const NOTIFY_MODE = String(process.env.NOTIFY_MODE || "log").toLowerCase() === "live" ? "live" : "log";
// Codes are only echoed back to clients in development. With live delivery
// configured the echo is off unless AUTH_OTP_ECHO is set explicitly.
const AUTH_OTP_ECHO =
  process.env.AUTH_OTP_ECHO != null
    ? String(process.env.AUTH_OTP_ECHO).toLowerCase() === "true"
    : !(
        NOTIFY_MODE === "live" &&
        Boolean(notifyProviderStatus().sms || notifyProviderStatus().email)
      );
const OTP_RESEND_COOLDOWN_MS = Number(process.env.OTP_RESEND_COOLDOWN_MS || 60 * 1000);
const OTP_DAILY_SEND_LIMIT = Number(process.env.OTP_DAILY_SEND_LIMIT || 10);
const VERIFY_FAIL_LOCK_MS = Number(process.env.VERIFY_FAIL_LOCK_MS || 15 * 60 * 1000);
const REQUIRE_VERIFIED = String(process.env.REQUIRE_VERIFIED || "false").toLowerCase() === "true";

// --- Persistence (WS-2, cache-first) ---------------------------------------
// MONGODB_URI set   -> hydrate once from Atlas, debounced dirty-collection sync
// MONGODB_URI unset -> the previous synchronous JSON store at STORE_PATH
const MONGODB_URI = String(process.env.MONGODB_URI || "").trim();
const MONGODB_DB = process.env.MONGODB_DB || "samba";

// Fail closed before connecting to anything: production must not run on the
// JSON fallback, a default pepper, demo accounts, log-only OTP or unverified users.
const CONFIG_CHECK = validateProductionConfig(process.env);
for (const message of CONFIG_CHECK.warnings) {
  process.stderr.write(`[config] warning: ${message}\n`);
}
if (!CONFIG_CHECK.ok) {
  process.stderr.write("[config] Refusing to start with an unsafe production configuration:\n");
  for (const message of CONFIG_CHECK.errors) process.stderr.write(`  - ${message}\n`);
  process.exit(1);
}
const STORE_SYNC_DEBOUNCE_MS = Number(process.env.STORE_SYNC_DEBOUNCE_MS || 250);
// Hard cap on staleness: a debounced write is forced out within this window even
// if no signal ever reaches us (SIGTERM cannot be delivered on Windows).
const STORE_MAX_FLUSH_INTERVAL_MS = Number(process.env.STORE_MAX_FLUSH_INTERVAL_MS || 5000);
const storeSync = createStoreSync({
  storePath: STORE_PATH,
  mongoUri: MONGODB_URI,
  mongoDb: MONGODB_DB,
  debounceMs: Number.isFinite(STORE_SYNC_DEBOUNCE_MS) ? STORE_SYNC_DEBOUNCE_MS : 250,
  maxFlushIntervalMs: Number.isFinite(STORE_MAX_FLUSH_INTERVAL_MS) ? STORE_MAX_FLUSH_INTERVAL_MS : 5000,
});

// --- AI companion (WS-3) ---------------------------------------------------
// The companion is a REAL LLM agent (backend/ai.mjs): every answer is generated
// live by the configured provider, ground-mounted on the patient's own record.
// With no AI_API_KEY the assistant reports itself unavailable — it never serves
// canned text as if it were an answer.
const AI_CONFIG = loadAiConfig();
const AI_STATUS = describeAi();
const AI_MAX_PROMPT_CHARS = 2000;
const HEALTH_TOKEN = String(process.env.HEALTH_TOKEN || "").trim();

/** Constant-time check for the internal diagnostics token. No token = disabled. */
function healthDetailsAllowed(req) {
  if (!HEALTH_TOKEN) return false;
  const match = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ""));
  if (!match) return false;
  const given = createHash("sha256").update(match[1]).digest();
  const expected = createHash("sha256").update(HEALTH_TOKEN).digest();
  return timingSafeEqual(given, expected);
}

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
    status: "none",
    clinicianId: "",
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
    audit: [],
    lastActivityAt: null,
  };
}

const demoPatient = {
  sambaId: "SH-CM-2026-004821",
  fullName: "Amina Fouda",
  username: "amina",
  phone: "+237 6 77 12 44 08",
  email: "amina@samba.health",
  birthDate: "1992-03-18",
  city: "Douala",
  bloodType: "O+",
  sex: "female",
  heightCm: 165,
  weightKg: 71,
  allergies: ["Penicillin"],
  conditions: ["Hypertension"],
  emergencyContactName: "Paul Fouda",
  emergencyContactPhone: "699112233",
  photoUrl: "",
  // Doctor-verified stamps reassure later clinicians reading this wallet.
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
    bio: "Hypertension et suivi chronique au Deido Health Centre.",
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

const loadedStore = await loadStore();
const mutationTracker = createMutationTracker(loadedStore, STORE_COLLECTIONS);
let store = mutationTracker.proxy;
const sessionIndex = new Map();
// Consent share codes are unique enough to index in memory; this replaces the
// per-request scan of every wallet. Mongo gets the same path via its index.
const consentIndex = new Map();
// Phase 2 / P1-01: username and clinician-roster lookups no longer scan every
// wallet/link on each request. Both caches are invalidated on local writes and
// change-stream updates.
const usernameIndex = createUsernameIndex();
let careLinkIndex = null;
ensureSeedClinicians();
migrateLegacySessions();
reindexConsents();
reindexUsernames();
pruneExpiredIdempotency();
let healedRecords = false;
for (const wallet of Object.values(store.wallets || {})) {
  if (ensureWalletClinicalRecords(wallet)) healedRecords = true;
}
if (healedRecords) persist();
// Make the first (seed/heal) write durable before we start serving.
await storeSync.flush();
storeSync.onRemoteChange?.(applyRemoteChange);
await storeSync.startWatching?.();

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

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeUsername(value) {
  return String(value || "").trim().toLowerCase();
}

function pickText(value, fallback = "") {
  if (value == null) return String(fallback ?? "");
  const text = String(value);
  return text.length ? text : String(fallback ?? "");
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

function maskDest(channel, dest) {
  const value = String(dest || "");
  if (channel === "email") {
    const [user, domain] = value.split("@");
    if (!domain) return "***";
    const safeUser = user.length <= 2 ? `${user[0] || "*"}*` : `${user.slice(0, 2)}***`;
    return `${safeUser}@${domain}`;
  }
  if (value.length < 4) return "***";
  return `***${value.slice(-4)}`;
}

function makeOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function otpKey(audience, accountId, purpose) {
  return `${audience}:${accountId}:${purpose}`;
}

// --- OTP send-rate guards (per destination) -------------------------------

function otpSendState() {
  if (!store[OTP_SEND_STATE_KEY] || typeof store[OTP_SEND_STATE_KEY] !== "object") {
    store[OTP_SEND_STATE_KEY] = {};
  }
  return store[OTP_SEND_STATE_KEY];
}

/**
 * Enforce the per-destination resend cooldown and daily send cap.
 * Returns { ok: true } or { ok: false, retryAfterSec, error }.
 */
function checkOtpSendRate(dest) {
  pruneOtpSendState();
  return guardCheckOtpSendRate(otpSendState(), dest, {
    cooldownMs: OTP_RESEND_COOLDOWN_MS,
    dailyLimit: OTP_DAILY_SEND_LIMIT,
  });
}

function recordOtpSend(dest) {
  guardRecordOtpSend(otpSendState(), dest);
  persist();
}

function pruneOtpSendState() {
  guardPruneOtpSendState(otpSendState(), Date.now());
}

/** Lock check for repeated failed OTP confirm attempts (verification purposes). */
function verificationLockOk(otpKeyString) {
  const entry = store.otps?.[otpKeyString];
  if (!entry?.lockUntil) return true;
  return !isOtpSendLocked(entry, Date.now());
}

function markVerificationLock(otpKeyString) {
  const entry = store.otps?.[otpKeyString];
  if (entry && entry.attempts >= 5) {
    entry.lockUntil = new Date(Date.now() + VERIFY_FAIL_LOCK_MS).toISOString();
    persist();
  }
}

async function deliverOtp({ channel, dest, purpose, code, audience, emailDest }) {
  const providers = notifyProviderStatus();
  // Live delivery is possible when either provider exists: deliverOtpCode can
  // switch a phone request to email when only email is configured.
  const liveCapable = NOTIFY_MODE === "live" && Boolean(providers.sms || providers.email);
  if (!liveCapable) {
    // Log mode: previous dev behaviour, preserved exactly.
    process.stdout.write(
      `[AUTH_OTP] audience=${audience} purpose=${purpose} channel=${channel} dest=${dest} code=${code}\n`,
    );
    return {
      channel,
      maskedDest: maskDest(channel, dest),
      delivered: true,
      provider: "log",
      ...(AUTH_OTP_ECHO ? { devOtp: code } : {}),
    };
  }
  const result = await deliverOtpCodeLive({ channel, dest, purpose, code, emailDest });
  if (!result.ok) {
    process.stderr.write(
      `[AUTH_OTP] delivery FAILED audience=${audience} purpose=${purpose} channel=${result.channel} dest=${result.maskedDest} provider=${result.provider} error=${result.error || "unknown"}\n`,
    );
    return {
      channel: result.channel,
      dest: result.dest || dest,
      maskedDest: result.maskedDest,
      delivered: false,
      provider: result.provider,
      error: "We could not send the code right now. Please try again in a moment.",
    };
  }
  return {
    channel: result.channel,
    dest: result.dest || dest,
    maskedDest: result.maskedDest,
    delivered: true,
    provider: result.provider,
  };
}

function patientChannels(wallet) {
  const emergency = normalizePhone(wallet?.patient?.emergencyContactPhone);
  return {
    emergency: emergency.length >= 8 ? emergency : "",
    phone: wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone),
    email: normalizeEmail(wallet?.patient?.email || ""),
  };
}

// --- Account verification (phone + email) ---------------------------------

function emptyVerification() {
  return {
    phone: { verified: false, at: null },
    email: { verified: false, at: null },
  };
}

/** Ensure the verification block exists on a wallet (idempotent). */
function ensureVerification(wallet) {
  if (!wallet.auth) wallet.auth = {};
  const current = wallet.auth.verification;
  wallet.auth.verification = {
    phone: {
      verified: Boolean(current?.phone?.verified),
      at: current?.phone?.at || null,
    },
    email: {
      verified: Boolean(current?.email?.verified),
      at: current?.email?.at || null,
    },
  };
  return wallet.auth.verification;
}

/** Ensure the verification block exists on a clinician (idempotent). */
function ensureClinicianVerification(clinician) {
  const current = clinician.verification;
  clinician.verification = {
    phone: {
      verified: Boolean(current?.phone?.verified),
      at: current?.phone?.at || null,
    },
    email: {
      verified: Boolean(current?.email?.verified),
      at: current?.email?.at || null,
    },
  };
  return clinician.verification;
}

function resolvePatientAccount(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  const email = normalizeEmail(raw);
  if (email.includes("@")) {
    const wallet = allWallets().find(
      (item) => normalizeEmail(item.patient?.email) === email && item.auth?.pinHash,
    );
    if (!wallet?.patient) return null;
    return {
      audience: "patient",
      accountId: wallet.auth.phone,
      wallet,
      channels: patientChannels(wallet),
    };
  }
  if (/^SH-CM-/i.test(raw) || /^SH-/i.test(raw)) {
    const wallet = findWalletBySambaId(raw.toUpperCase());
    if (!wallet?.auth?.pinHash || !wallet.patient) return null;
    return {
      audience: "patient",
      accountId: wallet.auth.phone,
      wallet,
      channels: patientChannels(wallet),
    };
  }
  const phone = normalizePhone(raw);
  if (phone.length >= 8 && /^\d+$/.test(raw.replace(/[\s+()-]/g, ""))) {
    const wallet = walletByPhone(phone);
    if (!wallet?.auth?.pinHash || !wallet.patient) return null;
    return {
      audience: "patient",
      accountId: wallet.auth.phone,
      wallet,
      channels: patientChannels(wallet),
    };
  }
  const username = normalizeUsername(raw);
  if (/^[a-z0-9._-]{3,32}$/.test(username)) {
    const wallet = walletByUsername(username);
    if (!wallet?.patient) return null;
    return {
      audience: "patient",
      accountId: wallet.auth.phone,
      wallet,
      channels: patientChannels(wallet),
    };
  }
  if (phone.length >= 8) {
    const wallet = walletByPhone(phone);
    if (!wallet?.auth?.pinHash || !wallet.patient) return null;
    return {
      audience: "patient",
      accountId: wallet.auth.phone,
      wallet,
      channels: patientChannels(wallet),
    };
  }
  return null;
}

function resolveProviderAccount(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  const email = normalizeEmail(raw);
  const clinicians = Object.values(store.clinicians || {});
  if (email.includes("@")) {
    const clinician = clinicians.find((item) => normalizeEmail(item.email) === email);
    if (!clinician?.pinHash) return null;
    return {
      audience: "provider",
      accountId: clinician.username,
      clinician,
      channels: {
        emergency: "",
        phone: normalizePhone(clinician.phone),
        email: normalizeEmail(clinician.email || ""),
      },
    };
  }
  const phone = normalizePhone(raw);
  if (phone.length >= 8 && !/^[a-z]/.test(raw.toLowerCase())) {
    const clinician = clinicians.find((item) => normalizePhone(item.phone) === phone);
    if (!clinician?.pinHash) return null;
    return {
      audience: "provider",
      accountId: clinician.username,
      clinician,
      channels: {
        emergency: "",
        phone: normalizePhone(clinician.phone),
        email: normalizeEmail(clinician.email || ""),
      },
    };
  }
  const username = normalizeUsername(raw);
  const clinician = store.clinicians?.[username];
  if (!clinician?.pinHash) return null;
  return {
    audience: "provider",
    accountId: clinician.username,
    clinician,
    channels: {
      emergency: "",
      phone: normalizePhone(clinician.phone),
      email: normalizeEmail(clinician.email || ""),
    },
  };
}

function resolveAccount(identifier, audience) {
  if (audience === "provider") return resolveProviderAccount(identifier);
  if (audience === "patient") return resolvePatientAccount(identifier);
  return resolvePatientAccount(identifier) || resolveProviderAccount(identifier);
}

function chooseOtpChannel(account, preferred) {
  const want = String(preferred || "").toLowerCase();
  // Patient login codes go to the emergency number first when on file.
  if (account.audience === "patient" && account.channels.emergency) {
    if (!want || want === "phone" || want === "emergency") {
      return { channel: "phone", dest: account.channels.emergency, via: "emergency" };
    }
  }
  if (want === "email" && account.channels.email) {
    return { channel: "email", dest: account.channels.email };
  }
  if (want === "phone" && account.channels.phone) {
    return { channel: "phone", dest: account.channels.phone };
  }
  if (account.channels.emergency) {
    return { channel: "phone", dest: account.channels.emergency, via: "emergency" };
  }
  if (account.channels.phone) return { channel: "phone", dest: account.channels.phone };
  if (account.channels.email) return { channel: "email", dest: account.channels.email };
  return null;
}

async function issueOtp({ audience, accountId, purpose, channel, dest, emailDest }) {
  if (!store.otps || typeof store.otps !== "object") store.otps = {};
  const code = makeOtpCode();
  const key = otpKey(audience, accountId, purpose);
  store.otps[key] = {
    codeHash: hashOtpCode(code, PIN_PEPPER),
    channel,
    dest,
    purpose,
    audience,
    accountId,
    attempts: 0,
    expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    createdAt: new Date().toISOString(),
  };
  persist();
  const delivery = await deliverOtp({ channel, dest, purpose, code, audience, emailDest });
  if (!delivery.delivered) {
    // Do not keep an undeliverable code around: the user never received it.
    delete store.otps[key];
    persist();
  }
  return { code, key, delivery };
}

function consumeOtp({ audience, accountId, purpose, code }) {
  if (!store.otps || typeof store.otps !== "object") store.otps = {};
  const key = otpKey(audience, accountId, purpose);
  const entry = store.otps[key];
  if (!entry) return { ok: false, error: "No active code. Request a new one." };
  if (new Date(entry.expiresAt).getTime() < Date.now()) {
    delete store.otps[key];
    persist();
    return { ok: false, error: "That code expired. Request a new one." };
  }
  entry.attempts = Number(entry.attempts || 0) + 1;
  if (entry.attempts > 5) {
    delete store.otps[key];
    persist();
    return { ok: false, error: "Too many attempts. Request a new code." };
  }
  if (entry.codeHash !== hashOtpCode(code, PIN_PEPPER)) {
    persist();
    return { ok: false, error: "Incorrect code." };
  }
  delete store.otps[key];
  persist();
  return { ok: true };
}

function sessionTtlMs(audience) {
  return audience === "provider" ? PROVIDER_SESSION_TTL_MS : PATIENT_SESSION_TTL_MS;
}

function ensureSessions() {
  if (!Array.isArray(store.sessions)) store.sessions = [];
  return store.sessions;
}

function reindexSessions() {
  sessionIndex.clear();
  const now = Date.now();
  for (const session of ensureSessions()) {
    if (!session?.tokenHash || session.revokedAt) continue;
    if (new Date(session.expiresAt).getTime() <= now) continue;
    sessionIndex.set(session.tokenHash, session);
  }
}

/**
 * One-time migration from the old plaintext `auth.token` / `clinician.token`
 * fields. We know the old token at boot, so it can be hashed into a real
 * session instead of logging every existing user out. The plaintext field is
 * removed from the store either way.
 */
function migrateLegacySessions() {
  ensureSessions();
  let changed = false;
  const now = Date.now();
  const seen = new Set(store.sessions.map((session) => session.tokenHash));

  const adopt = (legacyToken, audience, accountId) => {
    const token = String(legacyToken || "");
    if (!token) return false;
    const tokenHash = hashSessionToken(token);
    if (!seen.has(tokenHash)) {
      seen.add(tokenHash);
      store.sessions.push(
        buildLegacySession({ tokenHash, audience, accountId, now, ttlMs: sessionTtlMs(audience) }),
      );
    }
    return true;
  };

  for (const wallet of Object.values(store.wallets || {})) {
    if (wallet?.auth?.token && adopt(wallet.auth.token, "patient", wallet.auth.phone)) {
      delete wallet.auth.token;
      changed = true;
    }
  }
  for (const clinician of Object.values(store.clinicians || {})) {
    if (clinician?.token && adopt(clinician.token, "provider", clinician.username)) {
      delete clinician.token;
      changed = true;
    }
  }

  reindexSessions();
  if (changed) persistCritical();
}

function reindexConsents() {
  consentIndex.clear();
  for (const wallet of Object.values(store.wallets || {})) {
    for (const grant of wallet?.consents || []) {
      const code = String(grant?.shareCode || "").toUpperCase().replace(/\s+/g, "");
      if (!code) continue;
      if (!consentIndex.has(code)) consentIndex.set(code, []);
      consentIndex.get(code).push({ wallet, grant });
    }
  }
}

function indexConsent(wallet, grant) {
  const code = String(grant?.shareCode || "").toUpperCase().replace(/\s+/g, "");
  if (!code) return;
  if (!consentIndex.has(code)) consentIndex.set(code, []);
  const entries = consentIndex.get(code);
  if (!entries.some((entry) => entry.grant === grant)) entries.push({ wallet, grant });
}

function reindexConsentsForWallet(wallet, phoneKey) {
  for (const [code, entries] of consentIndex) {
    const kept = entries.filter(
      (entry) =>
        entry.wallet !== wallet &&
        String(entry.wallet?.auth?.phone || "") !== String(phoneKey || ""),
    );
    if (kept.length) consentIndex.set(code, kept);
    else consentIndex.delete(code);
  }
  for (const grant of wallet?.consents || []) indexConsent(wallet, grant);
}

/** Apply a write made by another API instance without echoing it back. */
function applyRemoteChange(change) {
  const descriptor = STORE_COLLECTIONS.find((item) => item.collection === change.collection);
  if (!descriptor) return;
  mutationTracker.withoutTracking(() => {
    applyRemoteDocument(store, descriptor, change.id, change.operationType, change.document);
  });
  if (descriptor.collection === "sessions") reindexSessions();
  if (descriptor.collection === "wallets") {
    reindexConsentsForWallet(store.wallets?.[change.id] || null, change.id);
    reindexUsernames();
  }
  if (descriptor.collection === "careLinks") invalidateCareLinkIndex();
}

function createSession(audience, accountId) {
  ensureSessions();
  const now = Date.now();
  const active = store.sessions
    .filter(
      (session) =>
        session.audience === audience &&
        session.accountId === accountId &&
        !session.revokedAt &&
        new Date(session.expiresAt).getTime() > now,
    )
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  while (active.length >= MAX_SESSIONS_PER_ACCOUNT) {
    const oldest = active.shift();
    oldest.revokedAt = new Date(now).toISOString();
    sessionIndex.delete(oldest.tokenHash);
    metrics.sessionsRevoked += 1;
  }

  const token = newSessionToken();
  const session = {
    id: randomUUID(),
    audience,
    accountId,
    tokenHash: hashSessionToken(token),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + sessionTtlMs(audience)).toISOString(),
    lastUsedAt: new Date(now).toISOString(),
    revokedAt: null,
  };
  store.sessions.push(session);
  sessionIndex.set(session.tokenHash, session);
  metrics.sessionsIssued += 1;
  persistCritical();
  return { token, expiresAt: session.expiresAt };
}

function sessionForToken(token, audience) {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  let session = sessionIndex.get(tokenHash);
  if (!session) {
    ensureSessions();
    session = store.sessions.find((item) => item.tokenHash === tokenHash) || null;
    if (!session) return null;
    sessionIndex.set(tokenHash, session);
  }
  if (session.audience !== audience || session.revokedAt) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    session.revokedAt = new Date().toISOString();
    sessionIndex.delete(tokenHash);
    persist();
    return null;
  }
  touchSession(session, Date.now(), persistCritical);
  return session;
}

function revokeSessionToken(token) {
  if (!token) return 0;
  const tokenHash = hashSessionToken(token);
  ensureSessions();
  const session = store.sessions.find((item) => item.tokenHash === tokenHash);
  if (!session || session.revokedAt) return 0;
  session.revokedAt = new Date().toISOString();
  sessionIndex.delete(tokenHash);
  metrics.sessionsRevoked += 1;
  persistCritical();
  return 1;
}

function revokeAllSessions(audience, accountId) {
  ensureSessions();
  let revoked = 0;
  for (const session of store.sessions) {
    if (
      session.audience !== audience ||
      session.accountId !== accountId ||
      session.revokedAt
    ) {
      continue;
    }
    session.revokedAt = new Date().toISOString();
    sessionIndex.delete(session.tokenHash);
    revoked += 1;
  }
  if (revoked) {
    metrics.sessionsRevoked += revoked;
    persistCritical();
  }
  return revoked;
}

function pruneSessions() {
  ensureSessions();
  const cutoff = Date.now() - 7 * 86400000;
  const before = store.sessions.length;
  store.sessions = store.sessions.filter((session) => {
    const expires = new Date(session.expiresAt).getTime();
    if (Number.isFinite(expires) && expires > cutoff) return true;
    const revoked = new Date(session.revokedAt || 0).getTime();
    return Number.isFinite(revoked) && revoked > cutoff;
  });
  reindexSessions();
  if (store.sessions.length !== before) persist();
}

function issuePatientSession(wallet) {
  // Retention uses real patient activity, not a clinical timestamp. A successful
  // sign-in is the activity signal; createSession's critical flush persists it.
  wallet.lastActivityAt = new Date().toISOString();
  const session = createSession("patient", wallet.auth.phone);
  return {
    token: session.token,
    sessionExpiresAt: session.expiresAt,
    patient: wallet.patient,
    ...walletPayload(wallet),
  };
}

function issueProviderSession(clinician) {
  const session = createSession("provider", clinician.username);
  return {
    token: session.token,
    sessionExpiresAt: session.expiresAt,
    name: clinician.fullName,
    role: clinician.role,
    facility: clinician.facility,
    profile: clinicianPublic(clinician),
  };
}

function newSambaId() {
  const stamp = Date.now().toString().slice(-6);
  return `SH-CM-${new Date().getFullYear()}-${stamp}`;
}

function emptyStore() {
  // Every registered collection gets its empty shape here. Keep billing's
  // nested defaults because its descriptor is a single document.
  return hydrateCollectionDefaults({}, {
    wallets: {},
    clinicians: {},
    billing: { accounts: [], payments: [], preferences: {} },
  });
}

function seedDemoStore(empty) {
  empty.wallets["677124408"] = {
    patient: structuredClone(demoPatient),
    auth: { phone: "677124408", pinHash: hashPinSync("123456", PIN_PEPPER) },
    appointment: {
      id: "rdv-1",
      clinicianId: "clin-nkomo",
      facility: "Deido Health Centre",
      clinician: "Dr. Samuel Nkomo",
      specialty: "Internal medicine",
      city: "Douala",
      when: "2026-08-26T09:30:00",
      reason: "Blood pressure follow-up",
      status: "approved",
      bookedAt: "2026-08-20T10:00:00.000Z",
      decidedAt: "2026-08-20T11:00:00.000Z",
    },
    records: demoClinicalRecords(),
    consents: [],
    logs: [],
  };
  empty.appointments = [
    {
      id: "rdv-1",
      patientPhone: "677124408",
      patientName: demoPatient.fullName,
      patientSambaId: demoPatient.sambaId,
      clinicianId: "clin-nkomo",
      clinician: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      specialty: "Internal medicine",
      city: "Douala",
      when: "2026-08-26T09:30:00",
      reason: "Blood pressure follow-up",
      status: "approved",
      bookedAt: "2026-08-20T10:00:00.000Z",
      decidedAt: "2026-08-20T11:00:00.000Z",
    },
  ];
}

/** Normalize a raw store snapshot (JSON file or MongoDB) into the in-memory shape. */
function normalizeSnapshot(raw) {
  if (raw.wallets && typeof raw.wallets === "object") {
    return hydrateCollectionDefaults(raw, {
      wallets: raw.wallets,
      clinicians: raw.clinicians && typeof raw.clinicians === "object" ? raw.clinicians : {},
      billing:
        raw.billing && typeof raw.billing === "object"
          ? {
              accounts: Array.isArray(raw.billing.accounts) ? raw.billing.accounts : [],
              payments: Array.isArray(raw.billing.payments) ? raw.billing.payments : [],
              preferences:
                raw.billing.preferences && typeof raw.billing.preferences === "object"
                  ? raw.billing.preferences
                  : {},
            }
          : { accounts: [], payments: [], preferences: {} },
    });
  }
  // Migrate a legacy single-patient store into wallets-by-phone.
  const migrated = emptyStore();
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
}

/**
 * Boot the store: connect (Atlas when MONGODB_URI is set), create indexes, then
 * hydrate the in-memory cache. Falls back to the JSON file, or a fresh (demo-
 * seeded) store when nothing is stored yet.
 */
async function loadStore() {
  try {
    await storeSync.connect();
  } catch (error) {
    process.stderr.write(
      `[store] Could not connect to MongoDB (${error?.message || error}). Refusing to start rather than serve an empty store over live data.\n`,
    );
    throw error;
  }
  await storeSync.createIndexes();
  let raw = null;
  try {
    raw = await storeSync.readRaw();
  } catch (error) {
    // Never boot empty over live data in Mongo mode — fail loudly instead.
    if (storeSync.mode === "mongo") throw error;
    process.stderr.write(`[store] Could not read the JSON store (${error?.message || error}). Starting empty.\n`);
    raw = null;
  }
  if (!raw) {
    const empty = emptyStore();
    if (SEED_DEMO) seedDemoStore(empty);
    return empty;
  }
  try {
    return normalizeSnapshot(raw);
  } catch (error) {
    process.stderr.write(`[store] Store contents look corrupt (${error?.message || error}). Starting empty.\n`);
    return emptyStore();
  }
}

/**
 * Mark the store dirty and let the backend write it.
 * JSON mode: synchronous write (unchanged local behaviour).
 * Mongo mode: debounced dirty-collection sync to Atlas.
 */
function persist() {
  invalidateCareLinkIndex();
  if (!Array.isArray(store.messages)) store.messages = [];
  if (!Array.isArray(store.appointments)) store.appointments = [];
  if (!Array.isArray(store.refillRequests)) store.refillRequests = [];
  if (!Array.isArray(store.labOrders)) store.labOrders = [];
  if (!Array.isArray(store.referrals)) store.referrals = [];
  if (!Array.isArray(store.outbox)) store.outbox = [];
  if (!store.otps || typeof store.otps !== "object") store.otps = {};
  ensureBilling();
  storeSync.persist(store, mutationTracker.take());
}

/**
 * A credential or consent change must not sit in the debounce window. JSON mode
 * is already synchronous; Mongo mode flushes immediately, while the regular
 * 250 ms debounce remains for chatty, less critical writes.
 */
function persistCritical() {
  persist();
  const pending = storeSync.flush();
  if (pending && typeof pending.catch === "function") {
    pending.catch((error) => {
      process.stderr.write(`[store] critical flush failed: ${error?.message || error}\n`);
    });
  }
}

function ensureOutbox() {
  if (!Array.isArray(store.outbox)) store.outbox = [];
  return store.outbox;
}

function ensurePushTokens() {
  if (!Array.isArray(store.pushTokens)) store.pushTokens = [];
  return store.pushTokens;
}

function removePushTokensForPhone(phone) {
  const normalized = normalizePhone(phone);
  const before = ensurePushTokens().length;
  store.pushTokens = ensurePushTokens().filter(
    (item) => normalizePhone(item.patientPhone) !== normalized,
  );
  return before - store.pushTokens.length;
}

function ensureMediaErasures() {
  if (!Array.isArray(store.mediaErasures)) store.mediaErasures = [];
  return store.mediaErasures;
}

/**
 * Queue a reminder before touching the network. The request returns as soon as
 * the row is durable in memory; the worker below retries with backoff and marks
 * permanently failed rows `dead` for operator inspection.
 */
function queueOutbox({ channel, to, subject, text, kind, walletPhone, actor, notBefore }) {
  const record = newOutboxRecord({
    channel,
    to,
    subject,
    text,
    kind,
    walletPhone,
    actor,
    notBefore,
  });
  ensureOutbox().push(record);
  return record;
}

let outboxDraining = false;

async function persistCriticalNow() {
  persist();
  await storeSync.flush();
}

/**
 * P1-05: commit every pending document in one MongoDB transaction. Used where
 * a reminder changes several collections at once (care link + thread message +
 * outbox rows), so a provider-bound row never exists without its audit state.
 */
async function persistAtomicNow() {
  persist();
  if (typeof storeSync.flushAtomic === "function") await storeSync.flushAtomic();
  else await storeSync.flush();
}

async function drainOutbox() {
  if (outboxDraining) return { skipped: true };
  outboxDraining = true;
  try {
    return await drainOutboxBatch();
  } finally {
    outboxDraining = false;
  }
}

async function drainOutboxBatch() {
  const records = ensureOutbox();
  const result = await processOutbox({
    records,
    // Flush the claim to Mongo before the gateway call. A crash leaves a
    // `sending` row with a lease, not a pending row another worker can send
    // immediately behind our back.
    beforeBatch: () => persistAtomicNow(),
    send: async (record) => {
      if (record.channel === "sms") {
        return sendSmsLive({ to: record.to, message: record.text });
      }
      if (record.channel === "email") {
        return sendEmailLive({ to: record.to, subject: record.subject, text: record.text });
      }
      if (record.channel === "push") {
        return PUSH_SENDER.sendPush({
          token: record.to,
          title: record.subject,
          body: record.text,
          data: { kind: record.kind },
        });
      }
      return { ok: false, error: `Unknown outbox channel: ${record.channel}` };
    },
    log: (line) => process.stderr.write(`${line}\n`),
  });
  if (result.attempted && !result.skipped) persistCritical();
  return result;
}

function ensureIdempotencyStore() {
  if (!store.idempotency || typeof store.idempotency !== "object" || Array.isArray(store.idempotency)) {
    store.idempotency = {};
  }
  return store.idempotency;
}

function pruneExpiredIdempotency(now = Date.now()) {
  const records = ensureIdempotencyStore();
  let removed = 0;
  for (const [id, record] of Object.entries(records)) {
    if (idempotencyState(record, record?.fingerprint, now) === "missing") {
      delete records[id];
      removed += 1;
    }
  }
  if (removed) persist();
  return removed;
}

function idempotencyBodyLimit(path) {
  return /\/(?:profile|avatar)(?:\/|$)/.test(path) ? MAX_MEDIA_JSON_BYTES : MAX_JSON_BYTES;
}

/**
 * Opt-in replay for authenticated writes. This runs before the route so a
 * retry never reaches a mutation; the body is cached for the normal handler.
 * Returns false when the response has already been sent.
 */
async function prepareIdempotency(req, res, method, path) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return true;
  if (!path.startsWith("/v1/") || path.startsWith("/v1/auth/") || path.startsWith("/v1/companion/")) {
    return true;
  }
  const rawKey = req.headers[IDEMPOTENCY_HEADER];
  if (!rawKey) return true;
  const key = normalizeIdempotencyKey(Array.isArray(rawKey) ? rawKey[0] : rawKey);
  if (!key) {
    send(res, 400, { error: "Idempotency-Key must be 8-128 URL-safe characters." });
    return false;
  }
  const token = bearerToken(req);
  // Do not cache an unauthenticated request: the route must stay free to 401.
  if (!token) return true;

  const body = await readBody(req, idempotencyBodyLimit(path));
  const tokenHash = hashSessionToken(token);
  const id = idempotencyId(tokenHash, method, path, key);
  const fingerprint = requestFingerprint({ method, path, body });
  const records = ensureIdempotencyStore();
  const now = Date.now();
  // JSON mode has no TTL index; keep the map bounded on long-running dev servers.
  if (Object.keys(records).length > 500) pruneExpiredIdempotency(now);
  const existing = records[id];
  const state = idempotencyState(existing, fingerprint, now);

  if (state === "replay") {
    metrics.idempotencyReplays += 1;
    send(res, existing.status, existing.body, { "Idempotency-Replayed": "true" });
    return false;
  }
  if (state === "conflict") {
    metrics.idempotencyConflicts += 1;
    send(res, 409, {
      error: "This Idempotency-Key was already used for a different request.",
    });
    return false;
  }
  if (state === "pending") {
    metrics.idempotencyConflicts += 1;
    send(res, 409, { error: "A request with this Idempotency-Key is still in progress." });
    return false;
  }

  const record = {
    tokenHash,
    method,
    path,
    key,
    fingerprint,
    status: 0,
    body: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: idempotencyExpiresAt(now),
    completedAt: null,
  };
  records[id] = record;
  persistCritical();
  res._idempotency = { id, fingerprint };
  return true;
}

/** Store a successful response, or drop the pending record after an error. */
function finishIdempotency(res, status, body) {
  const pending = res._idempotency;
  if (!pending) return;
  res._idempotency = null;
  const records = ensureIdempotencyStore();
  const record = records[pending.id];
  if (!record || record.fingerprint !== pending.fingerprint) return;
  const ok = status >= 200 && status < 300;
  let serialized = "";
  try {
    serialized = JSON.stringify(body ?? null);
  } catch {
    serialized = "";
  }
  if (ok && Buffer.byteLength(serialized, "utf8") <= IDEMPOTENCY_MAX_RESPONSE_BYTES) {
    record.status = status;
    record.body = body ?? null;
    record.completedAt = new Date().toISOString();
    persistCritical();
    return;
  }
  // Never replay a large response or an error: the client may safely retry.
  delete records[pending.id];
  persist();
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
    availability: normalizeAvailability(clinician.availability),
    verification: ensureClinicianVerification(clinician),
  };
}

async function saveAvatarFile(kind, id, dataUrl) {
  const raw = String(dataUrl || "").trim();
  const match = raw.match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return { ok: false, error: "Use a PNG, JPEG or WebP photo." };
  }
  const subtype = match[2].toLowerCase() === "jpg" ? "jpeg" : match[2].toLowerCase();
  let buffer;
  try {
    buffer = Buffer.from(match[3].replace(/\s+/g, ""), "base64");
  } catch {
    return { ok: false, error: "That photo could not be decoded." };
  }
  if (!buffer.length) {
    return { ok: false, error: "That photo file looks empty." };
  }
  if (buffer.length > AVATAR_MAX_BYTES) {
    return { ok: false, error: "Choose a photo under 900 KB." };
  }
  const safeKind = String(kind || "user").replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "user";
  const safeId =
    String(id || "user")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 64) || "user";
  const filename = `${safeId}.${subtype === "jpeg" ? "jpg" : subtype}`;
  const key = `avatars/${safeKind}/${filename}`;
  if (S3_MEDIA.configured) {
    try {
      const uploaded = await S3_MEDIA.putObject({
        key,
        body: buffer,
        contentType: `image/${subtype}`,
      });
      if (!uploaded.ok) return { ok: false, error: "Photo storage is unavailable. Try again." };
      return {
        ok: true,
        key,
        photoUrl: S3_MEDIA.publicUrl(key) || `/media/${key}?v=${Date.now()}`,
      };
    } catch {
      return { ok: false, error: "Photo storage is unavailable. Try again." };
    }
  }
  const dir = join(MEDIA_ROOT, "avatars", safeKind);
  mkdirSync(dir, { recursive: true });
  const abs = join(dir, filename);
  writeFileSync(abs, buffer);
  return {
    ok: true,
    key,
    photoUrl: `/media/${key}?v=${Date.now()}`,
  };
}

/** Avatar object key for a wallet, including records saved before photoKey. */
function mediaKeyFromWallet(wallet) {
  const stored = String(wallet?.patient?.photoKey || "").trim().replace(/^\/+/, "");
  if (stored && !stored.includes("..")) return stored;
  const url = String(wallet?.patient?.photoUrl || "");
  const match = url.match(/^(?:https?:\/\/[^/]+)?\/media\/([^?#]+)/);
  if (!match) return "";
  try {
    const key = decodeURIComponent(match[1]);
    return key.includes("..") ? "" : key;
  } catch {
    return "";
  }
}

/**
 * Remove the patient's avatar before the wallet row disappears (L-26).
 * Best effort: a provider error is reported, not raised, so account deletion
 * still completes. The local file is removed even when S3 is configured so a
 * storage migration cannot leave a copy behind.
 */
async function eraseMediaKey(key) {
  if (!key) return { key: "", erased: false, error: "" };
  const errors = [];
  if (S3_MEDIA.configured) {
    try {
      const result = await S3_MEDIA.deleteObject(key);
      if (!result.ok) errors.push(result.error || "S3 delete failed.");
    } catch (error) {
      errors.push(error?.message || "S3 delete failed.");
    }
  }
  const abs = normalize(join(MEDIA_ROOT, key));
  const root = normalize(MEDIA_ROOT);
  if (abs.startsWith(root + "/") || abs.startsWith(root + "\\")) {
    try {
      if (existsSync(abs)) unlinkSync(abs);
    } catch (error) {
      errors.push(error?.message || "Local media delete failed.");
    }
  }
  if (errors.length) {
    process.stderr.write(`[media] avatar erase failed for ${key}: ${errors.join(" ")}\n`);
  }
  return { key, erased: errors.length === 0, error: errors.join(" ") };
}

async function erasePatientMedia(wallet) {
  return eraseMediaKey(mediaKeyFromWallet(wallet));
}

async function runMediaErasureSweep(now = Date.now()) {
  return retryMediaErasures({
    records: ensureMediaErasures(),
    now,
    erase: async (record) => {
      const result = await eraseMediaKey(record.key);
      return { ok: result.erased, error: result.error };
    },
    persist,
    log: (line) => process.stderr.write(`${line}\n`),
  });
}

async function serveMedia(req, res, urlPath) {
  const relative = decodeURIComponent(String(urlPath || "").replace(/^\/media\/?/, ""));
  if (!relative || relative.includes("\0") || relative.includes("..")) return false;
  const abs = normalize(join(MEDIA_ROOT, relative));
  const root = normalize(MEDIA_ROOT);
  if (abs === root || abs.startsWith(root + "/") || abs.startsWith(root + "\\")) {
    if (existsSync(abs) && statSync(abs).isFile()) {
      const type = MIME[extname(abs).toLowerCase()] || "application/octet-stream";
      const stats = statSync(abs);
      res.writeHead(200, {
        "Content-Type": type,
        "Content-Length": stats.size,
        "Cache-Control": "private, max-age=86400",
        ...securityHeaders({ production: PRODUCTION }),
        ...corsHeaders(req, ALLOWED_ORIGINS),
      });
      createReadStream(abs).pipe(res);
      return true;
    }
  }
  if (S3_MEDIA.configured) {
    try {
      const object = await S3_MEDIA.getObject(relative);
      if (object.ok) {
        const body = Buffer.from(await object.response.arrayBuffer());
        const type = object.response.headers.get("content-type") || "application/octet-stream";
        res.writeHead(200, {
          "Content-Type": type,
          "Content-Length": body.length,
          "Cache-Control": "private, max-age=86400",
          ...securityHeaders({ production: PRODUCTION }),
          ...corsHeaders(req, ALLOWED_ORIGINS),
        });
        res.end(body);
        return true;
      }
    } catch {
      // Fall through to the caller's 404; never leak provider details.
    }
  }
  return false;
}

function ensureAppointments() {
  if (!Array.isArray(store.appointments)) store.appointments = [];
}

function clinicianDisplayNameLocal(clinician) {
  const rawName = String(clinician?.fullName || "").trim();
  const title = String(clinician?.title || "").trim();
  if (title && !rawName.toLowerCase().startsWith(title.toLowerCase())) {
    return `${title} ${rawName}`.trim();
  }
  return rawName || title || "Doctor";
}

/**
 * Open booking slots for a clinician on one clinic day (WS-4).
 * Collects the appointments that already occupy a slot, then hands the
 * wall-clock maths to `availability.mjs`.
 */
function openSlotsFor(clinician, dayYmd) {
  ensureAppointments();
  const takenWhens = store.appointments
    .filter(
      (item) =>
        item.clinicianId === clinician.id &&
        ["negotiating", "approved", "pending"].includes(item.status),
    )
    .map((item) => item.when);
  return listOpenSlots({
    availability: normalizeAvailability(clinician.availability),
    dayYmd,
    takenWhens,
  });
}

function formatWhenLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || "");
  return date.toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function syncWalletAppointment(patientPhone) {
  const wallet = walletByPhone(patientPhone);
  if (!wallet) return;
  ensureAppointments();
  const upcoming = store.appointments
    .filter(
      (item) =>
        item.patientPhone === patientPhone &&
        ["negotiating", "approved"].includes(item.status) &&
        new Date(item.when).getTime() >= Date.now() - 60 * 60 * 1000,
    )
    .sort((a, b) => String(a.when).localeCompare(String(b.when)));
  const preferred =
    upcoming.find((item) => item.status === "approved") ||
    upcoming.find((item) => item.status === "negotiating") ||
    null;
  if (!preferred) {
    wallet.appointment = emptyAppointment();
    return;
  }
  wallet.appointment = {
    id: preferred.id,
    clinicianId: preferred.clinicianId,
    clinician: preferred.clinician,
    facility: preferred.facility,
    specialty: preferred.specialty || "",
    city: preferred.city || "",
    when: preferred.when,
    reason: preferred.reason,
    status: preferred.status,
    bookedAt: preferred.bookedAt,
    decidedAt: preferred.decidedAt || null,
    threadId: preferred.threadId || threadIdFor(patientPhone, preferred.clinicianId),
  };
}

function publicMessage(item) {
  return {
    id: item.id,
    threadId: item.threadId,
    sender: item.sender,
    body: item.body,
    kind: item.kind || "chat",
    meta: item.meta || null,
    createdAt: item.createdAt,
    readAt: item.readAt || null,
  };
}

const surveyTemplates = [
  {
    id: "symptom-intake",
    title: "Symptom intake",
    titleFr: "Bilan des symptômes",
    description: "Capture the main complaint, onset, and severity before the visit.",
    descriptionFr: "Recueille le motif principal, le début et la sévérité avant la visite.",
    questions: [
      {
        id: "main_problem",
        type: "text",
        label: "What is the main problem today?",
        labelFr: "Quel est le problème principal aujourd'hui ?",
        required: true,
      },
      {
        id: "onset",
        type: "single",
        label: "When did it start?",
        labelFr: "Quand cela a-t-il commencé ?",
        required: true,
        options: [
          { id: "today", label: "Today", labelFr: "Aujourd'hui" },
          { id: "1-3d", label: "1 to 3 days ago", labelFr: "Il y a 1 à 3 jours" },
          { id: "1w", label: "About a week", labelFr: "Environ une semaine" },
          { id: "longer", label: "Longer than a week", labelFr: "Plus d'une semaine" },
        ],
      },
      {
        id: "severity",
        type: "scale",
        label: "How severe is it right now? (0 = none, 10 = worst)",
        labelFr: "Quelle est la sévérité maintenant ? (0 = aucune, 10 = maximale)",
        required: true,
        min: 0,
        max: 10,
      },
      {
        id: "associated",
        type: "multi",
        label: "Any associated symptoms?",
        labelFr: "Y a-t-il des symptômes associés ?",
        required: false,
        options: [
          { id: "fever", label: "Fever", labelFr: "Fièvre" },
          { id: "nausea", label: "Nausea", labelFr: "Nausées" },
          { id: "fatigue", label: "Fatigue", labelFr: "Fatigue" },
          { id: "dizziness", label: "Dizziness", labelFr: "Vertiges" },
          { id: "none", label: "None of these", labelFr: "Aucun de ceux-ci" },
        ],
      },
    ],
  },
  {
    id: "pain-assessment",
    title: "Pain assessment",
    titleFr: "Évaluation de la douleur",
    description: "Locate and characterize pain to guide the clinical exam.",
    descriptionFr: "Localise et caractérise la douleur pour guider l'examen clinique.",
    questions: [
      {
        id: "location",
        type: "text",
        label: "Where is the pain located?",
        labelFr: "Où se situe la douleur ?",
        required: true,
      },
      {
        id: "character",
        type: "single",
        label: "How would you describe the pain?",
        labelFr: "Comment décririez-vous la douleur ?",
        required: true,
        options: [
          { id: "sharp", label: "Sharp / stabbing", labelFr: "Aiguë / en coup de poignard" },
          { id: "dull", label: "Dull / aching", labelFr: "Sourde / lancinante" },
          { id: "burning", label: "Burning", labelFr: "Brûlure" },
          { id: "pressure", label: "Pressure / squeezing", labelFr: "Pression / serrement" },
        ],
      },
      {
        id: "intensity",
        type: "scale",
        label: "Pain intensity (0 to 10)",
        labelFr: "Intensité de la douleur (0 à 10)",
        required: true,
        min: 0,
        max: 10,
      },
      {
        id: "worsens",
        type: "multi",
        label: "What makes it worse?",
        labelFr: "Qu'est-ce qui l'aggrave ?",
        required: false,
        options: [
          { id: "movement", label: "Movement", labelFr: "Le mouvement" },
          { id: "rest", label: "Rest", labelFr: "Le repos" },
          { id: "eating", label: "Eating", labelFr: "Manger" },
          { id: "breathing", label: "Breathing deeply", labelFr: "Respirer profondément" },
          { id: "unknown", label: "Not sure", labelFr: "Je ne sais pas" },
        ],
      },
    ],
  },
  {
    id: "respiratory-check",
    title: "Respiratory check",
    titleFr: "Bilan respiratoire",
    description: "Screen cough, breathing difficulty, and red-flag signs.",
    descriptionFr: "Évalue la toux, la gêne respiratoire et les signes d'alerte.",
    questions: [
      {
        id: "cough",
        type: "single",
        label: "Do you have a cough?",
        labelFr: "Avez-vous de la toux ?",
        required: true,
        options: [
          { id: "no", label: "No", labelFr: "Non" },
          { id: "dry", label: "Yes, dry", labelFr: "Oui, sèche" },
          { id: "productive", label: "Yes, with mucus", labelFr: "Oui, avec mucosités" },
        ],
      },
      {
        id: "breathing",
        type: "single",
        label: "Is breathing difficult?",
        labelFr: "La respiration est-elle difficile ?",
        required: true,
        options: [
          { id: "no", label: "No", labelFr: "Non" },
          { id: "mild", label: "Mild", labelFr: "Légère" },
          { id: "moderate", label: "Moderate", labelFr: "Modérée" },
          { id: "severe", label: "Severe", labelFr: "Sévère" },
        ],
      },
      {
        id: "flags",
        type: "multi",
        label: "Any of these symptoms?",
        labelFr: "Avez-vous l'un de ces symptômes ?",
        required: false,
        options: [
          { id: "chest_pain", label: "Chest pain", labelFr: "Douleur thoracique" },
          { id: "fever", label: "Fever", labelFr: "Fièvre" },
          { id: "wheeze", label: "Wheezing", labelFr: "Sifflements" },
          { id: "blood", label: "Blood in sputum", labelFr: "Sang dans les crachats" },
          { id: "none", label: "None", labelFr: "Aucun" },
        ],
      },
      {
        id: "duration_note",
        type: "text",
        label: "Anything else your doctor should know?",
        labelFr: "Autre chose que votre médecin devrait savoir ?",
        required: false,
      },
    ],
  },
  {
    id: "digestive-symptoms",
    title: "Digestive symptoms",
    titleFr: "Symptômes digestifs",
    description: "Clarify abdominal discomfort, appetite, and stool changes.",
    descriptionFr: "Précise les gênes abdominales, l'appétit et les changements de selles.",
    questions: [
      {
        id: "abdomen",
        type: "single",
        label: "Abdominal pain or discomfort?",
        labelFr: "Douleur ou gêne abdominale ?",
        required: true,
        options: [
          { id: "none", label: "None", labelFr: "Aucune" },
          { id: "upper", label: "Upper abdomen", labelFr: "Haut de l'abdomen" },
          { id: "lower", label: "Lower abdomen", labelFr: "Bas de l'abdomen" },
          { id: "general", label: "All over", labelFr: "Partout" },
        ],
      },
      {
        id: "appetite",
        type: "single",
        label: "How is your appetite?",
        labelFr: "Comment est votre appétit ?",
        required: true,
        options: [
          { id: "normal", label: "Normal", labelFr: "Normal" },
          { id: "reduced", label: "Reduced", labelFr: "Diminué" },
          { id: "none", label: "Almost none", labelFr: "Presque aucun" },
        ],
      },
      {
        id: "stool",
        type: "multi",
        label: "Any stool changes?",
        labelFr: "Changements de selles ?",
        required: false,
        options: [
          { id: "diarrhea", label: "Diarrhea", labelFr: "Diarrhée" },
          { id: "constipation", label: "Constipation", labelFr: "Constipation" },
          { id: "blood", label: "Blood in stool", labelFr: "Sang dans les selles" },
          { id: "none", label: "No change", labelFr: "Pas de changement" },
        ],
      },
      {
        id: "note",
        type: "text",
        label: "Describe what you notice most",
        labelFr: "Décrivez ce que vous remarquez le plus",
        required: false,
      },
    ],
  },
  {
    id: "med-side-effects",
    title: "Medication side effects",
    titleFr: "Effets indésirables des médicaments",
    description: "Check how current medicines are tolerated.",
    descriptionFr: "Vérifie comment les médicaments actuels sont tolérés.",
    questions: [
      {
        id: "taking_as_prescribed",
        type: "single",
        label: "Are you taking medicines as prescribed?",
        labelFr: "Prenez-vous les médicaments comme prescrit ?",
        required: true,
        options: [
          { id: "yes", label: "Yes", labelFr: "Oui" },
          { id: "mostly", label: "Mostly", labelFr: "Presque" },
          { id: "no", label: "No", labelFr: "Non" },
        ],
      },
      {
        id: "effects",
        type: "multi",
        label: "Any side effects?",
        labelFr: "Y a-t-il des effets indésirables ?",
        required: false,
        options: [
          { id: "nausea", label: "Nausea", labelFr: "Nausées" },
          { id: "rash", label: "Rash / itch", labelFr: "Éruption / démangeaisons" },
          { id: "drowsiness", label: "Drowsiness", labelFr: "Somnolence" },
          { id: "stomach", label: "Stomach upset", labelFr: "Maux d'estomac" },
          { id: "none", label: "None", labelFr: "Aucun" },
        ],
      },
      {
        id: "details",
        type: "text",
        label: "Describe the side effect or missed doses",
        labelFr: "Décrivez l'effet indésirable ou les doses manquées",
        required: false,
      },
    ],
  },
  {
    id: "visit-followup",
    title: "Visit follow-up",
    titleFr: "Suivi après consultation",
    description: "See how the patient feels after the last visit or treatment.",
    descriptionFr: "Voir comment le patient se sent après la dernière visite ou le traitement.",
    questions: [
      {
        id: "improvement",
        type: "single",
        label: "Compared with your last visit, how do you feel?",
        labelFr: "Par rapport à votre dernière visite, comment vous sentez-vous ?",
        required: true,
        options: [
          { id: "better", label: "Better", labelFr: "Mieux" },
          { id: "same", label: "About the same", labelFr: "À peu près pareil" },
          { id: "worse", label: "Worse", labelFr: "Moins bien" },
        ],
      },
      {
        id: "plan_followed",
        type: "single",
        label: "Were you able to follow the care plan?",
        labelFr: "Avez-vous pu suivre le plan de soins ?",
        required: true,
        options: [
          { id: "yes", label: "Yes", labelFr: "Oui" },
          { id: "partial", label: "Partly", labelFr: "En partie" },
          { id: "no", label: "No", labelFr: "Non" },
        ],
      },
      {
        id: "concern",
        type: "text",
        label: "What still concerns you most?",
        labelFr: "Qu'est-ce qui vous préoccupe encore le plus ?",
        required: false,
      },
    ],
  },
];

function findSurveyTemplate(formId) {
  return surveyTemplates.find((item) => item.id === formId) || null;
}

function publicSurveyTemplate(item) {
  return {
    id: item.id,
    title: item.title,
    titleFr: item.titleFr,
    description: item.description,
    descriptionFr: item.descriptionFr,
    questions: item.questions.map((question) => ({
      id: question.id,
      type: question.type,
      label: question.label,
      labelFr: question.labelFr,
      required: Boolean(question.required),
      min: question.min ?? null,
      max: question.max ?? null,
      options: Array.isArray(question.options)
        ? question.options.map((option) => ({
            id: option.id,
            label: option.label,
            labelFr: option.labelFr,
          }))
        : null,
    })),
  };
}

function normalizeSurveyAnswers(template, rawAnswers) {
  const answers = rawAnswers && typeof rawAnswers === "object" ? rawAnswers : {};
  const normalized = {};
  for (const question of template.questions) {
    const value = answers[question.id];
    if (question.type === "multi") {
      const list = Array.isArray(value)
        ? value.map((item) => String(item)).filter(Boolean)
        : [];
      const allowed = new Set((question.options || []).map((item) => item.id));
      normalized[question.id] = list.filter((item) => allowed.has(item));
      if (question.required && normalized[question.id].length === 0) {
        return { error: `Answer required: ${question.label}` };
      }
      continue;
    }
    if (question.type === "scale") {
      const num = Number(value);
      const min = Number(question.min ?? 0);
      const max = Number(question.max ?? 10);
      if (question.required && (value === undefined || value === null || value === "")) {
        return { error: `Answer required: ${question.label}` };
      }
      if (value !== undefined && value !== null && value !== "") {
        if (!Number.isFinite(num) || num < min || num > max) {
          return { error: `Use a number from ${min} to ${max} for: ${question.label}` };
        }
        normalized[question.id] = num;
      } else {
        normalized[question.id] = null;
      }
      continue;
    }
    if (question.type === "single") {
      const choice = value == null ? "" : String(value);
      const allowed = new Set((question.options || []).map((item) => item.id));
      if (question.required && !choice) {
        return { error: `Answer required: ${question.label}` };
      }
      if (choice && !allowed.has(choice)) {
        return { error: `Invalid choice for: ${question.label}` };
      }
      normalized[question.id] = choice || null;
      continue;
    }
    const text = value == null ? "" : String(value).trim();
    if (question.required && !text) {
      return { error: `Answer required: ${question.label}` };
    }
    if (text.length > 1000) {
      return { error: `Keep answers under 1000 characters: ${question.label}` };
    }
    normalized[question.id] = text || null;
  }
  return { answers: normalized };
}

function formatSurveyAnswerSummary(template, answers) {
  const lines = [];
  for (const question of template.questions) {
    const value = answers[question.id];
    let display = "Not answered";
    if (question.type === "multi" && Array.isArray(value)) {
      const labels = (question.options || [])
        .filter((option) => value.includes(option.id))
        .map((option) => option.label);
      display = labels.length ? labels.join(", ") : "None selected";
    } else if (question.type === "single") {
      const match = (question.options || []).find((option) => option.id === value);
      display = match?.label || (value ? String(value) : "Not answered");
    } else if (question.type === "scale") {
      display = value == null ? "Not answered" : String(value);
    } else if (value) {
      display = String(value);
    }
    lines.push(`${question.label}: ${display}`);
  }
  return lines.join("\n");
}

function parseThreadParticipants(threadId) {
  if (!String(threadId || "").startsWith("th-")) return null;
  const rest = threadId.slice(3);
  const clinicianMatch = Object.values(store.clinicians || {}).find((item) =>
    rest.endsWith(`-${item.id}`),
  );
  if (!clinicianMatch) return null;
  const patientPhone = rest.slice(0, rest.length - clinicianMatch.id.length - 1);
  if (!patientPhone) return null;
  return { patientPhone, clinicianId: clinicianMatch.id, clinician: clinicianMatch };
}

function canClinicianMessagePatient(clinicianId, patientPhone) {
  return Boolean(
    activeCareLink(clinicianId, patientPhone) ||
      messagesForThread(threadIdFor(patientPhone, clinicianId)).length > 0 ||
      walletByPhone(patientPhone)?.appointment?.clinicianId === clinicianId ||
      activeNegotiation(patientPhone, clinicianId),
  );
}

function postAvailabilityMessage({
  patientPhone,
  clinicianId,
  sender,
  body,
  appointmentId,
  action,
  when,
}) {
  ensureMessages();
  const message = {
    id: randomUUID(),
    threadId: threadIdFor(patientPhone, clinicianId),
    clinicianId,
    patientPhone,
    sender,
    body,
    kind: "availability",
    meta: {
      appointmentId,
      action,
      when: when || null,
    },
    createdAt: new Date().toISOString(),
    readAt: null,
  };
  store.messages.unshift(message);
  return message;
}

function activeNegotiation(patientPhone, clinicianId) {
  ensureAppointments();
  return (
    store.appointments.find(
      (item) =>
        item.patientPhone === patientPhone &&
        item.clinicianId === clinicianId &&
        item.status === "negotiating",
    ) || null
  );
}


const careFacilities = [
  {
    id: "fac-deido",
    name: "Deido Health Centre",
    kind: "clinic",
    specialty: "Primary care",
    city: "Douala",
    address: "Boulevard de la République, Deido",
    phone: "677000100",
    hours: "Mon-Sat 08:00-18:00",
    waitMinutes: 25,
    acceptsWalkIn: true,
  },
  {
    id: "fac-bonanjo-lab",
    name: "Bonanjo Laboratory",
    kind: "lab",
    specialty: "Clinical laboratory",
    city: "Douala",
    address: "Rue Joss, Bonanjo",
    phone: "677000300",
    hours: "Mon-Fri 07:30-16:00",
    waitMinutes: 40,
    acceptsWalkIn: true,
  },
  {
    id: "fac-deido-pharm",
    name: "Deido Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Douala",
    address: "Marché Deido",
    phone: "677000200",
    hours: "Daily 08:00-21:00",
    waitMinutes: 10,
    acceptsWalkIn: true,
  },
  {
    id: "fac-akwa-urgent",
    name: "Akwa Urgent Care",
    kind: "urgent",
    specialty: "Urgent care",
    city: "Douala",
    address: "Avenue de la Liberté, Akwa",
    phone: "677000500",
    hours: "Open 24 hours",
    waitMinutes: 55,
    acceptsWalkIn: true,
  },
  {
    id: "fac-laquintinie",
    name: "Laquintinie Hospital",
    kind: "hospital",
    specialty: "Hospital",
    city: "Douala",
    address: "Boulevard de la Réunification",
    phone: "677000600",
    hours: "Open 24 hours",
    waitMinutes: 90,
    acceptsWalkIn: true,
  },
];

function ensureRefills() {
  if (!Array.isArray(store.refillRequests)) store.refillRequests = [];
}

function ensureLabOrders() {
  if (!Array.isArray(store.labOrders)) store.labOrders = [];
}

function ensureReferrals() {
  if (!Array.isArray(store.referrals)) store.referrals = [];
}

function buildReminders(wallet) {
  const reminders = [];
  const appointment = wallet.appointment;
  if (
    appointment &&
    appointment.id !== "none" &&
    !String(appointment.reason || "").toLowerCase().includes("no appointment")
  ) {
    reminders.push({
      id: `rem-appt-${appointment.id}`,
      kind: "appointment",
      title: "Upcoming visit",
      body: `${appointment.clinician} · ${appointment.reason}`,
      when: appointment.when,
      route: "/visits",
    });
  }
  for (const item of wallet.records || []) {
    if (item.kind === "prescription") {
      reminders.push({
        id: `rem-rx-${item.id}`,
        kind: "medication",
        title: "Medication",
        body: `${item.title} · ${item.subtitle || "Follow prescribed dose"}`,
        when: item.date,
        route: "/medications",
      });
    }
    if (item.kind === "lab") {
      reminders.push({
        id: `rem-lab-${item.id}`,
        kind: "result",
        title: "Test result ready",
        body: item.title,
        when: item.date,
        route: "/results",
      });
    }
  }
  return reminders.slice(0, 6);
}

function reindexUsernames() {
  usernameIndex.rebuild(store.wallets);
}

function walletByUsername(value) {
  const key = normalizeUsername(value);
  if (!key) return null;
  const cached = usernameIndex.get(key);
  if (cached && store.wallets?.[cached]?.auth?.pinHash) return store.wallets[cached];
  for (const [mapKey, wallet] of Object.entries(store.wallets || {})) {
    if (normalizeUsername(wallet?.patient?.username) === key && wallet?.auth?.pinHash) {
      usernameIndex.set(key, mapKey);
      return wallet;
    }
  }
  return null;
}

function invalidateCareLinkIndex() {
  careLinkIndex = null;
}

function patientCareTeam(patientPhone) {
  const links = (store.careLinks || []).filter(
    (item) => item.patientPhone === patientPhone && item.status === "active",
  );
  const byId = new Map();
  for (const link of links) {
    const clinician = findClinicianById(link.clinicianId);
    if (!clinician) continue;
    byId.set(clinician.id, {
      ...clinicianPublic(clinician),
      relationship: link.relationship,
      linkedAt: link.linkedAt,
      source: "careLink",
    });
  }
  const wallet = walletByPhone(patientPhone);
  if (wallet?.appointment?.clinicianId) {
    const clinician = findClinicianById(wallet.appointment.clinicianId);
    if (clinician && !byId.has(clinician.id)) {
      byId.set(clinician.id, {
        ...clinicianPublic(clinician),
        relationship: "scheduled",
        linkedAt: wallet.appointment.bookedAt || null,
        source: "appointment",
      });
    }
  }
  for (const grant of wallet?.consents || []) {
    if (grant.status !== "active") continue;
    if (String(grant.role || "").toLowerCase() !== "doctor") continue;
    const match = Object.values(store.clinicians || {}).find(
      (item) =>
        item.role === "doctor" &&
        String(item.fullName || "").toLowerCase() ===
          String(grant.providerName || "").toLowerCase(),
    );
    if (match && !byId.has(match.id)) {
      byId.set(match.id, {
        ...clinicianPublic(match),
        relationship: "consent",
        linkedAt: grant.grantedAt || null,
        source: "consent",
      });
    }
  }
  return [...byId.values()].sort((a, b) =>
    String(a.fullName).localeCompare(String(b.fullName)),
  );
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
  if (activeNegotiation(patientPhone, clinicianId)) return true;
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
  ensureAppointments();
  const phones = new Set(
    store.messages
      .filter((item) => item.clinicianId === clinicianId)
      .map((item) => item.patientPhone),
  );
  for (const link of linksForClinician(clinicianId)) {
    if (link.status === "active") phones.add(link.patientPhone);
  }
  for (const item of store.appointments) {
    if (
      item.clinicianId === clinicianId &&
      ["negotiating", "approved"].includes(item.status)
    ) {
      phones.add(item.patientPhone);
    }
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
  const seeds = DEMO_CLINICIANS ? Object.entries(seedProviders) : [];
  let changed = false;
  for (const [username, seed] of seeds) {
    if (store.clinicians[username]) continue;
    store.clinicians[username] = {
      id: `clin-${username}`,
      username,
      pinHash: hashPinSync(seed.pin, PIN_PEPPER),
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
      availability: seed.role === "doctor" ? defaultAvailability() : null,
      createdAt: new Date().toISOString(),
    };
    changed = true;
  }
  for (const clinician of Object.values(store.clinicians || {})) {
    if (clinician.role === "doctor" && !clinician.availability) {
      clinician.availability = defaultAvailability();
      changed = true;
    }
  }
  if (SEED_DEMO && walletByPhone("677124408")?.patient) {
    const hasDemoLink = (store.careLinks || []).some(
      (item) =>
        item.clinicianId === "clin-nkomo" &&
        item.patientPhone === "677124408" &&
        item.status === "active",
    );
    if (!hasDemoLink) {
      store.careLinks.unshift({
        id: "link-demo-amina-nkomo",
        clinicianId: "clin-nkomo",
        patientPhone: "677124408",
        relationship: "attending",
        notes: "Hypertension follow-up panel",
        shareCode: "SH-DEMO-AMINA",
        status: "active",
        linkedAt: "2026-08-12T10:20:00.000Z",
      });
      changed = true;
    }
    const demoWallet = walletByPhone("677124408");
    const patient = normalizePatientRecord(demoWallet.patient);
    if (!patient.certifications?.bloodType && patient.bloodType) {
      patient.certifications = {
        ...structuredClone(demoPatient.certifications || {}),
        ...patient.certifications,
      };
      demoWallet.patient = patient;
      changed = true;
    } else if (demoWallet.patient !== patient) {
      demoWallet.patient = patient;
      changed = true;
    }
  }
  if (changed) persist();
}

function clinicianByToken(token) {
  const session = sessionForToken(token, "provider");
  if (!session) return null;
  return store.clinicians[session.accountId] || null;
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

function requireAdmin(req, res) {
  const clinician = requireClinicianAuth(req, res);
  if (!clinician) return null;
  if (clinician.role !== "admin") {
    send(res, 403, { error: "Administrator access only." });
    return null;
  }
  return clinician;
}

/**
 * A care link only grants access while the patient's own consent is live.
 * Revoking or letting the grant expire in the wallet closes the door even
 * though the link still says "active" (cahier des charges §7).
 */
function liveCareLinksForClinician(clinicianId) {
  return linksForClinician(clinicianId).filter((item) =>
    careLinkIsLive(item, walletByPhone(item.patientPhone)),
  );
}

function activeCareLink(clinicianId, patientPhone) {
  return liveCareLinksForClinician(clinicianId).find((item) => item.patientPhone === patientPhone);
}

/**
 * A relationship that was opened with consent and has not been ended. Messaging
 * survives an expired grant on purpose: the reminder that tells the patient to
 * renew is the one message that must still get through after access lapses.
 */
function careRelationshipExists(clinicianId, patientPhone) {
  return linksForClinician(clinicianId).some(
    (item) => item.patientPhone === patientPhone && item.status !== "ended",
  );
}

function linksForClinician(clinicianId) {
  if (!careLinkIndex) {
    careLinkIndex = new Map();
    for (const link of store.careLinks || []) {
      if (!careLinkIndex.has(link.clinicianId)) careLinkIndex.set(link.clinicianId, []);
      careLinkIndex.get(link.clinicianId).push(link);
    }
  }
  return careLinkIndex.get(clinicianId) || [];
}

/**
 * One reminder, three destinations: the in-app thread, SMS, and email when the
 * wallet has one. Shared by the doctor's button and the unattended sweep so the
 * copy, the audit line and the delivery receipt can never drift apart.
 *
 * The delivery never throws (`notify.mjs` contract); callers persist.
 */
async function deliverRenewalReminder({ clinician, link, wallet, grant, auto = false }) {
  const reminder = buildRenewalReminder({
    patientName: wallet.patient.fullName || "",
    doctorName: clinicianDisplayName(clinician),
    expiresAt: grant?.expiresAt || "",
    language: wallet.patient.language,
  });
  const channels = patientChannels(wallet);
  const phone = normalizePhone(link.patientPhone) || channels.phone;

  // The in-app copy is the same text, so the two never disagree.
  ensureMessages();
  const message = {
    id: randomUUID(),
    threadId: threadIdFor(link.patientPhone, clinician.id),
    clinicianId: clinician.id,
    patientPhone: link.patientPhone,
    sender: "clinician",
    body: reminder.sms,
    createdAt: new Date().toISOString(),
    readAt: null,
  };
  store.messages.push(message);

  // Live mode writes durable rows and returns without waiting on a gateway.
  // Log mode keeps the old synchronous shape so local tests see `provider: log`.
  const tasks = [];
  if (NOTIFY_MODE === "live") {
    if (phone) {
      queueOutbox({
        channel: "sms",
        to: phone,
        text: reminder.sms,
        kind: "renewal",
        walletPhone: link.patientPhone,
        actor: clinicianDisplayName(clinician),
      });
      tasks.push({
        channel: "sms",
        provider: "queued",
        maskedDest: maskDestination("phone", phone),
        ok: true,
        queued: true,
      });
    }
    if (channels.email) {
      queueOutbox({
        channel: "email",
        to: channels.email,
        subject: reminder.subject,
        text: reminder.text,
        kind: "renewal",
        walletPhone: link.patientPhone,
        actor: clinicianDisplayName(clinician),
      });
      tasks.push({
        channel: "email",
        provider: "queued",
        maskedDest: maskDestination("email", channels.email),
        ok: true,
        queued: true,
      });
    }
  } else {
    if (phone) {
      tasks.push(
        sendSmsLive({ to: phone, message: reminder.sms }).then((result) => ({
          channel: "sms",
          provider: result.provider,
          maskedDest: maskDestination("phone", phone),
          ok: result.ok,
          error: result.error,
        })),
      );
    }
    if (channels.email) {
      tasks.push(
        sendEmailLive({
          to: channels.email,
          subject: reminder.subject,
          text: reminder.text,
        }).then((result) => ({
          channel: "email",
          provider: result.provider,
          maskedDest: maskDestination("email", channels.email),
          ok: result.ok,
          error: result.error,
        })),
      );
    }
  }
  const attempts = await Promise.all(tasks);

  link.lastReminderAt = new Date().toISOString();
  if (auto) {
    // Remember which expiry was chased, so one grant window is never texted twice.
    link.autoReminderFor = String(grant?.expiresAt || "");
    link.autoReminderAt = link.lastReminderAt;
  }
  // Log mode reports ok without sending anything, so it must not be written
  // into the audit trail as a delivery.
  const reached = attempts
    .filter((item) => item.ok && item.provider !== "log" && !item.queued)
    .map((item) => item.channel);
  const queued = attempts.filter((item) => item.queued).map((item) => item.channel);
  const delivery = [
    reached.length ? `app, ${reached.join(", ")}` : "app only",
    queued.length ? `queued: ${queued.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  addLog(
    wallet,
    clinicianDisplayName(clinician),
    `${auto ? "Automatic renewal" : "Renewal"} reminder sent (${delivery})`,
  );
  return { message, attempts, remindedAt: link.lastReminderAt, language: reminder.language };
}

/**
 * The unattended half: chase every live grant that is about to expire, at most
 * once per expiry window, without a doctor clicking anything. Started by a
 * timer at boot and callable on demand through the admin route, so an operator
 * can nudge patients without waiting for the interval.
 */
let reminderSweepRunning = false;

async function runReminderSweep(now = Date.now()) {
  // A slow sweep must not overlap the next timer tick: the same link would be
  // read before its `autoReminderFor` marker is written and texted twice.
  if (reminderSweepRunning) {
    return { checked: 0, skipped: 0, sent: [], busy: true };
  }
  reminderSweepRunning = true;
  try {
    const links = Array.isArray(store.careLinks) ? [...store.careLinks] : [];
    const sent = [];
    let skipped = 0;
    for (const link of links) {
      if (String(link.status || "").toLowerCase() !== "active") {
        skipped++;
        continue;
      }
      const wallet = walletByPhone(link.patientPhone);
      const grant = wallet?.patient ? grantForCareLink(link, wallet) : null;
      if (
        !shouldAutoRemind({
          grant,
          lastAutoReminderFor: link.autoReminderFor,
          lastReminderAt: link.lastReminderAt,
          now,
        })
      ) {
        skipped++;
        continue;
      }
      const clinician = findClinicianById(link.clinicianId);
      if (!clinician) {
        skipped++;
        continue;
      }
      try {
        const result = await deliverRenewalReminder({ clinician, link, wallet, grant, auto: true });
        sent.push({
          linkId: link.id,
          patientPhone: link.patientPhone,
          language: result.language,
          channels: describeDelivery(result.attempts).map((item) => item.channel),
          remindedAt: result.remindedAt,
        });
      } catch (error) {
        skipped++;
        process.stderr.write(
          `[reminders] could not remind patient ${link.patientPhone}: ${error?.message || error}\n`,
        );
      }
    }
    if (sent.length) await persistAtomicNow();
    return { checked: links.length, skipped, sent, busy: false };
  } finally {
    reminderSweepRunning = false;
  }
}

/**
 * Phase 4 / P1-10: one reminder per approved visit, about 24 h ahead. Quiet
 * hours defer the outbox row instead of dropping it, and a visit with a
 * registered device is sent over push; without one it falls back to SMS.
 */
let appointmentSweepRunning = false;

async function runAppointmentReminderSweep(now = Date.now()) {
  if (appointmentSweepRunning) {
    return { checked: 0, queued: 0, skipped: 0, busy: true };
  }
  appointmentSweepRunning = true;
  try {
    ensureAppointments();
    const report = { checked: 0, queued: 0, skipped: 0 };
    let changed = false;
    for (const appointment of store.appointments) {
      if (!appointmentReminderDue(appointment, now)) continue;
      report.checked += 1;
      const phone = normalizePhone(appointment.patientPhone);
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        report.skipped += 1;
        continue;
      }
      const marker = appointmentReminderMarker(appointment);
      if (appointment.reminderFor === marker) {
        report.skipped += 1;
        continue;
      }
      const prefs = normalizeNotificationPrefs(wallet.patient.notificationPrefs);
      if (!prefs.appointmentReminders) {
        report.skipped += 1;
        continue;
      }
      const sendAt = quietDeferralMs(now, prefs);
      if (sendAt >= Date.parse(String(appointment.when || ""))) {
        // Deferring past the visit itself makes the reminder useless.
        report.skipped += 1;
        continue;
      }
      const template = appointmentReminderTemplate({
        language: wallet.patient.language,
        patientName: wallet.patient.fullName,
        clinicianName: appointment.clinician,
        facility: appointment.facility,
        when: appointment.when,
        timeZone: prefs.timeZone,
      });
      const tokens = ensurePushTokens().filter(
        (item) => normalizePhone(item.patientPhone) === phone && item.token,
      );
      if (tokens.length) {
        for (const item of tokens) {
          queueOutbox({
            channel: "push",
            to: item.token,
            subject: template.title,
            text: template.body,
            kind: "appointment",
            walletPhone: phone,
            actor: "Samba Health",
            notBefore: sendAt,
          });
          report.queued += 1;
        }
      } else {
        queueOutbox({
          channel: "sms",
          to: phone,
          text: template.sms,
          kind: "appointment",
          walletPhone: phone,
          actor: "Samba Health",
          notBefore: sendAt,
        });
        report.queued += 1;
      }
      appointment.reminderFor = marker;
      appointment.reminderAt = new Date(now).toISOString();
      appointment.reminderSendAt = new Date(sendAt).toISOString();
      changed = true;
    }
    if (changed) {
      await persistAtomicNow();
      await drainOutbox();
    }
    return report;
  } finally {
    appointmentSweepRunning = false;
  }
}

function ageFromBirthDate(birthDate) {
  const raw = String(birthDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const born = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const month = now.getUTCMonth() - born.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function allWallets() {
  return Object.values(store.wallets || {});
}

function walletByPhone(phone) {
  return store.wallets[phone] || null;
}

function walletByToken(token) {
  const session = sessionForToken(token, "patient");
  if (!session) return null;
  return store.wallets[session.accountId] || null;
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

function ensureAuditChain(wallet) {
  if (!Array.isArray(wallet.audit)) {
    wallet.audit = backfillAuditChain(wallet.logs, { patientName: wallet.patient?.fullName });
  }
  return wallet.audit;
}

function addLog(wallet, actor, action) {
  if (!Array.isArray(wallet.logs)) wallet.logs = [];
  ensureAuditChain(wallet);
  // The chain survives deletion, so it must not carry the patient's name.
  const auditActor = actor && actor === wallet.patient?.fullName ? "Patient" : actor;
  const event = appendAuditEvent(wallet.audit, { actor: auditActor, action });
  wallet.logs.unshift({
    id: randomUUID(),
    actor,
    action,
    at: event.at,
    pending: false,
    auditId: event.id,
    auditHash: event.hash,
  });
}

function demoClinicalRecords() {
  return [
    {
      id: "v-1",
      kind: "visit",
      title: "Follow-up consultation",
      subtitle: "Hypertension",
      facility: "Deido Health Centre",
      actor: "Dr. Samuel Nkomo",
      date: "2026-08-12T10:15:00.000Z",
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
      date: "2026-08-12T10:40:00.000Z",
      summary:
        "Antihypertensive. Take every morning, with or without food. Do not stop without clinical advice.",
      hash: "0x91c2…aa04",
      details: {
        Dose: "5 mg once daily",
        Duration: "30 days",
        Refill: "Once",
        Status: "Active",
      },
    },
    {
      id: "l-1",
      kind: "lab",
      title: "Renal panel and electrolytes",
      subtitle: "Creatinine within range",
      facility: "Bonanjo Laboratory",
      actor: "Bonanjo Lab",
      date: "2026-08-13T08:20:00.000Z",
      summary:
        "Creatinine and potassium are within expected values. Current treatment can continue.",
      hash: "0xb77e…19d0",
      details: {
        Creatinine: "78 umol/L (range 45-90)",
        Potassium: "4.1 mmol/L",
        Sodium: "139 mmol/L",
      },
    },
    {
      id: "rad-1",
      kind: "radiology",
      title: "Chest X-ray",
      subtitle: "No acute cardiopulmonary process",
      facility: "Deido Imaging Centre",
      actor: "Dr. Paul Essomba",
      date: "2026-08-14T11:10:00.000Z",
      summary:
        "PA chest radiograph shows clear lungs and a normal cardiac silhouette. No fracture or pleural effusion.",
      hash: "0xc91a…44e2",
      details: {
        Modality: "XR",
        Region: "Chest",
        Impression: "Normal study",
      },
    },
    {
      id: "vx-1",
      kind: "vaccine",
      title: "Tetanus toxoid booster",
      subtitle: "Booster dose",
      facility: "Deido Health Centre",
      actor: "Nurse Grace Ewane",
      date: "2026-05-09T14:00:00.000Z",
      summary: "Booster given with no incident. Next dose per national schedule.",
      hash: "0x22d1…f80a",
      details: {
        Vaccine: "Tetanus toxoid",
        Dose: "Booster",
      },
    },
  ];
}

function ensureWalletClinicalRecords(wallet) {
  if (!wallet?.patient) return false;
  if (!Array.isArray(wallet.records)) wallet.records = [];
  const phone = wallet.auth?.phone || normalizePhone(wallet.patient.phone);
  const isDemo =
    phone === "677124408" ||
    String(wallet.patient.sambaId || "") === "SH-CM-2026-004821" ||
    String(wallet.patient.username || "").toLowerCase() === "amina";
  if (!isDemo) return false;
  const hasRx = wallet.records.some((item) => item.kind === "prescription");
  if (hasRx && wallet.records.length > 0) return false;
  const seeded = demoClinicalRecords();
  const existingIds = new Set(wallet.records.map((item) => item.id));
  for (const item of seeded) {
    if (!existingIds.has(item.id)) {
      wallet.records.push(item);
    }
  }
  wallet.records.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  return true;
}

function ensureBilling() {
  if (!store.billing || typeof store.billing !== "object") {
    store.billing = { accounts: [], payments: [], preferences: {} };
  }
  if (!Array.isArray(store.billing.accounts)) store.billing.accounts = [];
  if (!Array.isArray(store.billing.payments)) store.billing.payments = [];
  if (!store.billing.preferences || typeof store.billing.preferences !== "object") {
    store.billing.preferences = {};
  }
}

function money(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function formatXaf(amount) {
  return `${money(amount).toLocaleString("en-US")} XAF`;
}

function seedBillingForPatient(phone, patientName) {
  ensureBilling();
  const existing = store.billing.accounts.some((item) => item.patientPhone === phone);
  if (existing) return;
  const now = Date.now();
  const accounts = [
    {
      id: `va-${phone}-1`,
      patientPhone: phone,
      patientName: patientName || "Patient",
      visitLabel: "Consultation - blood pressure follow-up",
      facility: "Deido Health Centre",
      serviceDate: new Date(now - 12 * 86400000).toISOString().slice(0, 10),
      statementDate: new Date(now - 5 * 86400000).toISOString().slice(0, 10),
      dueDate: new Date(now + 20 * 86400000).toISOString().slice(0, 10),
      guarantorName: patientName || "Patient",
      status: "open",
      charges: [
        { id: "ch1", label: "Consultation fee", amount: 15000 },
        { id: "ch2", label: "Nursing vital signs", amount: 3500 },
      ],
      insurancePaid: 8000,
      adjustments: 0,
      paid: 0,
    },
    {
      id: `va-${phone}-2`,
      patientPhone: phone,
      patientName: patientName || "Patient",
      visitLabel: "Laboratory panel",
      facility: "Bonanjo Laboratory",
      serviceDate: new Date(now - 40 * 86400000).toISOString().slice(0, 10),
      statementDate: new Date(now - 30 * 86400000).toISOString().slice(0, 10),
      dueDate: new Date(now - 5 * 86400000).toISOString().slice(0, 10),
      guarantorName: patientName || "Patient",
      status: "open",
      charges: [
        { id: "ch3", label: "Creatinine and electrolytes", amount: 22000 },
        { id: "ch4", label: "Lab draw fee", amount: 2500 },
      ],
      insurancePaid: 10000,
      adjustments: 1500,
      paid: 5000,
    },
  ];
  store.billing.accounts.unshift(...accounts);
  if (!store.billing.preferences[phone]) {
    store.billing.preferences[phone] = {
      paperless: true,
      autopay: false,
      updatedAt: new Date().toISOString(),
    };
  }
}

function accountBalance(account) {
  const charges = (account.charges || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  return money(
    charges - Number(account.insurancePaid || 0) - Number(account.adjustments || 0) - Number(account.paid || 0),
  );
}

function publicBillingAccount(account) {
  const balance = accountBalance(account);
  const charges = money((account.charges || []).reduce((sum, item) => sum + Number(item.amount || 0), 0));
  return {
    id: account.id,
    visitLabel: account.visitLabel,
    facility: account.facility,
    serviceDate: account.serviceDate,
    statementDate: account.statementDate,
    dueDate: account.dueDate,
    guarantorName: account.guarantorName,
    status: balance <= 0 ? "paid" : account.status,
    charges: account.charges || [],
    chargesTotal: charges,
    insurancePaid: money(account.insurancePaid || 0),
    adjustments: money(account.adjustments || 0),
    paid: money(account.paid || 0),
    balance,
    overdue: balance > 0 && new Date(account.dueDate).getTime() < Date.now(),
  };
}

function billingSummaryFor(phone) {
  ensureBilling();
  seedBillingForPatient(phone);
  const accounts = store.billing.accounts
    .filter((item) => item.patientPhone === phone)
    .map(publicBillingAccount);
  const open = accounts.filter((item) => item.balance > 0);
  const totalBalance = money(open.reduce((sum, item) => sum + item.balance, 0));
  const overdueBalance = money(
    open.filter((item) => item.overdue).reduce((sum, item) => sum + item.balance, 0),
  );
  const payments = store.billing.payments
    .filter((item) => item.patientPhone === phone)
    .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  const prefs = store.billing.preferences[phone] || {
    paperless: true,
    autopay: false,
  };
  return {
    currency: "XAF",
    totalBalance,
    overdueBalance,
    openAccounts: open.length,
    accounts,
    statements: accounts.map((item) => ({
      id: `st-${item.id}`,
      accountId: item.id,
      visitLabel: item.visitLabel,
      facility: item.facility,
      statementDate: item.statementDate,
      dueDate: item.dueDate,
      balance: item.balance,
      status: item.status,
      overdue: item.overdue,
    })),
    payments,
    preferences: prefs,
    policy:
      "Pay open visit accounts in full or in part. Statements are electronic when paperless billing is on.",
  };
}

// --- AI companion threads + quota (WS-3) -----------------------------------

/** Store slot that holds one AI companion thread per patient phone. */
function ensureCompanionThreads() {
  if (!store.companionThreads || typeof store.companionThreads !== "object") {
    store.companionThreads = {};
  }
}

/** Get (or lazily create) the persisted thread for a signed-in wallet. */
function companionThreadFor(wallet) {
  ensureCompanionThreads();
  const phone = wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone);
  if (!phone) return null;
  let thread = store.companionThreads[phone];
  if (!thread || typeof thread !== "object") {
    thread = {
      patientPhone: phone,
      updatedAt: new Date().toISOString(),
      messages: [],
      usage: { day: "", count: 0, costUsd: 0 },
    };
    store.companionThreads[phone] = thread;
  }
  if (!Array.isArray(thread.messages)) thread.messages = [];
  if (!thread.usage || typeof thread.usage !== "object") {
    thread.usage = { day: "", count: 0, costUsd: 0 };
  }
  if (!Number.isFinite(Number(thread.usage.costUsd))) thread.usage.costUsd = 0;
  return thread;
}

function companionDayKey() {
  return new Date().toISOString().slice(0, 10);
}

/** Rolling per-patient daily allowance; resets when the UTC day changes. */
function companionQuota(thread) {
  const day = companionDayKey();
  if (thread.usage.day !== day) {
    thread.usage.day = day;
    thread.usage.count = 0;
    thread.usage.costUsd = 0;
  }
  const costUsd = Number(thread.usage.costUsd || 0);
  const costLimitUsd = Number(AI_CONFIG.dailyCostLimitUsd || 0);
  return {
    day,
    limit: AI_CONFIG.dailyMessageLimit,
    remaining: Math.max(0, AI_CONFIG.dailyMessageLimit - thread.usage.count),
    costUsd,
    costLimitUsd,
    costRemainingUsd: Math.max(0, costLimitUsd - costUsd),
  };
}

function threadHistoryTurns(thread) {
  return thread.messages.map((turn) => ({ role: turn.role, content: turn.text }));
}

function appendCompanionTurn(thread, role, text, extra = {}) {
  thread.messages.push({ role, text: String(text || ""), at: new Date().toISOString(), ...extra });
  if (thread.messages.length > AI_CONFIG.threadMaxTurns) {
    thread.messages = thread.messages.slice(-AI_CONFIG.threadMaxTurns);
  }
  thread.updatedAt = new Date().toISOString();
}

/** Assemble the record context the model is allowed to read (patient's own data only). */
function companionRecordContext(wallet) {
  const phone = wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone);
  ensureRefills();
  const refills = phone
    ? store.refillRequests.filter((item) => item.patientPhone === phone)
    : [];
  const appointment = wallet?.appointment;
  const scheduled =
    appointment &&
    appointment.id !== "none" &&
    !["none", "declined"].includes(String(appointment.status || "").toLowerCase()) &&
    !String(appointment.reason || "").toLowerCase().includes("no appointment");
  return buildRecordContext(wallet, { refills, nextAppointment: scheduled ? appointment : null });
}

function walletSummaryPayload(wallet) {
  if (ensureWalletClinicalRecords(wallet)) persist();
  const appointment = wallet.appointment || emptyAppointment();
  const status = String(appointment.status || "").toLowerCase();
  const unscheduled =
    !appointment ||
    appointment.id === "none" ||
    status === "declined" ||
    status === "none" ||
    String(appointment.reason || "").toLowerCase().includes("no appointment");
  const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
  ensureRefills();
  const verification = ensureVerification(wallet);
  const billing = phone ? billingSummaryFor(phone) : null;
  const grants = (wallet.consents || []).filter((item) => grantIsLive(item));
  return {
    summary: true,
    patient: wallet.patient,
    verification,
    appointment: unscheduled
      ? {
          ...emptyAppointment(),
          // Stable between reads so the ETag only changes when the wallet does.
          when: wallet.patient?.createdAt || new Date(0).toISOString(),
          id: "none",
          status: "none",
        }
      : appointment,
    reminders: buildReminders(wallet),
    counts: {
      records: (wallet.records || []).length,
      activeConsents: grants.length,
      logs: (wallet.logs || []).length,
      refillRequests: store.refillRequests.filter((item) => item.patientPhone === phone).length,
      careTeam: phone ? patientCareTeam(phone).length : 0,
    },
    billing: billing
      ? {
          currency: billing.currency,
          totalBalance: billing.totalBalance,
          overdueBalance: billing.overdueBalance,
          openAccounts: billing.openAccounts,
        }
      : { currency: "XAF", totalBalance: 0, overdueBalance: 0, openAccounts: 0 },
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

/** Drop a stamp when the patient changes the value away from what a doctor verified. */
function syncCertificationValue(patient, field, currentValue) {
  const stamp = patient.certifications?.[field];
  if (!stamp) return;
  if (String(stamp.value || "") !== String(currentValue || "")) {
    delete patient.certifications[field];
  }
}

function walletPayload(wallet) {
  if (ensureWalletClinicalRecords(wallet)) {
    persist();
  }
  if (wallet.patient) {
    wallet.patient = normalizePatientRecord(wallet.patient);
  }
  const appointment = wallet.appointment || emptyAppointment();
  const status = String(appointment.status || "").toLowerCase();
  const unscheduled =
    !appointment ||
    appointment.id === "none" ||
    status === "declined" ||
    status === "none" ||
    String(appointment.reason || "").toLowerCase().includes("no appointment");
  const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
  ensureRefills();
  const refills = store.refillRequests
    .filter((item) => item.patientPhone === phone)
    .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
  const verification = ensureVerification(wallet);
  const providers = notifyProviderStatus();
  return {
    patient: wallet.patient,
    verification: {
      ...verification,
      canVerifyEmail: Boolean(providers.email || providers.sms) && !verification.email.verified && Boolean(patientChannels(wallet).email),
      canVerifyPhone: Boolean(providers.email || providers.sms) && !verification.phone.verified,
      required: REQUIRE_VERIFIED,
    },
    appointment: unscheduled
      ? {
          ...emptyAppointment(),
          // Stable between reads so the ETag only changes when the wallet does.
          when: wallet.patient?.createdAt || new Date(0).toISOString(),
          id: "none",
          status: "none",
        }
      : appointment,
    appointments: unscheduled ? [] : [appointment],
    records: wallet.records || [],
    consents: wallet.consents || [],
    logs: wallet.logs || [],
    reminders: buildReminders(wallet),
    careTeam: phone ? patientCareTeam(phone) : [],
    refillRequests: refills,
    billing: phone
      ? (() => {
          const summary = billingSummaryFor(phone);
          return {
            currency: summary.currency,
            totalBalance: summary.totalBalance,
            overdueBalance: summary.overdueBalance,
            openAccounts: summary.openAccounts,
            paperless: Boolean(summary.preferences?.paperless),
          };
        })()
      : null,
    ecosystem: {
      style: "samba-care-hubs",
      modules: [
        "home",
        "visits",
        "medications",
        "results",
        "messages",
        "careTeam",
        "findCare",
        "billing",
        "consent",
        "companion",
      ],
    },
  };
}

function ensureLegalHolds() {
  if (!store.legalHolds || typeof store.legalHolds !== "object" || Array.isArray(store.legalHolds)) {
    store.legalHolds = {};
  }
  return store.legalHolds;
}

function legalHoldFor(phone) {
  return ensureLegalHolds()[phone] || null;
}

function ensureAuditArchive() {
  if (
    !store.auditArchive ||
    typeof store.auditArchive !== "object" ||
    Array.isArray(store.auditArchive)
  ) {
    store.auditArchive = {};
  }
  return store.auditArchive;
}

/** Billing rows for the export; unlike billingSummaryFor this never seeds data. */
function billingForExport(phone) {
  ensureBilling();
  const accounts = store.billing.accounts
    .filter((item) => normalizePhone(item.patientPhone) === phone)
    .map(publicBillingAccount);
  const payments = store.billing.payments
    .filter((item) => normalizePhone(item.patientPhone) === phone)
    .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  return {
    currency: "XAF",
    accounts,
    payments,
    preferences: store.billing.preferences[phone] || null,
  };
}

/** Every collection that belongs to the signed-in patient, without credentials. */
function patientExportPayload(wallet) {
  const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
  ensureAuditChain(wallet);
  const messages = (store.messages || [])
    .filter((item) => normalizePhone(item.patientPhone) === phone)
    .map(publicMessage);
  const appointments = (store.appointments || []).filter(
    (item) => normalizePhone(item.patientPhone) === phone,
  );
  const refillRequests = (store.refillRequests || []).filter(
    (item) => normalizePhone(item.patientPhone) === phone,
  );
  const labOrders = (store.labOrders || []).filter(
    (item) => normalizePhone(item.patientPhone) === phone,
  );
  const referrals = (store.referrals || []).filter(
    (item) => normalizePhone(item.patientPhone) === phone,
  );
  const thread = store.companionThreads?.[phone];
  const companion = thread
    ? { updatedAt: thread.updatedAt || "", messages: thread.messages || [] }
    : null;
  return buildPatientExport({
    wallet,
    careTeam: phone ? patientCareTeam(phone) : [],
    messages,
    appointments,
    refillRequests,
    labOrders,
    referrals,
    billing: phone ? billingForExport(phone) : null,
    companion,
  });
}

/**
 * Remove one patient's PHI from every collection. The audit chain is archived
 * first and contains only non-clinical categories, so access history survives
 * while the clinical record does not.
 */
async function deletePatientWallet(
  phone,
  { actor = "Patient", reason = "Patient request", at = new Date().toISOString() } = {},
) {
  const wallet = store.wallets?.[phone];
  const hold = legalHoldFor(phone);
  const decision = deletionDecision(wallet, { hold });
  if (!decision.allowed) {
    return { deleted: false, reason: decision.reason, hold: decision.hold || null };
  }

  const media = await erasePatientMedia(wallet);
  if (!media.erased && media.key) {
    const queued = queueMediaErasure(ensureMediaErasures(), {
      key: media.key,
      walletRef: patientRefFor(phone),
      error: media.error,
    });
    media.queued = true;
    media.recordId = queued.id;
  }

  ensureAuditChain(wallet);
  appendAuditEvent(wallet.audit, { actor, action: "Account deleted" });
  const patientRef = patientRefFor(phone);
  const archive = ensureAuditArchive();
  const existing = archive[patientRef];
  const chains = Array.isArray(existing?.chains) ? existing.chains : [];
  chains.push({
    at,
    reason: String(reason || "Patient request"),
    chain: wallet.audit.map((event) => ({ ...event })),
  });
  archive[patientRef] = { patientRef, chains };

  // Clinical and communication records. Sender/thread identifiers are removed
  // with the content rather than left as orphaned links.
  store.messages = (store.messages || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.appointments = (store.appointments || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.refillRequests = (store.refillRequests || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.labOrders = (store.labOrders || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.referrals = (store.referrals || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.careLinks = (store.careLinks || []).filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.outbox = (store.outbox || []).filter(
    (item) => normalizePhone(item.walletPhone || item.patientPhone) !== phone,
  );
  if (store.companionThreads && typeof store.companionThreads === "object") {
    delete store.companionThreads[phone];
  }

  ensureBilling();
  store.billing.accounts = store.billing.accounts.filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  store.billing.payments = store.billing.payments.filter(
    (item) => normalizePhone(item.patientPhone) !== phone,
  );
  delete store.billing.preferences[phone];

  // Live credentials, OTPs and replay records must die with the account.
  store.sessions = (store.sessions || []).filter(
    (session) => !(session.audience === "patient" && session.accountId === phone),
  );
  reindexSessions();
  for (const key of Object.keys(store.otps || {})) {
    if (String(key).includes(phone)) delete store.otps[key];
  }
  for (const [key, record] of Object.entries(store.idempotency || {})) {
    try {
      if (JSON.stringify(record).includes(phone)) delete store.idempotency[key];
    } catch {
      // A malformed record cannot be linked to the account; leave it for TTL.
    }
  }

  delete store.wallets[phone];
  delete ensureLegalHolds()[phone];
  const pushTokensRemoved = removePushTokensForPhone(phone);
  reindexConsentsForWallet(null, phone);
  reindexUsernames();
  invalidateCareLinkIndex();
  persistCritical();
  return {
    deleted: true,
    patientRef,
    at,
    auditEvents: wallet.audit.length,
    media,
    pushTokensRemoved,
  };
}

async function runRetentionSweep({
  now = Date.now(),
  inactiveDays = RETENTION_INACTIVE_DAYS,
  actor = "Retention policy",
} = {}) {
  const report = {
    checked: 0,
    deleted: 0,
    skippedLegalHold: 0,
    skippedNoActivity: 0,
    deletedRefs: [],
  };
  for (const [phone, wallet] of Object.entries(store.wallets || {})) {
    if (!wallet?.patient) continue;
    report.checked += 1;
    if (legalHoldIsActive(legalHoldFor(phone), now)) {
      report.skippedLegalHold += 1;
      continue;
    }
    if (!retentionDue(wallet, { now, inactiveDays })) {
      report.skippedNoActivity += 1;
      continue;
    }
    const result = await deletePatientWallet(phone, {
      actor,
      reason: `Inactive for ${inactiveDays} days`,
      at: new Date(now).toISOString(),
    });
    if (result.deleted) {
      report.deleted += 1;
      report.deletedRefs.push(result.patientRef);
    } else if (result.reason === "legal-hold") {
      report.skippedLegalHold += 1;
    } else {
      report.skippedNoActivity += 1;
    }
  }
  return report;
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

function fhirPatient(wallet, { contact = true } = {}) {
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

function fhirRoleKinds(role) {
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

function fhirAllowedKinds(grant) {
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

function fhirIncludesContact(grant) {
  if (!grant) return true;
  const text = `${grant.scope || ""} ${grant.role || ""}`;
  return /\brecord\b|\bfull\b|complete|demograph|contact|profil|dossier|complet|\btout\b/i.test(
    text,
  );
}

function fhirAccess(req, res) {
  const wallet = walletByToken(bearerToken(req));
  if (wallet) return { wallet, grant: null };
  const url = new URL(
    req.url || "/",
    `http://${req.headers.host || "localhost"}`,
  );
  const code = String(
    url.searchParams.get("code") || url.searchParams.get("shareCode") || "",
  )
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!code) {
    send(res, 401, {
      error:
        "Sign in required, or open this export with an active share code (?code=).",
    });
    return null;
  }
  const found = findGrantByCode(code);
  if (!found) {
    send(res, 403, {
      error: "That share code is invalid or no longer active.",
      code: "CONSENT_INACTIVE",
    });
    return null;
  }
  if (new Date(found.grant.expiresAt).getTime() < Date.now()) {
    send(res, 403, {
      error: "That consent has expired. Ask the patient to renew access.",
      code: "CONSENT_EXPIRED",
    });
    return null;
  }
  return { wallet: found.wallet, grant: found.grant };
}

function sendFhirCollection(res, access, kind, resourceType) {
  const allowed = fhirAllowedKinds(access.grant);
  if (!allowed.has(kind)) {
    send(res, 403, {
      error: `This consent does not include ${resourceType} resources.`,
      code: "CONSENT_SCOPE",
    });
    return;
  }
  const records = (access.wallet.records || []).filter(
    (item) => item.kind === kind,
  );
  if (access.grant) {
    addLog(
      access.wallet,
      access.grant.providerName,
      `FHIR export ${resourceType} (${records.length})`,
    );
    persist();
  }
  send(
    res,
    200,
    fhirBundle(records.map((item) => fhirFromRecord(access.wallet, item))),
  );
}

function findGrantByCode(code) {
  const normalized = String(code || "").toUpperCase().replace(/\s+/g, "");
  const entries = consentIndex.get(normalized) || [];
  return entries.find((entry) => entry.grant.status === "active") || null;
}

function findGrant(code, role) {
  // Indexed path first. The fallback scan repairs a stale index (for example
  // after a direct store edit) and keeps the old behaviour safe.
  const indexed = consentIndex.get(String(code || "").toUpperCase().replace(/\s+/g, "")) || [];
  for (const entry of indexed) {
    if (entry.grant.role === role && entry.grant.status === "active") return entry;
  }
  for (const wallet of allWallets()) {
    const grant = (wallet.consents || []).find(
      (item) =>
        item.shareCode === code &&
        item.role === role &&
        item.status === "active",
    );
    if (grant) {
      indexConsent(wallet, grant);
      return { wallet, grant };
    }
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

function send(res, status, body, extraHeaders = {}) {
  finishIdempotency(res, status, body);
  const req = res.req;
  const headers = {
    ...securityHeaders({ production: PRODUCTION }),
    ...corsHeaders(req, ALLOWED_ORIGINS),
    // Every API response can contain PHI or a credential; shared caches must not keep it.
    "Cache-Control": "no-store",
    ...extraHeaders,
  };
  if (status === 204) {
    res.writeHead(204, headers);
    res.end();
    return;
  }

  const data = Buffer.from(JSON.stringify(body));
  if (data.length >= 1024 && acceptsGzip(req)) {
    gzip(data, (error, compressed) => {
      if (error) {
        headers["Content-Length"] = data.length;
        res.writeHead(status, headers);
        res.end(data);
        return;
      }
      headers["Content-Encoding"] = "gzip";
      headers.Vary = headers.Vary ? `${headers.Vary}, Accept-Encoding` : "Accept-Encoding";
      headers["Content-Length"] = compressed.length;
      res.writeHead(status, headers);
      res.end(compressed);
    });
    return;
  }
  headers["Content-Length"] = data.length;
  res.writeHead(status, headers);
  res.end(data);
}

function sendDownload(res, status, body, contentType, filename) {
  const req = res.req;
  const data = Buffer.from(body);
  res.writeHead(status, {
    ...securityHeaders({ production: PRODUCTION }),
    ...corsHeaders(req, ALLOWED_ORIGINS),
    "Cache-Control": "no-store",
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Length": data.length,
  });
  res.end(data);
}

function entityTag(body) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const digest = createHash("sha256").update(data).digest("base64url");
  return `"${digest.slice(0, 22)}"`;
}

function matchesEntityTag(req, etag) {
  const header = String(req.headers["if-none-match"] || "").trim();
  if (!header) return false;
  if (header === "*") return true;
  return header
    .split(",")
    .some((candidate) => candidate.trim().replace(/^W\//, "") === etag);
}

/**
 * Send a revalidatable JSON response (P1-03). Only the patient's private cache
 * may keep it, and every reuse must come back through If-None-Match, so a
 * stale copy is never served without checking the live wallet.
 */
function sendPrivateJson(req, res, body) {
  const etag = entityTag(body);
  const cacheControl = "private, no-cache";
  if (matchesEntityTag(req, etag)) {
    res.writeHead(304, {
      ...securityHeaders({ production: PRODUCTION }),
      ...corsHeaders(req, ALLOWED_ORIGINS),
      ETag: etag,
      "Cache-Control": cacheControl,
      Vary: "Accept-Encoding",
    });
    res.end();
    return;
  }
  send(res, 200, body, { ETag: etag, "Cache-Control": cacheControl });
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
        "Cache-Control": "no-store",
        ...securityHeaders({ production: PRODUCTION }),
        ...corsHeaders(req, ALLOWED_ORIGINS),
      });
      res.end("Not found");
      return true;
    }
    filePath = join(root, "index.html");
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return false;

  const info = statSync(filePath);
  const fileEtag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
  const isHtml = filePath.endsWith("index.html");
  const isEntrypoint =
    filePath.endsWith("main.dart.js") ||
    filePath.endsWith("flutter_bootstrap.js") ||
    filePath.endsWith("flutter.js") ||
    filePath.endsWith("flutter_service_worker.js") ||
    filePath.endsWith("version.json");
  // The build script salts the Flutter entrypoint with ?v=<content hash>
  // (P1-03), so that exact URL can be cached for a year. Bare names stay
  // no-cache because they are re-pointed on every deploy.
  const versioned = /[?&]v=[0-9a-f]{8,64}(?:&|$)/.test(req.url || "") && !isHtml;
  const cacheControl = isHtml
    ? "no-cache"
    : versioned
      ? "public, max-age=31536000, immutable"
      : isEntrypoint
        ? "no-cache"
        : "public, max-age=3600";
  const headers = {
    "Content-Type": type,
    "Cache-Control": cacheControl,
    ETag: fileEtag,
    ...securityHeaders({ production: PRODUCTION, html: isHtml }),
    ...corsHeaders(req, ALLOWED_ORIGINS),
  };
  // Revalidate instead of re-sending the body when the browser already has it.
  if (matchesEntityTag(req, fileEtag)) {
    const revalidated = { ...headers };
    delete revalidated["Content-Type"];
    res.writeHead(304, revalidated);
    res.end();
    return true;
  }
  if (acceptsGzip(req) && isTextContentType(type)) {
    headers["Content-Encoding"] = "gzip";
    headers.Vary = headers.Vary ? `${headers.Vary}, Accept-Encoding` : "Accept-Encoding";
    res.writeHead(200, headers);
    createReadStream(filePath).pipe(createGzip()).pipe(res);
    return true;
  }
  res.writeHead(200, headers);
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

function readBody(req, limitBytes = MAX_JSON_BYTES) {
  // Idempotency middleware may have consumed the stream already. Returning the
  // cached value also makes a double read safe for every route.
  if (Object.prototype.hasOwnProperty.call(req, "_bodyValue")) {
    return Promise.resolve(req._bodyValue);
  }
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] || 0);
    if (Number.isFinite(declared) && declared > limitBytes) {
      reject(bodyLimitError(limitBytes));
      return;
    }
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > limitBytes) {
        settled = true;
        chunks.length = 0;
        reject(bodyLimitError(limitBytes));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      if (chunks.length === 0) {
        req._bodyValue = {};
        resolve(req._bodyValue);
        return;
      }
      try {
        req._bodyValue = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(req._bodyValue);
      } catch {
        reject(badJsonError());
      }
    });
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;
  const method = req.method || "GET";
  req.id = randomUUID();
  res.setHeader("X-Request-Id", req.id);
  const requestStartedAt = performance.now();
  let requestRecorded = false;
  const recordRequest = () => {
    if (requestRecorded) return;
    requestRecorded = true;
    observability.record({
      requestId: req.id,
      method,
      path,
      status: res.writableFinished || res.headersSent ? res.statusCode : 499,
      durationMs: performance.now() - requestStartedAt,
    });
  };
  res.once("finish", recordRequest);
  res.once("close", recordRequest);

  if (FORCE_HTTPS && req.headers["x-forwarded-proto"] === "http" && !path.startsWith("/health")) {
    res.writeHead(301, { Location: `https://${req.headers.host || "localhost"}${req.url || "/"}` });
    res.end();
    return;
  }

  if (!isOriginAllowed(req, ALLOWED_ORIGINS)) {
    send(res, 403, { error: "Origin not allowed." });
    return;
  }

  if (method === "OPTIONS") {
    send(res, 204, null);
    return;
  }

  try {
    if (!(await prepareIdempotency(req, res, method, path))) return;

    if (method === "GET" && (path === "/health" || path === "/health/live")) {
      send(res, 200, { ok: true, service: "samba-health-api" });
      return;
    }

    if (method === "GET" && path === "/health/ready") {
      const info = storeSync.describe();
      const ready = info.mode === "mongo" ? info.connected === true : true;
      send(res, ready ? 200 : 503, { ready });
      return;
    }

    if (method === "GET" && path === "/health/details") {
      if (!healthDetailsAllowed(req)) {
        send(res, 404, { error: "Not found." });
        return;
      }
      const webMain = join(WEB_ROOT, "main.dart.js");
      const providerStampPath = join(PROVIDER_WEB_ROOT, "build-stamp.txt");
      let providerBuildStamp = null;
      try {
        if (existsSync(providerStampPath)) {
          providerBuildStamp = readFileSync(providerStampPath, "utf8").trim() || null;
        }
      } catch {
        providerBuildStamp = null;
      }
      send(res, 200, {
        ok: true,
        service: "samba-health-api",
        uptimeSeconds: Math.round(process.uptime()),
        wallets: Object.keys(store.wallets || {}).length,
        store: storeSync.describe(),
        ai: AI_STATUS,
        sessions: {
          active: sessionIndex.size,
          total: Array.isArray(store.sessions) ? store.sessions.length : 0,
        },
        metrics: {
          ...observability.snapshot(),
          loginGuardEntries: await loginGuard.size(),
          uptimeSeconds: Math.round(process.uptime()),
        },
        webRoot: WEB_ROOT,
        webBundle: existsSync(webMain),
        providerRoot: PROVIDER_WEB_ROOT,
        providerBundle: existsSync(join(PROVIDER_WEB_ROOT, "index.html")),
        providerBuildStamp,
      });
      return;
    }

    if (method === "GET" && path.startsWith("/media/")) {
      if (await serveMedia(req, res, path)) return;
      send(res, 404, { error: "Not found." });
      return;
    }

    if (method === "GET" && path === "/v1/wallet/summary") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return;
      }
      sendPrivateJson(req, res, walletSummaryPayload(wallet));
      return;
    }

    if (method === "GET" && path === "/v1/wallet") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return;
      }
      sendPrivateJson(req, res, walletPayload(wallet));
      return;
    }

    if (method === "GET" && path === "/v1/patient/export") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      addLog(wallet, wallet.patient.fullName, "Patient data exported");
      persistCritical();
      const payload = patientExportPayload(wallet);
      const stamp = new Date().toISOString().slice(0, 10);
      const format = String(url.searchParams.get("format") || "json").toLowerCase();
      if (format === "text" || format === "txt") {
        sendDownload(
          res,
          200,
          buildReadableExport(payload),
          "text/plain; charset=utf-8",
          `samba-health-export-${stamp}.txt`,
        );
        return;
      }
      sendDownload(
        res,
        200,
        JSON.stringify(payload, null, 2),
        "application/json; charset=utf-8",
        `samba-health-export-${stamp}.json`,
      );
      return;
    }

    if (method === "GET" && path === "/v1/patient/audit") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      ensureAuditChain(wallet);
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        logs: wallet.logs || [],
        chain: wallet.audit || [],
        verification: verifyAuditChain(wallet.audit || []),
        note: "The chain records access metadata only, without clinical detail.",
      });
      return;
    }

    if (method === "DELETE" && path === "/v1/patient/account") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      const body = await readBody(req);
      if (String(body.confirm || "").trim().toUpperCase() !== "DELETE") {
        send(res, 400, {
          error: 'Type DELETE in the confirmation field to delete your account.',
        });
        return;
      }
      const pin = String(body.pin || "").trim();
      if (!/^\d{6}$/.test(pin)) {
        send(res, 400, { error: "Enter your 6-digit PIN." });
        return;
      }
      const verified = await verifyPin(pin, wallet.auth.pinHash, PIN_PEPPER);
      if (!verified.ok) {
        send(res, 401, { error: "Incorrect PIN. Your account was not deleted." });
        return;
      }
      const result = await deletePatientWallet(wallet.auth.phone, {
        actor: "Patient",
        reason: "Patient request",
      });
      if (!result.deleted) {
        if (result.reason === "legal-hold") {
          send(res, 409, {
            error: "This account is under a legal hold and cannot be deleted yet.",
            code: "LEGAL_HOLD",
          });
          return;
        }
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      send(res, 200, result);
      return;
    }

    if (method === "GET" && path === "/v1/billing/summary") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(res, 200, billingSummaryFor(wallet.auth.phone));
      return;
    }

    if (method === "GET" && path === "/v1/billing/accounts") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { accounts: summary.accounts, currency: summary.currency });
      return;
    }

    if (method === "GET" && path === "/v1/billing/statements") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { statements: summary.statements, currency: summary.currency });
      return;
    }

    if (method === "GET" && path === "/v1/billing/payments") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { payments: summary.payments, currency: summary.currency });
      return;
    }

    if (method === "POST" && path === "/v1/billing/pay") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      ensureBilling();
      seedBillingForPatient(wallet.auth.phone, wallet.patient?.fullName);
      const body = await readBody(req);
      const accountId = String(body.accountId || "").trim();
      const amount = money(body.amount);
      const methodLabel = String(body.method || "card").trim().toLowerCase();
      const last4 = String(body.last4 || "").replace(/\D/g, "").slice(-4);
      if (!accountId) {
        send(res, 400, { error: "Choose a visit account to pay." });
        return;
      }
      if (!(amount > 0)) {
        send(res, 400, { error: "Enter a payment amount greater than zero." });
        return;
      }
      const account = store.billing.accounts.find(
        (item) => item.id === accountId && item.patientPhone === wallet.auth.phone,
      );
      if (!account) {
        send(res, 404, { error: "Visit account not found." });
        return;
      }
      const balance = accountBalance(account);
      if (balance <= 0) {
        send(res, 409, { error: "This visit account is already paid." });
        return;
      }
      if (amount > balance + 0.001) {
        send(res, 400, {
          error: `Amount cannot exceed the balance of ${formatXaf(balance)}.`,
        });
        return;
      }
      account.paid = money(Number(account.paid || 0) + amount);
      const remaining = accountBalance(account);
      if (remaining <= 0) account.status = "paid";
      const payment = {
        id: randomUUID(),
        patientPhone: wallet.auth.phone,
        accountId: account.id,
        visitLabel: account.visitLabel,
        facility: account.facility,
        amount,
        currency: "XAF",
        method: ["card", "mobile_money", "cash"].includes(methodLabel)
          ? methodLabel
          : "card",
        last4: last4 || "4242",
        status: "completed",
        paidAt: new Date().toISOString(),
        confirmation: `SH-PAY-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      };
      store.billing.payments.unshift(payment);
      addLog(
        wallet,
        wallet.patient.fullName,
        `Paid ${formatXaf(amount)} toward ${account.visitLabel}`,
      );
      persist();
      send(res, 201, {
        payment,
        account: publicBillingAccount(account),
        summary: billingSummaryFor(wallet.auth.phone),
      });
      return;
    }

    if (method === "PUT" && path === "/v1/billing/preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      ensureBilling();
      const body = await readBody(req);
      const current = store.billing.preferences[wallet.auth.phone] || {
        paperless: true,
        autopay: false,
      };
      store.billing.preferences[wallet.auth.phone] = {
        paperless:
          body.paperless === undefined ? Boolean(current.paperless) : Boolean(body.paperless),
        autopay: body.autopay === undefined ? Boolean(current.autopay) : Boolean(body.autopay),
        updatedAt: new Date().toISOString(),
      };
      persist();
      send(res, 200, {
        preferences: store.billing.preferences[wallet.auth.phone],
        summary: billingSummaryFor(wallet.auth.phone),
      });
      return;
    }


    if (method === "GET" && path === "/v1/wallet/care-team") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const phone = wallet.auth?.phone;
      send(res, 200, { careTeam: patientCareTeam(phone) });
      return;
    }

    if (method === "GET" && path === "/v1/care/facilities") {
      const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const kind = String(url.searchParams.get("kind") || "").trim().toLowerCase();
      const items = careFacilities.filter((item) => {
        if (kind && item.kind !== kind) return false;
        if (!q) return true;
        const haystack = [item.name, item.specialty, item.city, item.address, item.kind]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
      send(res, 200, { facilities: items });
      return;
    }

    if (method === "GET" && path === "/v1/refills") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      ensureRefills();
      const items = store.refillRequests
        .filter((item) => item.patientPhone === wallet.auth.phone)
        .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
      const page = parsePageRequest(url);
      if (page.requested) {
        const paged = paginateItems(items, page);
        send(res, 200, {
          refillRequests: paged.items,
          nextCursor: paged.nextCursor,
          total: items.length,
        });
        return;
      }
      send(res, 200, { refillRequests: items });
      return;
    }

    if (method === "POST" && path === "/v1/refills") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return;
      }
      const body = await readBody(req);
      const recordId = String(body.recordId || "").trim();
      const note = String(body.note || "").trim();
      const record = (wallet.records || []).find((item) => item.id === recordId);
      if (!record || record.kind !== "prescription") {
        send(res, 404, { error: "Choose a medication from your wallet to refill." });
        return;
      }
      ensureRefills();
      const pending = store.refillRequests.find(
        (item) =>
          item.patientPhone === wallet.auth.phone &&
          item.recordId === recordId &&
          item.status === "pending",
      );
      if (pending) {
        send(res, 409, { error: "A refill request for this medicine is already pending." });
        return;
      }
      const request = {
        id: randomUUID(),
        patientPhone: wallet.auth.phone,
        patientName: wallet.patient.fullName,
        patientSambaId: wallet.patient.sambaId,
        recordId: record.id,
        medication: record.title,
        dose: record.subtitle || record.details?.Dose || "",
        facility: record.facility || "",
        prescribedBy: record.actor || "",
        note,
        status: "pending",
        requestedAt: new Date().toISOString(),
        decidedAt: null,
        decidedBy: null,
      };
      store.refillRequests.unshift(request);
      addLog(wallet, wallet.patient.fullName, `Requested refill for ${record.title}`);
      persist();
      send(res, 201, { refillRequest: request, wallet: walletPayload(wallet) });
      return;
    }

    if (method === "GET" && path === "/v1/provider/refills") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "pharmacist" && clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only pharmacy or doctor roles manage refill requests." });
        return;
      }
      ensureRefills();
      const status = String(url.searchParams.get("status") || "pending").trim().toLowerCase();
      // The pharmacy counter is a shared queue by design, but a doctor must only
      // see refills for patients they actually have a care relationship with.
      const roster = new Set(liveCareLinksForClinician(clinician.id).map((item) => item.patientPhone));
      const items = store.refillRequests
        .filter((item) => (status === "all" ? true : item.status === status))
        .filter((item) => clinician.role !== "doctor" || roster.has(item.patientPhone))
        .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
      send(res, 200, { refillRequests: items });
      return;
    }

    const refillDecide = path.match(/^\/v1\/provider\/refills\/([^/]+)\/(fulfill|decline)$/);
    if (method === "POST" && refillDecide) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "pharmacist" && clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only pharmacy or doctor roles manage refill requests." });
        return;
      }
      ensureRefills();
      const request = store.refillRequests.find((item) => item.id === refillDecide[1]);
      if (!request) {
        send(res, 404, { error: "Refill request not found." });
        return;
      }
      if (request.status !== "pending") {
        send(res, 409, { error: "This refill request was already decided." });
        return;
      }
      if (clinician.role === "doctor" && !activeCareLink(clinician.id, request.patientPhone)) {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return;
      }
      const action = refillDecide[2];
      request.status = action === "fulfill" ? "fulfilled" : "declined";
      request.decidedAt = new Date().toISOString();
      request.decidedBy = clinician.id;
      const wallet = walletByPhone(request.patientPhone);
      if (wallet) {
        addLog(
          wallet,
          clinician.fullName,
          action === "fulfill"
            ? `Fulfilled refill for ${request.medication}`
            : `Declined refill for ${request.medication}`,
        );
      }
      persist();
      send(res, 200, { refillRequest: request });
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
      const rest = decodeURIComponent(path.slice("/v1/clinicians/".length));
      if (rest.endsWith("/slots")) {
        const id = rest.slice(0, -"/slots".length);
        const clinician = findClinicianById(id);
        if (!clinician || clinician.role !== "doctor") {
          send(res, 404, { error: "Clinician profile not found." });
          return;
        }
        const day = String(url.searchParams.get("date") || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          send(res, 400, { error: "Provide date as YYYY-MM-DD." });
          return;
        }
        send(res, 200, {
          clinicianId: clinician.id,
          date: day,
          availability: normalizeAvailability(clinician.availability),
          slots: openSlotsFor(clinician, day),
        });
        return;
      }
      const clinician = findClinicianById(rest);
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
        send(res, 400, { error: "Choose a preferred appointment date and time." });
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
      ensureAppointments();
      const existing = activeNegotiation(wallet.auth.phone, clinician.id);
      if (existing) {
        send(res, 409, {
          error: "You already have an open availability chat with this doctor. Continue negotiating there.",
          threadId: existing.threadId || threadIdFor(wallet.auth.phone, clinician.id),
          appointmentId: existing.id,
        });
        return;
      }
      const displayName = clinicianDisplayNameLocal(clinician);
      const availability = normalizeAvailability(clinician.availability);
      const insideHours = isWithinAvailability(availability, whenDate);
      const threadId = threadIdFor(wallet.auth.phone, clinician.id);
      const appointment = {
        id: randomUUID(),
        patientPhone: wallet.auth.phone,
        patientName: wallet.patient.fullName,
        patientSambaId: wallet.patient.sambaId || "",
        clinicianId: clinician.id,
        clinician: displayName,
        facility: clinician.facility || "Clinic",
        specialty: clinician.specialty || "",
        city: clinician.city || "",
        when: whenDate.toISOString(),
        reason,
        status: "negotiating",
        bookedAt: new Date().toISOString(),
        decidedAt: null,
        threadId,
      };
      store.appointments.unshift(appointment);
      syncWalletAppointment(wallet.auth.phone);
      const outsideNote = insideHours
        ? ""
        : " This preferred time sits outside the doctor's published clinic hours, so please agree on another slot in chat.";
      const message = postAvailabilityMessage({
        patientPhone: wallet.auth.phone,
        clinicianId: clinician.id,
        sender: "patient",
        appointmentId: appointment.id,
        action: "propose",
        when: appointment.when,
        body:
          `I would like to book a visit for ${formatWhenLabel(appointment.when)}. Reason: ${reason}.${outsideNote} Can we agree on a time that works for you?`,
      });
      addLog(
        wallet,
        wallet.patient.fullName,
        `Opened availability chat with ${displayName}`,
      );
      persist();
      send(res, 201, {
        appointment: wallet.appointment,
        request: appointment,
        threadId,
        message: publicMessage(message),
        policy:
          "Your preferred time was sent to the doctor in Messages. Confirm the visit together in that chat.",
        wallet: walletPayload(wallet),
      });
      return;
    }

    if (method === "GET" && path === "/v1/provider/appointments") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureAppointments();
      const status = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const items = store.appointments
        .filter((item) => item.clinicianId === clinician.id)
        .filter((item) => (status ? item.status === status : true))
        .sort((a, b) => String(a.when).localeCompare(String(b.when)));
      send(res, 200, {
        appointments: items,
        availability: normalizeAvailability(clinician.availability),
      });
      return;
    }

    const negotiateMatch = path.match(/^\/v1\/appointments\/([^/]+)\/negotiate$/);
    if (method === "POST" && negotiateMatch) {
      const appointmentId = decodeURIComponent(negotiateMatch[1]);
      ensureAppointments();
      const appointment = store.appointments.find((item) => item.id === appointmentId);
      if (!appointment) {
        send(res, 404, { error: "Appointment negotiation not found." });
        return;
      }
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      const asPatient = patient?.auth?.phone === appointment.patientPhone;
      const asDoctor = clinician?.id === appointment.clinicianId;
      if (!asPatient && !asDoctor) {
        send(res, 403, { error: "You cannot negotiate this visit." });
        return;
      }
      if (appointment.status !== "negotiating") {
        send(res, 409, { error: "This visit is no longer open for negotiation." });
        return;
      }
      const body = await readBody(req);
      const action = String(body.action || "").trim().toLowerCase();
      const note = String(body.note || "").trim();
      const whenRaw = String(body.when || "").trim();
      const actorLabel = asDoctor
        ? clinicianDisplayNameLocal(clinician)
        : patient.patient.fullName;
      const sender = asDoctor ? "clinician" : "patient";

      if (action === "propose") {
        const whenDate = whenRaw ? new Date(whenRaw) : null;
        if (!whenDate || Number.isNaN(whenDate.getTime())) {
          send(res, 400, { error: "Suggest a valid date and time." });
          return;
        }
        if (whenDate.getTime() < Date.now() - 5 * 60 * 1000) {
          send(res, 400, { error: "Suggest a time in the future." });
          return;
        }
        appointment.when = whenDate.toISOString();
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender,
          appointmentId: appointment.id,
          action: "propose",
          when: appointment.when,
          body:
            `${asDoctor ? "I can offer" : "Could we try"} ${formatWhenLabel(appointment.when)} instead?` +
            (note ? ` ${note}` : " Does that work?"),
        });
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) addLog(wallet, actorLabel, `Proposed visit time ${appointment.when}`);
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return;
      }

      if (action === "confirm") {
        if (!asDoctor) {
          send(res, 403, { error: "Only the doctor can confirm the agreed time." });
          return;
        }
        appointment.status = "approved";
        appointment.decidedAt = new Date().toISOString();
        appointment.decidedBy = clinician.id;
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender: "clinician",
          appointmentId: appointment.id,
          action: "confirm",
          when: appointment.when,
          body:
            `Confirmed. Your visit is set for ${formatWhenLabel(appointment.when)}.` +
            (note ? ` ${note}` : ""),
        });
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) {
          addLog(wallet, actorLabel, `Confirmed visit for ${appointment.when}`);
        }
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return;
      }

      if (action === "decline") {
        if (!asDoctor) {
          send(res, 403, { error: "Only the doctor can decline this request." });
          return;
        }
        appointment.status = "declined";
        appointment.decidedAt = new Date().toISOString();
        appointment.decidedBy = clinician.id;
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender: "clinician",
          appointmentId: appointment.id,
          action: "decline",
          when: appointment.when,
          body:
            `I cannot take this visit request` +
            (note ? `: ${note}` : ". Please propose another day or doctor."),
        });
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) {
          addLog(wallet, actorLabel, `Declined visit request for ${appointment.when}`);
        }
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return;
      }

      send(res, 400, { error: "Action must be propose, confirm, or decline." });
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
      const negotiation = activeNegotiation(patientPhone, clinicianMatch.id);
      const items = messagesForThread(threadId);
      const page = parsePageRequest(url);
      const paged = page.requested
        ? paginateItems(items, page)
        : { items, nextCursor: null };
      send(res, 200, {
        thread,
        negotiation,
        messages: paged.items.map((item) => publicMessage(item)),
        ...(page.requested ? { nextCursor: paged.nextCursor, total: items.length } : {}),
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
          careRelationshipExists(clinicianId, patientPhone) ||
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

    if (method === "GET" && path === "/v1/surveys/templates") {
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      if (!patient && !clinician) {
        send(res, 401, { error: "Sign in required." });
        return;
      }
      send(res, 200, { templates: surveyTemplates.map(publicSurveyTemplate) });
      return;
    }

    if (method === "POST" && path === "/v1/messages/surveys") {
      const clinicianActor = clinicianByToken(bearerToken(req));
      if (!clinicianActor || clinicianActor.role !== "doctor") {
        send(res, 403, { error: "Only doctors can send clinical surveys." });
        return;
      }
      const body = await readBody(req);
      const formId = String(body.formId || "").trim();
      const template = findSurveyTemplate(formId);
      if (!template) {
        send(res, 404, { error: "Survey form not found." });
        return;
      }
      let patientPhone = normalizePhone(body.patientPhone);
      let clinicianId = clinicianActor.id;
      if (!patientPhone && body.threadId) {
        const parsed = parseThreadParticipants(String(body.threadId));
        if (!parsed || parsed.clinicianId !== clinicianId) {
          send(res, 404, { error: "Thread not found." });
          return;
        }
        patientPhone = parsed.patientPhone;
      }
      if (!patientPhone) {
        send(res, 400, { error: "Choose a patient for this survey." });
        return;
      }
      if (!canClinicianMessagePatient(clinicianId, patientPhone)) {
        send(res, 403, {
          error: "Link this patient with a consent code, or wait for them to message you first.",
        });
        return;
      }
      const note = String(body.note || "").trim();
      if (note.length > 500) {
        send(res, 400, { error: "Keep the survey note under 500 characters." });
        return;
      }
      ensureMessages();
      const threadId = threadIdFor(patientPhone, clinicianId);
      const form = publicSurveyTemplate(template);
      const message = {
        id: randomUUID(),
        threadId,
        clinicianId,
        patientPhone,
        sender: "clinician",
        body: note
          ? `Survey: ${template.title}\n${note}`
          : `Survey: ${template.title}. Please complete this form to help your doctor understand your symptoms.`,
        kind: "survey",
        meta: {
          formId: form.id,
          formTitle: form.title,
          formTitleFr: form.titleFr,
          description: form.description,
          descriptionFr: form.descriptionFr,
          questions: form.questions,
          status: "pending",
          answers: null,
          note: note || null,
          submittedAt: null,
        },
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      store.messages.push(message);
      persist();
      send(res, 201, {
        message: publicMessage(message),
        thread: buildThreadSummary(patientPhone, clinicianId, "clinician"),
      });
      return;
    }

    if (method === "POST" && path.startsWith("/v1/messages/surveys/") && path.endsWith("/submit")) {
      const surveyId = decodeURIComponent(
        path.slice("/v1/messages/surveys/".length, path.length - "/submit".length),
      );
      const patient = walletByToken(bearerToken(req));
      if (!patient?.auth?.phone) {
        send(res, 401, { error: "Sign in required." });
        return;
      }
      ensureMessages();
      const survey = store.messages.find((item) => item.id === surveyId && item.kind === "survey");
      if (!survey) {
        send(res, 404, { error: "Survey not found." });
        return;
      }
      if (survey.patientPhone !== patient.auth.phone) {
        send(res, 403, { error: "You cannot submit this survey." });
        return;
      }
      if (survey.meta?.status === "completed") {
        send(res, 409, { error: "This survey was already completed." });
        return;
      }
      const template = findSurveyTemplate(survey.meta?.formId);
      if (!template) {
        send(res, 404, { error: "Survey form not found." });
        return;
      }
      const body = await readBody(req);
      const normalized = normalizeSurveyAnswers(template, body.answers);
      if (normalized.error) {
        send(res, 400, { error: normalized.error });
        return;
      }
      const submittedAt = new Date().toISOString();
      survey.meta = {
        ...(survey.meta || {}),
        status: "completed",
        answers: normalized.answers,
        submittedAt,
      };
      const summary = formatSurveyAnswerSummary(template, normalized.answers);
      const responseMessage = {
        id: randomUUID(),
        threadId: survey.threadId,
        clinicianId: survey.clinicianId,
        patientPhone: survey.patientPhone,
        sender: "patient",
        body: `Completed survey: ${template.title}\n${summary}`,
        kind: "survey_response",
        meta: {
          surveyMessageId: survey.id,
          formId: template.id,
          formTitle: template.title,
          formTitleFr: template.titleFr,
          answers: normalized.answers,
          submittedAt,
        },
        createdAt: submittedAt,
        readAt: null,
      };
      store.messages.push(responseMessage);
      persist();
      send(res, 201, {
        message: publicMessage(responseMessage),
        survey: publicMessage(survey),
        thread: buildThreadSummary(survey.patientPhone, survey.clinicianId, "patient"),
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
      const access = fhirAccess(req, res);
      if (!access) return;
      if (access.grant) {
        addLog(access.wallet, access.grant.providerName, "FHIR export Patient");
        persist();
      }
      send(
        res,
        200,
        fhirPatient(access.wallet, {
          contact: fhirIncludesContact(access.grant),
        }),
      );
      return;
    }

    if (method === "GET" && path === "/fhir/Encounter") {
      const access = fhirAccess(req, res);
      if (!access) return;
      sendFhirCollection(res, access, "visit", "Encounter");
      return;
    }

    if (method === "GET" && path === "/fhir/MedicationRequest") {
      const access = fhirAccess(req, res);
      if (!access) return;
      sendFhirCollection(res, access, "prescription", "MedicationRequest");
      return;
    }

    if (method === "GET" && path === "/fhir/Observation") {
      const access = fhirAccess(req, res);
      if (!access) return;
      sendFhirCollection(res, access, "lab", "Observation");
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
      const clinician = {
        id: `clin-${username}`,
        username,
        pinHash: await hashPin(pin, PIN_PEPPER),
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
        createdAt: new Date().toISOString(),
      };
      store.clinicians[username] = clinician;
      const session = issueProviderSession(clinician);
      send(res, 201, {
        token: session.token,
        sessionExpiresAt: session.expiresAt,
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
      const keys = loginKeys("provider", key, clientIp(req, TRUST_PROXY));
      const gate = await loginGuard.check(keys);
      if (!gate.ok) {
        metrics.loginLockouts += 1;
        res.setHeader("Retry-After", String(gate.retryAfterSec));
        send(res, 429, {
          error: "Too many sign-in attempts. Wait a few minutes and try again.",
          retryAfterSec: gate.retryAfterSec,
        });
        return;
      }
      const found = store.clinicians[key];
      const verified = found
        ? await verifyPin(pin, found.pinHash, PIN_PEPPER)
        : { ok: false, needsRehash: false };
      if (!found || !verified.ok) {
        metrics.loginFailures += 1;
        const failure = await loginGuard.recordFailure(keys);
        if (failure.locked) {
          metrics.loginLockouts += 1;
          process.stderr.write(
            `[security] login lockout (${failure.scope}) for provider ${tokenFingerprint(key)}\n`,
          );
          res.setHeader("Retry-After", String(failure.retryAfterSec));
        }
        send(res, 401, { error: "Incorrect username or PIN." });
        return;
      }
      if (found.pinResetRequired) {
        send(res, 403, {
          error: "This account must reset its PIN before signing in. Request a reset code from the sign-in screen.",
          code: "PIN_RESET_REQUIRED",
        });
        return;
      }
      await loginGuard.recordSuccess(keys);
      if (verified.needsRehash) {
        found.pinHash = await hashPin(pin, PIN_PEPPER);
        persist();
      }
      send(res, 200, issueProviderSession(found));
      return;
    }

    if (method === "POST" && path === "/v1/auth/logout") {
      const revoked = revokeSessionToken(bearerToken(req));
      send(res, 200, { ok: true, revoked });
      return;
    }

    if (method === "POST" && path === "/v1/auth/sessions/revoke-all") {
      const patient = walletByToken(bearerToken(req));
      const clinician = patient ? null : clinicianByToken(bearerToken(req));
      if (!patient && !clinician) {
        send(res, 401, { error: "Sign in required." });
        return;
      }
      const revoked = patient
        ? revokeAllSessions("patient", patient.auth.phone)
        : revokeAllSessions("provider", clinician.username);
      send(res, 200, { ok: true, revoked });
      return;
    }

    if (method === "GET" && path === "/v1/provider/me") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      send(res, 200, {
        profile: clinicianPublic(clinician),
        careLinks: liveCareLinksForClinician(clinician.id).length,
      });
      return;
    }

    // --- WS-4 doctor workspace: availability --------------------------------

    if (method === "GET" && path === "/v1/provider/availability") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      send(res, 200, {
        availability: normalizeAvailability(clinician.availability),
        timezone: CLINIC_TZ,
      });
      return;
    }

    if (method === "PUT" && path === "/v1/provider/availability") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors publish booking availability." });
        return;
      }
      const body = await readBody(req);
      const submitted = body.availability != null ? body.availability : body;
      if (!submitted || typeof submitted !== "object") {
        send(res, 400, { error: "Send an availability object with slotMinutes and weekly windows." });
        return;
      }
      if (Array.isArray(submitted.weekly)) {
        const invalid = submitted.weekly.filter((item) => !normalizeWindow(item));
        if (invalid.length) {
          send(res, 400, {
            error: "Each booking window needs a weekday and valid start/end times (end after start).",
          });
          return;
        }
      }
      if (Array.isArray(submitted.timeOff)) {
        const invalid = submitted.timeOff.filter((item) => !normalizeTimeOff(item));
        if (invalid.length) {
          send(res, 400, { error: "Each time-off block needs a start and a later end time." });
          return;
        }
      }
      const availability = normalizeAvailability(submitted);
      clinician.availability = availability;
      persist();
      send(res, 200, {
        availability,
        timezone: CLINIC_TZ,
        message: availability.weekly.length
          ? "Availability saved. Patients only see open slots inside these hours."
          : "Availability saved. You are not taking new bookings until you add a window.",
      });
      return;
    }

    // --- WS-4 doctor workspace: overview aggregate --------------------------

    if (method === "GET" && path === "/v1/provider/overview") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureAppointments();
      ensureRefills();
      const links = liveCareLinksForClinician(clinician.id);
      const todayKey = clinicDayKey(new Date().toISOString());
      const nowMs = Date.now();
      const mine = store.appointments.filter((item) => item.clinicianId === clinician.id);
      const decorate = (item) => {
        const wallet = walletByPhone(item.patientPhone);
        return {
          id: item.id,
          when: item.when,
          whenLabel: formatWhenLabel(item.when),
          dayKey: clinicDayKey(item.when),
          patientName: wallet?.patient?.fullName || item.patientName || "Patient",
          patientPhone: item.patientPhone,
          patientSambaId: wallet?.patient?.sambaId || item.patientSambaId || "",
          reason: item.reason || "Consultation",
          status: item.status,
          threadId: item.threadId || threadIdFor(item.patientPhone, clinician.id),
          facility: item.facility || clinician.facility || "",
        };
      };
      const today = mine
        .filter(
          (item) =>
            ["approved", "negotiating"].includes(item.status) && clinicDayKey(item.when) === todayKey,
        )
        .sort((a, b) => String(a.when).localeCompare(String(b.when)))
        .map(decorate);
      const pendingRequests = mine
        .filter(
          (item) =>
            item.status === "negotiating" &&
            new Date(item.when).getTime() >= nowMs - 60 * 60 * 1000,
        )
        .sort((a, b) => String(a.when).localeCompare(String(b.when)))
        .map(decorate);
      const threads = listThreadsForClinician(clinician.id);
      const unreadMessages = threads.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
      const pendingRefills = store.refillRequests.filter((item) => item.status === "pending").length;
      send(res, 200, {
        overview: {
          generatedAt: new Date().toISOString(),
          timezone: CLINIC_TZ,
          doctor: {
            id: clinician.id,
            fullName: clinician.fullName,
            title: clinician.title || "",
            specialty: clinician.specialty || "",
            facility: clinician.facility || "",
            photoUrl: clinician.photoUrl || "",
          },
          counts: {
            linkedPatients: links.length,
            todayAppointments: today.length,
            pendingRequests: pendingRequests.length,
            pendingRefills,
            unreadMessages,
          },
          today,
          pendingRequests,
          recentThreads: threads.slice(0, 5).map((item) => ({
            id: item.id,
            patientName: item.patientName,
            patientPhone: item.patientPhone,
            unreadCount: item.unreadCount || 0,
            updatedAt: item.updatedAt || "",
            lastMessage: item.lastMessage ? item.lastMessage.body : "",
          })),
        },
      });
      return;
    }

    // --- WS-4 doctor workspace: access + consent state -----------------------

    // Every care link with the patient's consent behind it, so the doctor can
    // see the scope, the expiry and the trail — and ask for a renewal *before*
    // the wallet closes the door (cahier des charges §7).
    if (method === "GET" && path === "/v1/provider/access") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const now = Date.now();
      const auditLimitRaw = Number(url.searchParams.get("audit") || 5);
      const auditLimit = Math.min(Math.max(Number.isFinite(auditLimitRaw) ? auditLimitRaw : 5, 0), 20);
      const access = linksForClinician(clinician.id)
        .filter((item) => item.status === "active")
        .map((link) => {
          const wallet = walletByPhone(link.patientPhone);
          const grant = grantForCareLink(link, wallet);
          const live = grantIsLive(grant, now);
          const remaining = daysLeft(grant, now);
          const who = String(clinician.fullName || "").trim().toLowerCase();
          const recentLogs = (wallet?.logs || [])
            .filter((entry) => String(entry.actor || "").trim().toLowerCase() === who)
            .slice(0, auditLimit)
            .map((entry) => ({ action: entry.action || "", at: entry.at || "" }));
          return {
            linkId: link.id,
            patientPhone: link.patientPhone,
            patientName: wallet?.patient?.fullName || "Patient",
            patientSambaId: wallet?.patient?.sambaId || "",
            relationship: link.relationship || "attending",
            linkedAt: link.linkedAt || "",
            shareCode: link.shareCode || "",
            live,
            expiringSoon: live && remaining != null && remaining <= 3,
            daysLeft: remaining,
            lastReminderAt: link.lastReminderAt || "",
            consent: grant
              ? {
                  id: grant.id || "",
                  scope: grant.scope || "Record",
                  status: grant.status || "active",
                  grantedAt: grant.grantedAt || "",
                  expiresAt: grant.expiresAt || "",
                }
              : null,
            recentLogs,
          };
        })
        .sort((a, b) => {
          const rank = (item) => (item.live ? (item.expiringSoon ? 1 : 2) : 0);
          return (
            rank(a) - rank(b) ||
            (a.daysLeft ?? 0) - (b.daysLeft ?? 0) ||
            a.patientName.localeCompare(b.patientName)
          );
        });
      send(res, 200, { generatedAt: new Date().toISOString(), access });
      return;
    }

    // Reach the patient *outside* the app. The in-app thread survives a lapsed
    // grant on purpose, but a patient who is not opening the app never reads
    // it, so the reminder goes out over SMS (and email when one is on file).
    // Same resend guard as the OTP path: a text costs money and patience.
    if (method === "POST" && path.match(/^\/v1\/provider\/access\/[^/]+\/remind$/)) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const linkId = decodeURIComponent(path.split("/")[4] || "");
      const link = linksForClinician(clinician.id).find((item) => item.id === linkId);
      if (!link) {
        send(res, 404, { error: "Care relationship not found." });
        return;
      }
      if (link.status === "ended") {
        send(res, 409, { error: "This care relationship has already ended." });
        return;
      }
      const wallet = walletByPhone(link.patientPhone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that care relationship." });
        return;
      }
      const wait = reminderCooldownRemaining(link.lastReminderAt);
      if (wait > 0) {
        send(res, 429, {
          error: `A reminder was already sent. Try again in ${cooldownMinutes(wait)} minutes.`,
          retryAfterMinutes: cooldownMinutes(wait),
        });
        return;
      }

      const grant = grantForCareLink(link, wallet);
      const result = await deliverRenewalReminder({ clinician, link, wallet, grant });
      await persistAtomicNow();
      send(res, 201, {
        remindedAt: result.remindedAt,
        message: result.message,
        delivered: describeDelivery(result.attempts),
        thread: buildThreadSummary(link.patientPhone, clinician.id, "clinician"),
      });
      return;
    }

    // --- WS-4 doctor workspace: laboratory orders + results -----------------

    // Every lab result already in the wallet of a patient this doctor may see.
    // One pass over the consented roster, so the tab costs a single request.
    if (method === "GET" && path === "/v1/provider/labs") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const limitRaw = Number(url.searchParams.get("limit") || 50);
      const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 100);
      const onlyPhone = normalizePhone(url.searchParams.get("phone") || "");
      const phones = new Set(liveCareLinksForClinician(clinician.id).map((item) => item.patientPhone));
      if (onlyPhone) {
        if (!phones.has(onlyPhone) && clinician.role !== "admin") {
          send(res, 403, {
            error: "No active care relationship with this patient. Link them with a consent code first.",
          });
          return;
        }
        phones.clear();
        phones.add(onlyPhone);
      }
      const labs = [];
      for (const phone of phones) {
        const wallet = walletByPhone(phone);
        if (!wallet) continue;
        for (const record of wallet.records || []) {
          if (record.kind !== "lab") continue;
          labs.push({
            ...record,
            patientPhone: phone,
            patientName: wallet.patient?.fullName || "Patient",
            patientSambaId: wallet.patient?.sambaId || "",
          });
        }
      }
      labs.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      send(res, 200, { generatedAt: new Date().toISOString(), labs: labs.slice(0, limit) });
      return;
    }

    if (method === "GET" && path === "/v1/provider/lab-orders") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureLabOrders();
      const status = String(url.searchParams.get("status") || "")
        .trim()
        .toLowerCase();
      const mine = store.labOrders.filter((item) => item.clinicianId === clinician.id);
      const orders = status ? mine.filter((item) => item.status === status) : mine;
      send(res, 200, { orders: sortLabOrders(orders) });
      return;
    }

    if (method === "POST" && path === "/v1/provider/lab-orders") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureLabOrders();
      const body = await readBody(req);
      const parsed = normalizeLabOrder(body);
      if (!parsed.ok) {
        send(res, parsed.status, { error: parsed.error });
        return;
      }
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "Open a care relationship before ordering a test for this patient.",
        });
        return;
      }
      const order = {
        id: randomUUID(),
        clinicianId: clinician.id,
        clinicianName: clinician.fullName || "Clinician",
        facility: clinician.facility || "",
        patientPhone: phone,
        patientName: wallet.patient.fullName || "Patient",
        patientSambaId: wallet.patient.sambaId || "",
        test: parsed.value.test,
        reason: parsed.value.reason,
        priority: parsed.value.priority,
        status: "pending",
        createdAt: new Date().toISOString(),
        closedAt: null,
        closedBy: null,
      };
      store.labOrders.unshift(order);
      addLog(wallet, order.clinicianName, `Ordered lab test: ${order.test}`);
      persist();
      send(res, 201, { order });
      return;
    }

    const labOrderClose = path.match(/^\/v1\/provider\/lab-orders\/([^/]+)\/close$/);
    if (method === "POST" && labOrderClose) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureLabOrders();
      const order = store.labOrders.find((item) => item.id === decodeURIComponent(labOrderClose[1]));
      if (!order) {
        send(res, 404, { error: "Lab order not found." });
        return;
      }
      if (order.clinicianId !== clinician.id) {
        send(res, 403, { error: "That lab order belongs to another clinician." });
        return;
      }
      if (order.status !== "pending") {
        send(res, 409, { error: "This lab order is already closed." });
        return;
      }
      const body = await readBody(req);
      const next = closeStatus(body.status);
      if (!next) {
        send(res, 400, { error: "Close the order as completed or cancelled." });
        return;
      }
      order.status = next;
      order.closedAt = new Date().toISOString();
      order.closedBy = clinician.id;
      const wallet = walletByPhone(order.patientPhone);
      if (wallet) {
        addLog(
          wallet,
          clinician.fullName || "Clinician",
          `Lab order ${next}: ${order.test}`,
        );
      }
      persist();
      send(res, 200, { order });
      return;
    }

    // --- WS-4 doctor workspace: referrals ----------------------------------

    // Who a patient can be referred to. Only the fields the picker shows are
    // exposed — never tokens, PIN hashes or contact details.
    if (method === "GET" && path === "/v1/provider/colleagues") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (!["doctor", "admin"].includes(String(clinician.role || "").toLowerCase())) {
        send(res, 403, { error: "Only doctors can look up colleagues." });
        return;
      }
      const colleagues = Object.values(store.clinicians || {})
        .filter((item) => item.role === "doctor" && item.id !== clinician.id)
        .map((item) => ({
          id: item.id,
          fullName: item.fullName || "Doctor",
          username: item.username || "",
          specialty: item.specialty || "",
          facility: item.facility || "",
          city: item.city || "",
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      send(res, 200, { colleagues });
      return;
    }

    if (method === "GET" && path === "/v1/provider/referrals") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureReferrals();
      const decorate = (item) => {
        const wallet = walletByPhone(item.patientPhone);
        return {
          ...item,
          patientName: wallet?.patient?.fullName || item.patientName || "Patient",
          patientSambaId: wallet?.patient?.sambaId || item.patientSambaId || "",
        };
      };
      const { incoming, outgoing } = splitReferrals(store.referrals, clinician.id);
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        incoming: incoming.map(decorate),
        outgoing: outgoing.map(decorate),
      });
      return;
    }

    if (method === "POST" && path === "/v1/provider/referrals") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureReferrals();
      if (!["doctor", "admin"].includes(String(clinician.role || "").toLowerCase())) {
        send(res, 403, { error: "Only doctors can refer a patient." });
        return;
      }
      const body = await readBody(req);
      const parsed = normalizeReferralInput(body);
      if (!parsed.ok) {
        send(res, parsed.status, { error: parsed.error });
        return;
      }
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return;
      }
      const target = resolveReferralTarget(
        Object.values(store.clinicians || {}),
        { toClinicianId: body.toClinicianId, toUsername: body.toUsername },
        clinician.id,
      );
      if (!target.ok) {
        send(res, target.status, { error: target.error });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "Open a care relationship before referring this patient.",
        });
        return;
      }
      if (
        isDuplicateReferral(store.referrals, {
          fromClinicianId: clinician.id,
          toClinicianId: target.target.id,
          patientPhone: phone,
        })
      ) {
        send(res, 409, {
          error: "An open referral for this patient is already with that clinician.",
        });
        return;
      }
      const referral = {
        id: randomUUID(),
        fromClinicianId: clinician.id,
        fromClinicianName: clinician.fullName || "Clinician",
        fromFacility: clinician.facility || "",
        toClinicianId: target.target.id,
        toClinicianName: target.target.fullName || "Clinician",
        toUsername: target.target.username || "",
        specialty: parsed.value.specialty || target.target.specialty || "",
        patientPhone: phone,
        patientName: wallet.patient.fullName || "Patient",
        patientSambaId: wallet.patient.sambaId || "",
        reason: parsed.value.reason,
        urgency: parsed.value.urgency,
        note: parsed.value.note,
        status: "pending",
        createdAt: new Date().toISOString(),
        decidedAt: null,
        responseNote: "",
      };
      store.referrals.unshift(referral);
      addLog(
        wallet,
        referral.fromClinicianName,
        `Referred to ${referral.toClinicianName}${referral.specialty ? ` (${referral.specialty})` : ""}`,
      );
      persist();
      send(res, 201, { referral });
      return;
    }

    const referralRespond = path.match(/^\/v1\/provider\/referrals\/([^/]+)\/respond$/);
    if (method === "POST" && referralRespond) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      ensureReferrals();
      const referral = store.referrals.find(
        (item) => item.id === decodeURIComponent(referralRespond[1]),
      );
      const allowed = canRespond(referral, clinician.id);
      if (!allowed.ok) {
        send(res, allowed.status, { error: allowed.error });
        return;
      }
      const body = await readBody(req);
      const next = responseStatus(body.action);
      if (!next) {
        send(res, 400, { error: "Respond with accept or decline." });
        return;
      }
      const note = String(body.note || "").trim().slice(0, 240);
      referral.status = next;
      referral.decidedAt = new Date().toISOString();
      referral.decidedBy = clinician.id;
      referral.responseNote = note;
      const wallet = walletByPhone(referral.patientPhone);
      if (wallet) {
        addLog(wallet, clinician.fullName || "Clinician", `Referral ${next}`);
      }
      persist();
      send(res, 200, { referral });
      return;
    }

    // --- Administration: cross-wallet operations snapshot -------------------

    if (method === "GET" && path === "/v1/admin/legal-holds") {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const holds = Object.entries(ensureLegalHolds())
        .map(([phone, hold]) => ({ phone, ...hold }))
        .sort((a, b) => String(b.placedAt || "").localeCompare(String(a.placedAt || "")));
      send(res, 200, { holds });
      return;
    }

    if (method === "POST" && path === "/v1/admin/legal-holds") {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const body = await readBody(req);
      const phone = normalizePhone(body.phone);
      if (!phone) {
        send(res, 400, { error: "A patient phone number is required." });
        return;
      }
      const active = body.active !== false;
      const reason = String(body.reason || "").trim().slice(0, 240);
      const now = new Date().toISOString();
      const holds = ensureLegalHolds();
      if (active && reason.length < 3) {
        send(res, 400, { error: "Explain why the legal hold is being placed." });
        return;
      }
      if (!active) {
        const current = holds[phone];
        if (!current) {
          send(res, 404, { error: "No legal hold exists for that patient." });
          return;
        }
        current.active = false;
        current.releasedAt = now;
        current.releasedBy = admin.fullName || admin.username;
      } else {
        holds[phone] = {
          active: true,
          reason,
          placedAt: now,
          placedBy: admin.fullName || admin.username,
          releasedAt: null,
          releasedBy: null,
        };
      }
      const wallet = store.wallets?.[phone];
      if (wallet) {
        addLog(
          wallet,
          admin.fullName || "Administrator",
          active ? "Legal hold placed" : "Legal hold released",
        );
      }
      persistCritical();
      send(res, 200, { hold: holds[phone] });
      return;
    }

    if (method === "POST" && path === "/v1/admin/retention/sweep") {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const body = await readBody(req);
      const days = positiveNumber(body.days, RETENTION_INACTIVE_DAYS);
      const report = await runRetentionSweep({ inactiveDays: days });
      send(res, 200, { generatedAt: new Date().toISOString(), inactiveDays: days, ...report });
      return;
    }

    if (method === "GET" && path === "/v1/admin/audit/verify") {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const broken = [];
      let wallets = 0;
      for (const [phone, wallet] of Object.entries(store.wallets || {})) {
        if (!wallet?.patient) continue;
        wallets += 1;
        const result = verifyAuditChain(wallet.audit || []);
        if (!result.ok) {
          broken.push({ kind: "wallet", ref: patientRefFor(phone), ...result });
        }
      }
      let archives = 0;
      for (const [patientRef, archive] of Object.entries(ensureAuditArchive())) {
        for (const chain of archive?.chains || []) {
          archives += 1;
          const result = verifyAuditChain(chain.chain || []);
          if (!result.ok) {
            broken.push({ kind: "archive", ref: patientRef, ...result });
          }
        }
      }
      send(res, 200, { ok: broken.length === 0, wallets, archives, broken });
      return;
    }

    if (method === "GET" && path === "/v1/admin/ops") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return;
      }
      const consents = [];
      const logs = [];
      const ledger = [];
      for (const wallet of allWallets()) {
        const patientName = wallet?.patient?.fullName || "Patient";
        const patientSambaId = wallet?.patient?.sambaId || "";
        for (const item of wallet.consents || []) {
          consents.push({
            id: item.id,
            patientName,
            patientSambaId,
            providerName: item.providerName || "Provider",
            role: item.role || "Doctor",
            status: item.status || "active",
            scope: item.scope || "Record",
            expiresAt: item.expiresAt || "",
            shareCode: item.shareCode || "",
          });
        }
        for (const item of wallet.logs || []) {
          logs.push({
            id: item.id,
            patientName,
            actor: item.actor || "System",
            action: item.action || "",
            at: item.at || "",
            pending: Boolean(item.pending),
          });
        }
        for (const item of wallet.records || []) {
          ledger.push({
            id: item.id,
            patientName,
            kind: item.kind || "record",
            date: item.date || "",
            actor: item.actor || "",
            hash: item.hash || "",
          });
        }
      }
      consents.sort((a, b) => String(b.expiresAt).localeCompare(String(a.expiresAt)));
      logs.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      ledger.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        consents: consents.slice(0, 200),
        logs: logs.slice(0, 200),
        ledger: { entries: ledger.slice(0, 200) },
      });
      return;
    }

    // Run the unattended reminder sweep on demand, so an operator can nudge the
    // patients whose consent is about to lapse without waiting for the timer.
    // Same rule as the timer, so a manual run can never double-text.
    if (method === "POST" && path === "/v1/admin/reminders/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return;
      }
      const report = await runReminderSweep();
      send(res, 200, { generatedAt: new Date().toISOString(), ...report });
      return;
    }

    if (method === "POST" && path === "/v1/admin/appointment-reminders/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return;
      }
      const report = await runAppointmentReminderSweep();
      send(res, 200, { generatedAt: new Date().toISOString(), ...report });
      return;
    }

    if (method === "POST" && path === "/v1/admin/media-erasures/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return;
      }
      const report = await runMediaErasureSweep();
      const pending = ensureMediaErasures().filter((record) => record.status === "pending").length;
      send(res, 200, { generatedAt: new Date().toISOString(), ...report, pending });
      return;
    }

    // --- Account verification (WS-1) for clinician accounts ----------------

    if (method === "POST" && path === "/v1/provider/verify/request") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const body = await readBody(req);
      const channel = String(body.channel || "email").trim().toLowerCase();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return;
      }
      const verification = ensureClinicianVerification(clinician);
      if (verification[channel].verified) {
        send(res, 409, {
          error: channel === "email" ? "Your email is already verified." : "Your phone is already verified.",
        });
        return;
      }
      const dest = channel === "email" ? normalizeEmail(clinician.email || "") : normalizePhone(clinician.phone);
      if (!dest) {
        send(res, 400, {
          error:
            channel === "email"
              ? "No email address on this clinician profile."
              : "No phone number on this clinician profile.",
        });
        return;
      }
      const rate = checkOtpSendRate(dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return;
      }
      const purpose = channel === "email" ? "verify_email" : "verify_phone";
      const issued = await issueOtp({
        audience: "provider",
        accountId: clinician.username,
        purpose,
        channel,
        dest,
        emailDest: normalizeEmail(clinician.email || ""),
      });
      if (!issued.delivery.delivered) {
        send(res, 502, {
          error: issued.delivery.error || "We could not send the code right now. Please try again in a moment.",
        });
        return;
      }
      recordOtpSend(issued.delivery.dest || dest);
      persist();
      send(res, 200, {
        ok: true,
        channel: issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        policy: `Enter the 6-digit code sent to your ${issued.delivery.channel === "email" ? "email" : "phone"}. Codes expire in 10 minutes and allow 5 attempts.`,
      });
      return;
    }

    if (method === "POST" && path === "/v1/provider/verify/confirm") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const body = await readBody(req);
      const channel = String(body.channel || "email").trim().toLowerCase();
      const code = String(body.code || "").trim();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        send(res, 400, { error: "Enter the 6-digit code you received." });
        return;
      }
      const verification = ensureClinicianVerification(clinician);
      if (verification[channel].verified) {
        send(res, 409, {
          error: channel === "email" ? "Your email is already verified." : "Your phone is already verified.",
        });
        return;
      }
      const purpose = channel === "email" ? "verify_email" : "verify_phone";
      const key = otpKey("provider", clinician.username, purpose);
      if (!verificationLockOk(key)) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
        });
        return;
      }
      const checked = consumeOtp({
        audience: "provider",
        accountId: clinician.username,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(key);
        send(res, 401, { error: checked.error });
        return;
      }
      clinician.verification[channel] = { verified: true, at: new Date().toISOString() };
      persist();
      send(res, 200, {
        ok: true,
        channel,
        verification: clinician.verification,
        message: channel === "email" ? "Your email address is now verified." : "Your phone number is now verified.",
      });
      return;
    }

    if (method === "PUT" && path === "/v1/provider/profile") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const body = await readBody(req, MAX_MEDIA_JSON_BYTES);
      const fullName = pickText(body.fullName, clinician.fullName).trim();
      const title = pickText(body.title, clinician.title || "Dr.").trim() || "Dr.";
      const specialty = pickText(body.specialty, clinician.specialty).trim();
      const facility = pickText(body.facility, clinician.facility).trim();
      const city = pickText(body.city, clinician.city).trim();
      const phone = normalizePhone(body.phone != null ? body.phone : clinician.phone);
      const email = pickText(body.email, clinician.email || "").trim().toLowerCase();
      const licenseNumber = pickText(body.licenseNumber, clinician.licenseNumber || "")
        .trim()
        .toUpperCase();
      const yearsExperience = Number(
        body.yearsExperience != null ? body.yearsExperience : clinician.yearsExperience || 0,
      );
      const languages = Array.isArray(body.languages)
        ? body.languages.map((item) => String(item).trim()).filter(Boolean)
        : typeof body.languages === "string"
          ? body.languages
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
          : Array.isArray(clinician.languages)
            ? clinician.languages
            : [];
      const bio = pickText(body.bio, clinician.bio || "").trim();
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return;
      }
      if (specialty.length < 2) {
        send(res, 400, { error: "Select your specialty." });
        return;
      }
      if (facility.length < 2) {
        send(res, 400, { error: "Enter your facility." });
        return;
      }
      let photoUrl = clinician.photoUrl || "";
      if (body.photoBase64) {
        const saved = await saveAvatarFile(
          "clinician",
          clinician.id || clinician.username,
          body.photoBase64,
        );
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
      clinician.yearsExperience = Number.isFinite(yearsExperience) ? yearsExperience : 0;
      clinician.languages = languages;
      clinician.bio = bio;
      clinician.photoUrl = photoUrl;
      persist();
      send(res, 200, { profile: clinicianPublic(clinician) });
      return;
    }

    if (method === "GET" && path === "/v1/care/patients") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      const patients = liveCareLinksForClinician(clinician.id)
        .map((link) => {
          const wallet = walletByPhone(link.patientPhone);
          const patient = normalizePatientRecord(wallet?.patient || {});
          const birthDate = String(patient.birthDate || "").trim();
          const allergies = Array.isArray(patient.allergies)
            ? patient.allergies.map((item) => String(item).trim()).filter(Boolean)
            : [];
          const conditions = Array.isArray(patient.conditions)
            ? patient.conditions.map((item) => String(item).trim()).filter(Boolean)
            : [];
          return {
            linkId: link.id,
            relationship: link.relationship,
            linkedAt: link.linkedAt,
            shareCode: link.shareCode || "",
            notes: link.notes || "",
            patientPhone: link.patientPhone,
            sambaId: patient.sambaId || "",
            fullName: patient.fullName || "Unknown patient",
            username: patient.username || "",
            phone: patient.phone || `+237 ${link.patientPhone}`,
            email: patient.email || "",
            birthDate,
            age: ageFromBirthDate(birthDate),
            city: patient.city || "",
            bloodType: patient.bloodType || "",
            sex: patient.sex || "unspecified",
            heightCm: patient.heightCm ?? null,
            weightKg: patient.weightKg ?? null,
            allergies,
            conditions,
            emergencyContactName: patient.emergencyContactName || "",
            emergencyContactPhone: patient.emergencyContactPhone || "",
            photoUrl: patient.photoUrl || "",
            certifications: patient.certifications || {},
          };
        })
        .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
      send(res, 200, { patients, clinician: clinicianPublic(clinician) });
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
        const found = findGrantByCode(shareCode);
        if (found) {
          wallet = found.wallet;
          grant = found.grant;
          phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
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

    // The patient app's language toggle reports its choice here, so anything
    // the server sends them later (renewal reminders) is in that language.
    if (method === "PUT" && path === "/v1/patient/language") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      const body = await readBody(req);
      const requested = String(body.language || "").trim().toLowerCase().slice(0, 2);
      if (requested !== "en" && requested !== "fr") {
        send(res, 400, { error: "Language must be en or fr." });
        return;
      }
      wallet.patient.language = requested;
      persist();
      send(res, 200, { language: requested });
      return;
    }

    // Phase 4 / P1-10: appointment-reminder preferences and push devices.
    if (method === "GET" && path === "/v1/patient/notification-preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      send(res, 200, {
        preferences: normalizeNotificationPrefs(wallet.patient?.notificationPrefs),
      });
      return;
    }

    if (method === "PUT" && path === "/v1/patient/notification-preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const updated = updateNotificationPrefs(wallet.patient?.notificationPrefs, body);
      if (!updated.ok) {
        send(res, 400, { error: updated.error });
        return;
      }
      if (!wallet.patient) wallet.patient = {};
      wallet.patient.notificationPrefs = updated.prefs;
      addLog(wallet, wallet.patient.fullName, "Notification preferences updated");
      persist();
      send(res, 200, { preferences: updated.prefs });
      return;
    }

    if (method === "GET" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const phone = normalizePhone(wallet.auth.phone);
      const tokens = ensurePushTokens()
        .filter((item) => normalizePhone(item.patientPhone) === phone)
        .map((item) => ({
          id: item.id,
          platform: item.platform,
          lastSeenAt: item.lastSeenAt,
          token: item.token,
        }));
      send(res, 200, { tokens });
      return;
    }

    if (method === "POST" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const value = String(body.token || "").trim();
      const platform = String(body.platform || "").trim().toLowerCase();
      if (value.length < 16 || value.length > 4096) {
        send(res, 400, { error: "Push token must be between 16 and 4096 characters." });
        return;
      }
      if (!["ios", "android", "web"].includes(platform)) {
        send(res, 400, { error: "platform must be ios, android or web." });
        return;
      }
      const tokens = ensurePushTokens();
      const nowIso = new Date().toISOString();
      let record = tokens.find((item) => item.token === value);
      if (record) {
        record.patientPhone = wallet.auth.phone;
        record.platform = platform;
        record.lastSeenAt = nowIso;
      } else {
        record = {
          id: randomUUID(),
          patientPhone: wallet.auth.phone,
          token: value,
          platform,
          createdAt: nowIso,
          lastSeenAt: nowIso,
        };
        tokens.push(record);
      }
      persist();
      send(res, 201, { token: record });
      return;
    }

    if (method === "DELETE" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const value = String(body?.token || "").trim();
      const phone = normalizePhone(wallet.auth.phone);
      const before = ensurePushTokens().length;
      store.pushTokens = ensurePushTokens().filter((item) => {
        if (normalizePhone(item.patientPhone) !== phone) return true;
        return value ? item.token !== value : false;
      });
      const removed = before - store.pushTokens.length;
      if (removed) persist();
      send(res, 200, { ok: true, removed });
      return;
    }

    if (method === "PUT" && path === "/v1/patient/profile") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return;
      }
      const body = await readBody(req, MAX_MEDIA_JSON_BYTES);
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
      const language = normalizeLanguage(pickText(body.language, wallet.patient.language || "en"));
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
      let photoKey = wallet.patient.photoKey || "";
      if (body.photoBase64) {
        const saved = await saveAvatarFile("patient", wallet.auth?.phone || wallet.patient.sambaId, body.photoBase64);
        if (!saved.ok) {
          send(res, 400, { error: saved.error });
          return;
        }
        photoUrl = saved.photoUrl;
        photoKey = saved.key;
      } else if (body.clearPhoto === true) {
        photoUrl = "";
        photoKey = "";
      }
      const patient = normalizePatientRecord({
        ...wallet.patient,
        fullName,
        city,
        birthDate,
        bloodType,
        sex,
        language,
        allergies: body.allergies != null ? splitList(body.allergies) : wallet.patient.allergies || [],
        conditions:
          body.conditions != null ? splitList(body.conditions) : wallet.patient.conditions || [],
        emergencyContactName,
        emergencyContactPhone,
        photoUrl,
        photoKey,
      });
      // Patient edits clear doctor badges when the certified value no longer matches.
      syncCertificationValue(patient, "bloodType", bloodType);
      wallet.patient = patient;
      addLog(wallet, fullName, "Patient profile updated");
      persist();
      send(res, 200, { patient: wallet.patient, ...walletPayload(wallet) });
      return;
    }

    if (method === "POST" && path === "/v1/auth/register") {
      const body = await readBody(req);
      const fullName = String(body.fullName || "").trim();
      const username = normalizeUsername(body.username);
      const phone = normalizePhone(body.phone);
      const email = normalizeEmail(body.email);
      const pin = String(body.pin || "").trim();
      const city = String(body.city || "").trim();
      const birthDate = String(body.birthDate || "").trim();
      const bloodType = String(body.bloodType || "").trim();
      const sex = String(body.sex || "unspecified").trim() || "unspecified";
      const emergencyContactName = String(body.emergencyContactName || "").trim();
      const emergencyContactPhone = normalizePhone(body.emergencyContactPhone);
      // Saved so out-of-app messages (renewal reminders) match the language the
      // patient actually reads, not the clinician's screen.
      const language = normalizeLanguage(body.language);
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
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        send(res, 400, {
          error: "Choose a username with 3 to 32 letters, numbers, dots or underscores.",
        });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        send(res, 400, { error: "Enter a valid email address." });
        return;
      }
      if (emergencyContactPhone.length < 8) {
        send(res, 400, {
          error: "Add an emergency phone number. Login codes are sent there.",
        });
        return;
      }
      if (emergencyContactName.length < 2) {
        send(res, 400, { error: "Add an emergency contact name." });
        return;
      }
      const existing = walletByPhone(phone);
      if (existing?.auth?.pinHash) {
        send(res, 409, {
          error: "This phone already has a wallet. Sign in instead.",
        });
        return;
      }
      const usernameTaken = Boolean(walletByUsername(username));
      if (usernameTaken) {
        send(res, 409, { error: "That username is already taken. Choose another." });
        return;
      }
      const emailTaken = allWallets().some(
        (item) => normalizeEmail(item.patient?.email) === email && item.auth?.pinHash,
      );
      if (emailTaken) {
        send(res, 409, { error: "That email already has a wallet. Sign in instead." });
        return;
      }
      const wallet = ensureWallet(phone);
      wallet.patient = {
        sambaId: wallet.patient?.sambaId || newSambaId(),
        // Retention must never infer account age from a clinical date.
        createdAt: new Date().toISOString(),
        fullName,
        username,
        phone: `+237 ${phone}`,
        email,
        language,
        birthDate: birthDate,
        city,
        bloodType,
        sex,
        heightCm: null,
        weightKg: null,
        allergies: Array.isArray(body.allergies)
          ? body.allergies.map((item) => String(item).trim()).filter(Boolean)
          : [],
        conditions: Array.isArray(body.conditions)
          ? body.conditions.map((item) => String(item).trim()).filter(Boolean)
          : [],
        emergencyContactName,
        emergencyContactPhone,
        certifications: {},
      };
      wallet.auth = {
        phone,
        pinHash: await hashPin(pin, PIN_PEPPER),
        verification: emptyVerification(),
      };
      if (!wallet.appointment) wallet.appointment = emptyAppointment();
      if (!Array.isArray(wallet.records)) wallet.records = [];
      if (!Array.isArray(wallet.consents)) wallet.consents = [];
      if (!Array.isArray(wallet.logs)) wallet.logs = [];
      addLog(wallet, fullName, "Patient wallet created");
      reindexUsernames();
      persist();
      send(res, 201, issuePatientSession(wallet));
      return;
    }

    if (method === "POST" && path === "/v1/auth/patient") {
      const body = await readBody(req);
      const identifier = String(body.identifier || body.phone || body.email || body.username || "").trim();
      const pin = String(body.pin || "").trim();
      // Resolve first so phone/email/username variants share one throttle key.
      const account = resolvePatientAccount(identifier);
      const keys = loginKeys(
        "patient",
        account?.accountId || identifier,
        clientIp(req, TRUST_PROXY),
      );
      const gate = await loginGuard.check(keys);
      if (!gate.ok) {
        metrics.loginLockouts += 1;
        res.setHeader("Retry-After", String(gate.retryAfterSec));
        send(res, 429, {
          error: "Too many sign-in attempts. Wait a few minutes and try again.",
          retryAfterSec: gate.retryAfterSec,
        });
        return;
      }
      if (!account?.wallet?.auth?.pinHash || !account.wallet.patient) {
        metrics.loginFailures += 1;
        await loginGuard.recordFailure(keys);
        send(res, 404, { error: "No wallet found. Create one first." });
        return;
      }
      const verified = /^\d{6}$/.test(pin)
        ? await verifyPin(pin, account.wallet.auth.pinHash, PIN_PEPPER)
        : { ok: false, needsRehash: false };
      if (!verified.ok) {
        metrics.loginFailures += 1;
        const failure = await loginGuard.recordFailure(keys);
        if (failure.locked) {
          metrics.loginLockouts += 1;
          process.stderr.write(
            `[security] login lockout (${failure.scope}) for patient ${tokenFingerprint(identifier)}\n`,
          );
          res.setHeader("Retry-After", String(failure.retryAfterSec));
        }
        send(res, 401, { error: "Incorrect sign-in details or PIN." });
        return;
      }
      if (account.wallet.auth.pinResetRequired) {
        send(res, 403, {
          error: "This account must reset its PIN before signing in. Request a reset code from the sign-in screen.",
          code: "PIN_RESET_REQUIRED",
        });
        return;
      }
      await loginGuard.recordSuccess(keys);
      if (verified.needsRehash) {
        account.wallet.auth.pinHash = await hashPin(pin, PIN_PEPPER);
        persist();
      }
      // Soft verification gate (WS-1): off by default; REQUIRE_VERIFIED=true
      // forces phone OR email verification before PIN sign-in.
      if (REQUIRE_VERIFIED) {
        const verification = ensureVerification(account.wallet);
        const anyVerified = verification.phone.verified || verification.email.verified;
        if (!anyVerified) {
          addLog(account.wallet, account.wallet.patient.fullName, "Sign in blocked: account not verified");
          persist();
          send(res, 403, {
            error: "Verify your phone or email before signing in. Request a code from the verification screen.",
            code: "VERIFICATION_REQUIRED",
          });
          return;
        }
      }
      send(res, 200, issuePatientSession(account.wallet));
      return;
    }

    if (method === "POST" && path === "/v1/auth/otp/request") {
      const body = await readBody(req);
      const identifier = String(body.identifier || "").trim();
      const audience = String(body.audience || "patient").trim().toLowerCase();
      const purpose = String(body.purpose || "login").trim().toLowerCase();
      if (!["patient", "provider"].includes(audience)) {
        send(res, 400, { error: "Audience must be patient or provider." });
        return;
      }
      if (!["login", "reset"].includes(purpose)) {
        send(res, 400, { error: "Purpose must be login or reset." });
        return;
      }
      const account = resolveAccount(identifier, audience);
      if (!account) {
        send(res, 404, {
          error: "No account matches that username, email, phone or Samba ID.",
        });
        return;
      }
      const channelPick = chooseOtpChannel(account, body.channel);
      if (!channelPick) {
        send(res, 400, {
          error:
            audience === "patient"
              ? "Add an emergency phone number on your profile so we can send a login code."
              : "This account has no phone or email on file for a verification code.",
        });
        return;
      }
      // Per-destination abuse guards: resend cooldown + daily send cap.
      const rate = checkOtpSendRate(channelPick.dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return;
      }
      const issued = await issueOtp({
        audience: account.audience,
        accountId: account.accountId,
        purpose,
        channel: channelPick.channel,
        dest: channelPick.dest,
        emailDest: account.channels.email,
      });
      if (!issued.delivery.delivered) {
        send(res, 502, {
          error: issued.delivery.error || "We could not send the code right now. Please try again in a moment.",
        });
        return;
      }
      recordOtpSend(issued.delivery.dest || channelPick.dest);
      const viaEmergency = channelPick.via === "emergency" && issued.delivery.channel === "phone";
      send(res, 200, {
        ok: true,
        audience: account.audience,
        purpose,
        channel: issued.delivery.channel,
        via: viaEmergency ? "emergency" : issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        policy:
          purpose === "reset"
            ? viaEmergency
              ? "Enter the 6-digit code sent to your emergency number, then choose a new PIN. Codes expire in 10 minutes and allow 5 attempts."
              : "Enter the 6-digit code, then choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts."
            : viaEmergency
              ? "Enter the 6-digit code sent to your emergency number. Codes expire in 10 minutes and allow 5 attempts."
              : "Enter the 6-digit code sent to your phone or email. Codes expire in 10 minutes and allow 5 attempts.",
      });
      return;
    }

    if (method === "POST" && path === "/v1/auth/otp/verify") {
      const body = await readBody(req);
      const identifier = String(body.identifier || "").trim();
      const code = String(body.code || "").trim();
      const audience = String(body.audience || "patient").trim().toLowerCase();
      const purpose = String(body.purpose || "login").trim().toLowerCase();
      if (!["patient", "provider"].includes(audience)) {
        send(res, 400, { error: "Audience must be patient or provider." });
        return;
      }
      if (!["login", "reset"].includes(purpose)) {
        send(res, 400, { error: "Purpose must be login or reset." });
        return;
      }
      const account = resolveAccount(identifier, audience);
      if (!account) {
        send(res, 404, {
          error: "No account matches that username, email, phone or Samba ID.",
        });
        return;
      }
      const otpEntry = store.otps?.[otpKey(account.audience, account.accountId, purpose)];
      if (otpEntry && !verificationLockOk(otpKey(account.audience, account.accountId, purpose))) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
          retryAfterSec: Math.max(1, Math.ceil((new Date(otpEntry.lockUntil).getTime() - Date.now()) / 1000)),
        });
        return;
      }
      const checked = consumeOtp({
        audience: account.audience,
        accountId: account.accountId,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(otpKey(account.audience, account.accountId, purpose));
        send(res, 401, { error: checked.error });
        return;
      }
      if (purpose === "login") {
        if (account.audience === "patient") {
          send(res, 200, issuePatientSession(account.wallet));
          return;
        }
        send(res, 200, issueProviderSession(account.clinician));
        return;
      }
      const ticket = randomUUID();
      if (!store.otps || typeof store.otps !== "object") store.otps = {};
      store.otps[`reset:${ticket}`] = {
        audience: account.audience,
        accountId: account.accountId,
        purpose: "reset-ticket",
        attempts: 0,
        expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
      };
      persist();
      send(res, 200, {
        ok: true,
        resetTicket: ticket,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        policy: "Use this ticket once to set a new 6-digit PIN.",
      });
      return;
    }

    // --- Account verification (WS-1): request a code for phone or email ------

    if (method === "POST" && path === "/v1/auth/verify/request") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const channel = String(body.channel || "phone").trim().toLowerCase();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return;
      }
      ensureVerification(wallet);
      if (channel === "phone") {
        if (wallet.auth.verification.phone.verified) {
          send(res, 409, { error: "Your phone is already verified." });
          return;
        }
      } else if (wallet.auth.verification.email.verified) {
        send(res, 409, { error: "Your email is already verified." });
        return;
      }
      const channels = patientChannels(wallet);
      const dest = channel === "phone" ? channels.phone : channels.email;
      if (!dest) {
        send(res, 400, {
          error:
            channel === "phone"
              ? "No phone number on file for this wallet."
              : "No email address on file. Add one on your profile first.",
        });
        return;
      }
      const rate = checkOtpSendRate(dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return;
      }
      const purpose = channel === "phone" ? "verify_phone" : "verify_email";
      const issued = await issueOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose,
        channel,
        dest,
        emailDest: channels.email,
      });
      if (!issued.delivery.delivered) {
        send(res, 502, {
          error: issued.delivery.error || "We could not send the code right now. Please try again in a moment.",
        });
        return;
      }
      recordOtpSend(issued.delivery.dest || dest);
      addLog(wallet, wallet.patient.fullName, `Verification code sent to ${issued.delivery.maskedDest} (${channel})`);
      persist();
      send(res, 200, {
        ok: true,
        channel: issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        policy: `Enter the 6-digit code sent to your ${issued.delivery.channel === "email" ? "email" : "phone"}. Codes expire in 10 minutes and allow 5 attempts.`,
      });
      return;
    }

    if (method === "POST" && path === "/v1/auth/verify/confirm") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const body = await readBody(req);
      const channel = String(body.channel || "phone").trim().toLowerCase();
      const code = String(body.code || "").trim();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        send(res, 400, { error: "Enter the 6-digit code you received." });
        return;
      }
      ensureVerification(wallet);
      if (channel === "phone" && wallet.auth.verification.phone.verified) {
        send(res, 409, { error: "Your phone is already verified." });
        return;
      }
      if (channel === "email" && wallet.auth.verification.email.verified) {
        send(res, 409, { error: "Your email is already verified." });
        return;
      }
      const purpose = channel === "phone" ? "verify_phone" : "verify_email";
      const key = otpKey("patient", wallet.auth.phone, purpose);
      if (!verificationLockOk(key)) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
        });
        return;
      }
      const checked = consumeOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(key);
        send(res, 401, { error: checked.error });
        return;
      }
      wallet.auth.verification[channel] = { verified: true, at: new Date().toISOString() };
      addLog(wallet, wallet.patient.fullName, `Account ${channel} verified`);
      persist();
      send(res, 200, {
        ok: true,
        channel,
        verification: wallet.auth.verification,
        message: channel === "phone" ? "Your phone number is now verified." : "Your email address is now verified.",
      });
      return;
    }

    if (method === "POST" && path === "/v1/auth/pin/reset") {
      const body = await readBody(req);
      const ticket = String(body.resetTicket || "").trim();
      const newPin = String(body.newPin || body.pin || "").trim();
      if (!/^\d{6}$/.test(newPin)) {
        send(res, 400, { error: "Choose a new 6-digit PIN." });
        return;
      }
      if (!store.otps || typeof store.otps !== "object") store.otps = {};
      const entry = store.otps[`reset:${ticket}`];
      if (!entry || entry.purpose !== "reset-ticket") {
        send(res, 401, { error: "Reset session expired. Request a new code." });
        return;
      }
      if (new Date(entry.expiresAt).getTime() < Date.now()) {
        delete store.otps[`reset:${ticket}`];
        persist();
        send(res, 401, { error: "Reset session expired. Request a new code." });
        return;
      }
      if (entry.audience === "patient") {
        const wallet = walletByPhone(entry.accountId);
        if (!wallet?.auth) {
          send(res, 404, { error: "Wallet not found." });
          return;
        }
        wallet.auth.pinHash = await hashPin(newPin, PIN_PEPPER);
        delete wallet.auth.pinResetRequired;
        delete wallet.auth.pinResetRequiredAt;
        delete store.otps[`reset:${ticket}`];
        revokeAllSessions("patient", wallet.auth.phone);
        const session = issuePatientSession(wallet);
        send(res, 200, { ok: true, ...session });
        return;
      }
      const clinician = store.clinicians?.[entry.accountId];
      if (!clinician) {
        send(res, 404, { error: "Clinician not found." });
        return;
      }
      clinician.pinHash = await hashPin(newPin, PIN_PEPPER);
      delete clinician.pinResetRequired;
      delete clinician.pinResetRequiredAt;
      delete store.otps[`reset:${ticket}`];
      revokeAllSessions("provider", clinician.username);
      const session = issueProviderSession(clinician);
      send(res, 200, { ok: true, ...session });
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
      indexConsent(wallet, grant);
      addLog(wallet, grant.providerName, `Consent granted (${days} days)`);
      persistCritical();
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
      persistCritical();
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
      persistCritical();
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

    if (method === "POST" && path === "/v1/prescriptions") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can write prescriptions." });
        return;
      }
      const body = await readBody(req);
      const phone = normalizePhone(body.phone || body.patientPhone);
      const medication = String(body.medication || body.title || "").trim();
      const dose = String(body.dose || body.subtitle || "").trim();
      const duration = String(body.duration || "").trim();
      const instructions = String(body.instructions || body.summary || "").trim();
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return;
      }
      if (medication.length < 2) {
        send(res, 400, { error: "Enter the medication name." });
        return;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before writing a prescription." });
        return;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return;
      }
      const subtitle = [dose, duration].filter(Boolean).join(", ") || "As directed";
      const summary =
        instructions ||
        `${medication}. Take as directed by ${clinician.fullName}. Do not stop without clinical advice.`;
      const event = {
        id: randomUUID(),
        kind: "prescription",
        title: medication,
        subtitle,
        facility: body.facility || clinician.facility || "Clinic",
        actor: body.actor || clinician.fullName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash({ medication, dose, duration, summary, actor: clinician.fullName }),
        details: {
          Dose: dose || "As directed",
          Duration: duration || "As directed",
          Refill: String(body.refill || "Ask clinician"),
          Status: "Active",
          Source: "Provider portal",
          Clinician: clinician.fullName,
        },
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, `Prescribed ${event.title}`);
      persist();
      send(res, 201, { prescription: event, wallet: walletPayload(wallet) });
      return;
    }

    if (
      path === "/v1/companion" ||
      path === "/v1/companion/stream" ||
      path === "/v1/companion/thread"
    ) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return;
      const thread = companionThreadFor(wallet);
      if (!thread) {
        send(res, 400, {
          error: "Your wallet has no phone number, so no conversation can be saved.",
          code: "AI_NO_THREAD",
        });
        return;
      }

      if (method === "GET" && path === "/v1/companion/thread") {
        send(res, 200, {
          engine: AI_STATUS.configured ? "llm" : null,
          configured: AI_STATUS.configured,
          model: AI_STATUS.model,
          messages: thread.messages.map((turn) => ({
            role: turn.role,
            text: turn.text,
            at: turn.at,
          })),
          updatedAt: thread.updatedAt,
        });
        return;
      }

      if (method === "DELETE" && path === "/v1/companion/thread") {
        thread.messages = [];
        thread.updatedAt = new Date().toISOString();
        persist();
        send(res, 200, { deleted: true, messages: [] });
        return;
      }

      if (method !== "POST") {
        send(res, 405, { error: "Method not allowed." });
        return;
      }

      const streaming = path === "/v1/companion/stream";
      const body = await readBody(req);
      const prompt = String(body.prompt || body.message || "").trim();
      if (!prompt) {
        send(res, 400, {
          error: "Ask a question so the assistant can answer.",
          code: "AI_EMPTY_PROMPT",
        });
        return;
      }
      if (prompt.length > AI_MAX_PROMPT_CHARS) {
        send(res, 413, {
          error: `That message is too long. Please keep it under ${AI_MAX_PROMPT_CHARS} characters.`,
          code: "AI_PROMPT_TOO_LONG",
        });
        return;
      }

      const quota = companionQuota(thread);
      if (quota.remaining <= 0) {
        send(res, 429, {
          error: `You have reached today's limit of ${quota.limit} assistant messages. Please try again tomorrow.`,
          code: "AI_DAILY_LIMIT",
        });
        return;
      }
      if (quota.costLimitUsd > 0 && quota.costUsd >= quota.costLimitUsd) {
        send(res, 429, {
          error: "You have reached today's assistant usage limit. Please try again tomorrow.",
          code: "AI_DAILY_COST_LIMIT",
        });
        return;
      }

      // Server thread is the source of truth; a stateless client may pass its own
      // bounded history only until the first turn is persisted.
      const history = thread.messages.length
        ? threadHistoryTurns(thread).slice(-AI_CONFIG.maxHistory)
        : sanitizeHistory(body.messages, AI_CONFIG.maxHistory);
      const context = companionRecordContext(wallet);

      // Reserve the slot up front so a burst cannot slip past the daily cap;
      // released again if the provider call fails.
      thread.usage.day = quota.day;
      thread.usage.count += 1;
      const releaseQuota = () => {
        thread.usage.count = Math.max(0, thread.usage.count - 1);
      };

      if (streaming) {
        const abort = new AbortController();
        const onClose = () => abort.abort();
        req.on("close", onClose);
        let headersSent = false;
        const ensureHeaders = () => {
          if (headersSent) return;
          headersSent = true;
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
            ...corsHeaders(),
          });
        };
        const writeEvent = (payload) => {
          if (res.writableEnded) return;
          ensureHeaders();
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };
        try {
          const result = await runCompanionAgent({
            context,
            prompt,
            history,
            stream: true,
            signal: abort.signal,
            onDelta: (text) => writeEvent({ delta: text }),
          });
          appendCompanionTurn(thread, "user", prompt);
          appendCompanionTurn(thread, "assistant", result.reply, {
            engine: "llm",
            emergency: result.emergency,
            tools: result.toolsUsed,
            model: result.model,
          });
          thread.usage.costUsd = Number(thread.usage.costUsd || 0) + Number(result.estimatedCostUsd || 0);
          persist();
          writeEvent({
            done: true,
            engine: "llm",
            language: result.language,
            emergency: result.emergency,
            toolsUsed: result.toolsUsed,
            model: result.model,
            guardrailCorrected: result.guardrailCorrected,
          });
        } catch (error) {
          releaseQuota();
          const status = error instanceof AiError ? error.status : 502;
          const code = error instanceof AiError ? error.code : "AI_UNAVAILABLE";
          process.stderr.write(`[ai] companion stream failed: ${error?.message || error}\n`);
          if (!headersSent) {
            send(res, status, {
              error:
                error instanceof AiError
                  ? error.message
                  : "The assistant is temporarily unavailable. Please try again.",
              code,
              engine: null,
            });
          } else {
            writeEvent({
              error:
                error instanceof AiError
                  ? error.message
                  : "The assistant is temporarily unavailable. Please try again.",
              code,
            });
          }
        } finally {
          req.off("close", onClose);
          if (headersSent && !res.writableEnded) res.end();
        }
        return;
      }

      try {
        const result = await runCompanionAgent({ context, prompt, history });
        appendCompanionTurn(thread, "user", prompt);
        appendCompanionTurn(thread, "assistant", result.reply, {
          engine: "llm",
          emergency: result.emergency,
          tools: result.toolsUsed,
          model: result.model,
        });
        thread.usage.costUsd = Number(thread.usage.costUsd || 0) + Number(result.estimatedCostUsd || 0);
        persist();
        send(res, 200, {
          reply: result.reply,
          engine: "llm",
          language: result.language,
          emergency: result.emergency,
          toolsUsed: result.toolsUsed,
          model: result.model,
          guardrailCorrected: result.guardrailCorrected,
        });
      } catch (error) {
        releaseQuota();
        const status = error instanceof AiError ? error.status : 502;
        const code = error instanceof AiError ? error.code : "AI_UNAVAILABLE";
        process.stderr.write(`[ai] companion request failed: ${error?.message || error}\n`);
        send(res, status, {
          error:
            error instanceof AiError
              ? error.message
              : "The assistant is temporarily unavailable. Please try again.",
          code,
          engine: null,
        });
      }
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
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status >= 500) {
      process.stderr.write(
        `[api] ${req.id} ${method} ${path} failed: ${error?.stack || error}\n`,
      );
    } else {
      process.stderr.write(
        `[api] ${req.id} ${method} ${path} rejected (${status}): ${error?.message || error}\n`,
      );
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    send(res, status, {
      error:
        error?.publicMessage ||
        (status === 500
          ? "Something went wrong while handling that request. Please try again."
          : String(error?.message || "That request could not be processed.")),
    });
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;

/**
 * A process that cannot guarantee its state must stop, not keep serving PHI.
 * Best-effort flush, then exit non-zero; the external uptime check owns the alert.
 */
function fatal(kind, error) {
  process.stderr.write(`[fatal] ${kind}: ${error?.stack || error}\n`);
  const timer = setTimeout(() => process.exit(1), 3000);
  timer.unref?.();
  Promise.resolve(storeSync.close())
    .catch((closeError) => {
      process.stderr.write(`[fatal] store flush failed: ${closeError?.message || closeError}\n`);
    })
    .finally(() => process.exit(1));
}
process.on("uncaughtException", (error) => fatal("uncaughtException", error));
process.on("unhandledRejection", (reason) => fatal("unhandledRejection", reason));

// Flush the store before the process exits so a pending debounced write is not
// lost. NB: Windows cannot deliver SIGTERM at all (the process is killed without
// running handlers), so this is a best-effort fast path on Linux/Railway; the
// max-staleness flush in store.mjs is what actually bounds the loss window.
let shuttingDown = false;
let outboxTimer = null;
let stopBackupScheduler = null;
let retentionTimer = null;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (outboxTimer) clearInterval(outboxTimer);
  if (retentionTimer) clearInterval(retentionTimer);
  if (stopBackupScheduler) stopBackupScheduler();
  process.stdout.write(`\n[shutdown] ${signal} received — flushing the store...\n`);
  server.close();
  try {
    await storeSync.close();
    process.stdout.write("[shutdown] store flushed.\n");
  } catch (error) {
    process.stderr.write(`[shutdown] store flush failed: ${error?.message || error}\n`);
  }
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

server.listen(PORT, "0.0.0.0", () => {
  const webReady = existsSync(WEB_ROOT);
  const webMain = existsSync(join(WEB_ROOT, "main.dart.js"));
  const providerReady = existsSync(PROVIDER_WEB_ROOT);
  const storeInfo = storeSync.describe();
  process.stdout.write(`Samba Health API on http://0.0.0.0:${PORT}\n`);
  process.stdout.write(
    `Store: ${storeInfo.mode === "mongo" ? `MongoDB (database ${storeInfo.db})` : STORE_PATH}\n`,
  );
  process.stdout.write(
    `Config: env=${CONFIG_CHECK.summary.nodeEnv} demoClinicians=${DEMO_CLINICIANS} seedDemo=${SEED_DEMO} notify=${NOTIFY_MODE} requireVerified=${REQUIRE_VERIFIED} ai=${AI_STATUS.configured ? "configured" : "off"}\n`,
  );
  process.stdout.write(
    AI_STATUS.configured
      ? `AI companion: live (model ${AI_STATUS.model} via ${AI_STATUS.baseUrl})\n`
      : "AI companion: not configured (set AI_API_KEY + AI_MODEL to enable live answers)\n",
  );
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
  pruneSessions();
  const sessionPruneTimer = setInterval(() => {
    void loginGuard.prune().catch((error) => {
      process.stderr.write(`[security] login counter prune failed: ${error?.message || error}\n`);
    });
    pruneSessions();
  }, 6 * 3600 * 1000);
  sessionPruneTimer.unref?.();

  if (OUTBOX_INTERVAL_MS > 0) {
    outboxTimer = setInterval(() => {
      void drainOutbox().catch((error) => {
        process.stderr.write(`[outbox] drain failed: ${error?.message || error}\n`);
      });
    }, OUTBOX_INTERVAL_MS);
    outboxTimer.unref?.();
    process.stdout.write(`Notification outbox: every ${OUTBOX_INTERVAL_MS} ms\n`);
    void drainOutbox().catch((error) => {
      process.stderr.write(`[outbox] initial drain failed: ${error?.message || error}\n`);
    });
  } else {
    process.stdout.write("Notification outbox: disabled (OUTBOX_INTERVAL_MS=0)\n");
  }

  stopBackupScheduler = startBackupScheduler({
    storePath: STORE_PATH,
    mongoUri: MONGODB_URI,
    mongoDb: MONGODB_DB,
    upload: S3_MEDIA.configured
      ? ({ key, body }) => S3_MEDIA.putObject({ key, body, contentType: "application/octet-stream" })
      : undefined,
    remotePrefix: process.env.S3_BACKUP_PREFIX || "backups",
    log: (message) => process.stderr.write(`[backup] ${message}\n`),
  });
  process.stdout.write(
    `Logical backups: every ${Number(process.env.BACKUP_INTERVAL_HOURS || 24)}h (encrypted=${
      Boolean(process.env.BACKUP_ENCRYPTION_KEY)
    })\n`,
  );

  if (REMINDER_SWEEP_MINUTES > 0) {
    const sweepTimer = setInterval(() => {
      void runReminderSweep()
        .then((report) => {
          if (report.sent.length) {
            process.stdout.write(
              `[reminders] auto-chased ${report.sent.length} expiring consent(s)\n`,
            );
          }
        })
        .catch((error) => {
          process.stderr.write(`[reminders] sweep failed: ${error?.message || error}\n`);
        });
    }, REMINDER_SWEEP_MINUTES * 60_000);
    // Never hold the process open just for this timer.
    sweepTimer.unref?.();
    process.stdout.write(`Consent reminder sweep: every ${REMINDER_SWEEP_MINUTES} min\n`);
  } else {
    process.stdout.write("Consent reminder sweep: disabled (REMINDER_SWEEP_MINUTES=0)\n");
  }

  if (APPOINTMENT_REMINDER_MINUTES > 0) {
    const appointmentTimer = setInterval(() => {
      void runAppointmentReminderSweep()
        .then((report) => {
          if (report.queued) {
            process.stdout.write(
              `[reminders] queued ${report.queued} appointment reminder(s)\n`,
            );
          }
        })
        .catch((error) => {
          process.stderr.write(
            `[reminders] appointment sweep failed: ${error?.message || error}\n`,
          );
        });
    }, APPOINTMENT_REMINDER_MINUTES * 60_000);
    appointmentTimer.unref?.();
    process.stdout.write(
      `Appointment reminder sweep: every ${APPOINTMENT_REMINDER_MINUTES} min\n`,
    );
  } else {
    process.stdout.write(
      "Appointment reminder sweep: disabled (APPOINTMENT_REMINDER_MINUTES=0)\n",
    );
  }

  if (MEDIA_ERASURE_SWEEP_MINUTES > 0) {
    const mediaErasureTimer = setInterval(() => {
      void runMediaErasureSweep()
        .then((report) => {
          if (report.erased) {
            process.stdout.write(`[media] erased ${report.erased} queued avatar(s)\n`);
          }
        })
        .catch((error) => {
          process.stderr.write(
            `[media] erasure sweep failed: ${error?.message || error}\n`,
          );
        });
    }, MEDIA_ERASURE_SWEEP_MINUTES * 60_000);
    mediaErasureTimer.unref?.();
    process.stdout.write(
      `Media erasure sweep: every ${MEDIA_ERASURE_SWEEP_MINUTES} min\n`,
    );
  } else {
    process.stdout.write(
      "Media erasure sweep: disabled (MEDIA_ERASURE_SWEEP_MINUTES=0)\n",
    );
  }

  if (RETENTION_SWEEP_MINUTES > 0) {
    retentionTimer = setInterval(async () => {
      try {
        const report = await runRetentionSweep();
        if (report.deleted) {
          process.stdout.write(
            `[retention] anonymised ${report.deleted} inactive account(s)\n`,
          );
        }
      } catch (error) {
        process.stderr.write(`[retention] sweep failed: ${error?.message || error}\n`);
      }
    }, RETENTION_SWEEP_MINUTES * 60_000);
    retentionTimer.unref?.();
    process.stdout.write(
      `Retention sweep: every ${RETENTION_SWEEP_MINUTES} min (inactive after ${RETENTION_INACTIVE_DAYS} days)\n`,
    );
  } else {
    process.stdout.write("Retention sweep: disabled (RETENTION_SWEEP_MINUTES=0)\n");
  }
});
