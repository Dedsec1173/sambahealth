import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createRoutes } from "./routes.mjs";
import { OPENAPI_DOCUMENT } from "./openapi.mjs";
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

const routeRequest = createRoutes({
  accountBalance,
  activeCareLink,
  activeNegotiation,
  addLog,
  ageFromBirthDate,
  AI_CONFIG,
  AI_MAX_PROMPT_CHARS,
  AI_STATUS,
  AiError,
  allWallets,
  appendCompanionTurn,
  bearerToken,
  billingSummaryFor,
  buildReadableExport,
  buildThreadSummary,
  canClinicianMessagePatient,
  canPatientMessageClinician,
  canRespond,
  careFacilities,
  careRelationshipExists,
  certificationStamp,
  checkOtpSendRate,
  chooseOtpChannel,
  clientIp,
  CLINIC_TZ,
  clinicDayKey,
  clinicianByToken,
  clinicianDisplayName,
  clinicianDisplayNameLocal,
  clinicianPublic,
  closeStatus,
  companionQuota,
  companionRecordContext,
  companionThreadFor,
  consumeOtp,
  cooldownMinutes,
  daysLeft,
  deletePatientWallet,
  deliverRenewalReminder,
  describeDelivery,
  emptyAppointment,
  emptyVerification,
  ensureAppointments,
  ensureAuditArchive,
  ensureAuditChain,
  ensureBilling,
  ensureClinicianVerification,
  ensureLabOrders,
  ensureLegalHolds,
  ensureMediaErasures,
  ensureMessages,
  ensurePushTokens,
  ensureReferrals,
  ensureRefills,
  ensureVerification,
  ensureWallet,
  existsSync,
  fhirAccess,
  fhirIncludesContact,
  fhirPatient,
  findClinicianById,
  findGrant,
  findGrantByCode,
  findSurveyTemplate,
  formatSurveyAnswerSummary,
  formatVitalValue,
  formatWhenLabel,
  formatXaf,
  grantForCareLink,
  grantIsLive,
  hashPin,
  healthDetailsAllowed,
  indexConsent,
  integrityHash,
  isDuplicateReferral,
  issueOtp,
  issuePatientSession,
  issueProviderSession,
  isWithinAvailability,
  join,
  ledgerFor,
  linksForClinician,
  listPublicClinicians,
  listThreadsForClinician,
  listThreadsForPatient,
  liveCareLinksForClinician,
  loginGuard,
  loginKeys,
  markThreadRead,
  markVerificationLock,
  MAX_MEDIA_JSON_BYTES,
  messagesForThread,
  metrics,
  money,
  newSambaId,
  normalize,
  normalizeAvailability,
  normalizeEmail,
  normalizeLabOrder,
  normalizeLanguage,
  normalizeNotificationPrefs,
  normalizePatientRecord,
  normalizePhone,
  normalizeReferralInput,
  normalizeSurveyAnswers,
  normalizeTimeOff,
  normalizeUsername,
  normalizeWindow,
  observability,
  openSlotsFor,
  OTP_TTL_MS,
  otpKey,
  paginateItems,
  parsePageRequest,
  parseThreadParticipants,
  patientCareTeam,
  patientChannels,
  patientExportPayload,
  patientRefFor,
  persist,
  persistAtomicNow,
  persistCritical,
  pickText,
  PIN_PEPPER,
  positiveNumber,
  postAvailabilityMessage,
  PROVIDER_WEB_ROOT,
  publicBillingAccount,
  publicMessage,
  publicSurveyTemplate,
  randomUUID,
  readBody,
  readFileSync,
  recordOtpSend,
  reindexUsernames,
  reminderCooldownRemaining,
  REQUIRE_VERIFIED,
  requireAdmin,
  requireClinicianAuth,
  requirePatientAuth,
  resolveAccount,
  resolvePatientAccount,
  resolveReferralTarget,
  responseStatus,
  RETENTION_INACTIVE_DAYS,
  revokeAllSessions,
  revokeSessionToken,
  runAppointmentReminderSweep,
  runCompanionAgent,
  runMediaErasureSweep,
  runReminderSweep,
  runRetentionSweep,
  sanitizeHistory,
  saveAvatarFile,
  seedBillingForPatient,
  send,
  sendDownload,
  sendFhirCollection,
  sendPrivateJson,
  serveMedia,
  serveProvider,
  serveWeb,
  sessionIndex,
  sortLabOrders,
  splitList,
  splitReferrals,
  store,
  storeSync,
  surveyTemplates,
  syncCertificationValue,
  syncWalletAppointment,
  threadHistoryTurns,
  threadIdFor,
  tokenFingerprint,
  TRUST_PROXY,
  updateNotificationPrefs,
  verificationLockOk,
  verifyAuditChain,
  verifyPin,
  walletByPhone,
  walletByToken,
  walletByUsername,
  walletPayload,
  walletSummaryPayload,
  WEB_ROOT,
});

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

    if (method === "GET" && path === "/openapi.json") {
      send(res, 200, OPENAPI_DOCUMENT, { "Cache-Control": "public, max-age=300" });
      return;
    }

    const handled = await routeRequest(req, res, { path, method, url });
    if (handled) return;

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
