import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createRoutes } from "./routes.mjs";
import {
  bindBillingStore,
  ensureBilling,
  money,
  formatXaf,
  seedBillingForPatient,
  accountBalance,
  publicBillingAccount,
  billingSummaryFor,
} from "./billing.mjs";
import {
  careFacilities,
  publicMessage,
  surveyTemplates,
  findSurveyTemplate,
  publicSurveyTemplate,
  normalizeSurveyAnswers,
  formatSurveyAnswerSummary,
  threadIdFor,
} from "./care.mjs";
import { fhirPatient, fhirBundle, fhirFromRecord, fhirRoleKinds, fhirAllowedKinds, fhirIncludesContact } from "./fhir.mjs";
import { createAudit } from "./audit.mjs";
import { createAuthentication } from "./authentication.mjs";
import { createCompanion } from "./companion.mjs";
import { createConsent } from "./consent.mjs";
import { createMedia } from "./media.mjs";
import { createMessaging } from "./messaging.mjs";
import { createNotifications } from "./notifications.mjs";
import { createPatientRecords } from "./patient-records.mjs";
import { createScheduling } from "./scheduling.mjs";
import { demoClinicalRecords } from "./demo-records.mjs";
import {
  ageFromBirthDate,
  emptyVerification,
  ensureClinicianVerification,
  ensureVerification,
  formatVitalValue,
  maskDest,
  newSambaId,
  normalizeEmail,
  normalizePatientRecord,
  normalizePhone,
  normalizeUsername,
  patientChannels,
  pickText,
  splitList,
} from "./identity.mjs";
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
  hasPendingLocalChange,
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
  clinicianReminderLeads,
  DEFAULT_REMINDER_LEADS,
  dueReminderStage,
  effectiveReminderLeads,
  normalizeNotificationPrefs,
  quietDeferralMs,
  updateClinicianReminderSettings,
  updateNotificationPrefs,
} from "./appointment-reminders.mjs";
import { createCareNetwork } from "./care-network.mjs";
import { normalizeLabProfile } from "./lab-catalog.mjs";
import { clinicianApprovalStatus, isTestClinician } from "./account-filter.mjs";
import { normalizePharmacyProfile } from "./formulary.mjs";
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
  canClose,
  canRespond,
  canWithdraw,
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
import { closeSharedSignupThrottle } from "./shared-signup-throttle.mjs";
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
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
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

// Patient sessions last a week; a clinician shift lasts 12 hours by default.
const PATIENT_SESSION_TTL_MS =
  positiveNumber(process.env.PATIENT_SESSION_DAYS, 7) * 86400000;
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
  email: "crugerstark@gmail.com",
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
bindBillingStore(store);
const {
  activeCareLink,
  activeNegotiation,
  buildThreadSummary,
  canClinicianMessagePatient,
  canPatientMessageClinician,
  careRelationshipExists,
  clinicianDisplayName,
  ensureMessages,
  invalidateCareLinkIndex,
  linksForClinician,
  listThreadsForClinician,
  listThreadsForPatient,
  liveCareLinksForClinician,
  markThreadRead,
  messagesForThread,
  parseThreadParticipants,
  patientCareTeam,
  postAvailabilityMessage,
} = createMessaging({
  getStore: () => store,
  persist,
  randomUUID,
  threadIdFor,
  walletByPhone,
  findClinicianById,
  clinicianPublic,
  careLinkIsLive,
});
const {
  emptyAppointment,
  ensureAppointments,
  ensureLabOrders,
  ensureReferrals,
  ensureRefills,
  formatWhenLabel,
  nextAppointmentFor,
  openSlotsFor,
  syncWalletAppointment,
} = createScheduling({
  getStore: () => store,
  walletByPhone,
  threadIdFor,
  listOpenSlots,
  normalizeAvailability,
});
const {
  addLog,
  ensureAuditArchive,
  ensureAuditChain,
  ensureLegalHolds,
  integrityHash,
  legalHoldFor,
} = createAudit({
  getStore: () => store,
  randomUUID,
  backfillAuditChain,
  appendAuditEvent,
});
const sessionIndex = new Map();
const {
  eraseMediaKey,
  erasePatientMedia,
  mediaKeyFromWallet,
  runMediaErasureSweep,
  saveAvatarFile,
  serveMedia,
} = createMedia({
  persist,
  S3_MEDIA,
  MEDIA_ROOT,
  AVATAR_MAX_BYTES,
  MIME,
  securityHeaders,
  corsHeaders,
  PRODUCTION,
  ALLOWED_ORIGINS,
  ensureMediaErasures,
  retryMediaErasures,
  storeSync,
});
const {
  appendCompanionTurn,
  companionQuota,
  companionRecordContext,
  companionThreadFor,
  threadHistoryTurns,
} = createCompanion({
  getStore: () => store,
  AI_CONFIG,
  normalizePhone,
  ensureRefills,
  buildRecordContext,
});
const {
  deliverRenewalReminder,
  drainOutbox,
  ensureOutbox,
  ensurePushTokens,
  queueOutbox,
  removePushTokensForPhone,
  runAppointmentReminderSweep,
  runReminderSweep,
} = createNotifications({
  getStore: () => store,
  persistCritical,
  persistAtomicNow,
  randomUUID,
  threadIdFor,
  ensureMessages,
  clinicianDisplayName,
  patientChannels,
  normalizePhone,
  maskDestination,
  walletByPhone,
  findClinicianById,
  ensureAppointments,
  addLog,
  newOutboxRecord,
  processOutbox,
  sendSmsLive,
  sendEmailLive,
  PUSH_SENDER,
  NOTIFY_MODE,
  buildRenewalReminder,
  shouldAutoRemind,
  describeDelivery,
  grantForCareLink,
  appointmentReminderDue,
  dueReminderStage,
  appointmentReminderMarker,
  appointmentReminderTemplate,
  normalizeNotificationPrefs,
  effectiveReminderLeads,
  quietDeferralMs,
});
const {
  bearerToken,
  checkOtpSendRate,
  chooseOtpChannel,
  clinicianByToken,
  consumeOtp,
  issueOtp,
  issuePatientSession,
  issueProviderSession,
  markVerificationLock,
  migrateLegacySessions,
  otpKey,
  pruneSessions,
  recordOtpSend,
  reindexSessions,
  requireAdmin,
  requireClinicianAuth,
  requirePatientAuth,
  resolveAccount,
  resolvePatientAccount,
  revokeAllSessions,
  revokeSessionToken,
  verificationLockOk,
  walletByToken,
} = createAuthentication({
  getStore: () => store,
  persist,
  persistCritical,
  randomUUID,
  sessionIndex,
  metrics,
  hashOtpCode,
  hashSessionToken,
  newSessionToken,
  touchSession,
  buildLegacySession,
  walletByPhone,
  walletByUsername,
  allWallets,
  findWalletBySambaId,
  send,
  // Resolved lazily: the record projection is created after authentication.
  walletPayload: (...args) => walletPayload(...args),
  clinicianPublic,
  normalizePhone,
  normalizeEmail,
  normalizeUsername,
  patientChannels,
  PIN_PEPPER,
  OTP_TTL_MS,
  MAX_SESSIONS_PER_ACCOUNT,
  PATIENT_SESSION_TTL_MS,
  PROVIDER_SESSION_TTL_MS,
  OTP_SEND_STATE_KEY,
  OTP_RESEND_COOLDOWN_MS,
  OTP_DAILY_SEND_LIMIT,
  VERIFY_FAIL_LOCK_MS,
  NOTIFY_MODE,
  AUTH_OTP_ECHO,
  guardCheckOtpSendRate,
  guardRecordOtpSend,
  guardPruneOtpSendState,
  isOtpSendLocked,
  deliverOtpCodeLive,
  notifyProviderStatus,
  maskDest,
});
const {
  buildReminders,
  certificationStamp,
  deletePatientWallet,
  ensureWalletClinicalRecords,
  ledgerFor,
  patientExportPayload,
  runRetentionSweep,
  syncCertificationValue,
  walletPayload,
  walletSummaryPayload,
} = createPatientRecords({
  getStore: () => store,
  persist,
  persistCritical,
  normalizePhone,
  normalizePatientRecord,
  emptyAppointment,
  nextAppointmentFor,
  ensureRefills,
  ensureVerification,
  patientChannels,
  patientCareTeam,
  billingSummaryFor,
  ensureBilling,
  publicBillingAccount,
  buildPatientExport,
  publicMessage,
  grantIsLive,
  notifyProviderStatus,
  REQUIRE_VERIFIED,
  ensureAuditChain,
  ensureAuditArchive,
  ensureLegalHolds,
  legalHoldFor,
  patientRefFor,
  deletionDecision,
  retentionDue,
  legalHoldIsActive,
  erasePatientMedia,
  ensureMediaErasures,
  queueMediaErasure,
  removePushTokensForPhone,
  reindexSessions,
  // Consent indexes are created after records; resolve at call time.
  reindexConsentsForWallet: (...args) => reindexConsentsForWallet(...args),
  reindexUsernames,
  invalidateCareLinkIndex,
  appendAuditEvent,
  RETENTION_INACTIVE_DAYS,
});
// Consent share codes are unique enough to index in memory; this replaces the
// per-request scan of every wallet. Mongo gets the same path via its index.
const consentIndex = new Map();
const {
  findGrant,
  findGrantByCode,
  indexConsent,
  reindexConsents,
  reindexConsentsForWallet,
  fhirAccess,
  sendFhirCollection,
} = createConsent({
  getStore: () => store,
  consentIndex,
  walletByToken,
  bearerToken,
  send,
  addLog,
  persist,
  fhirAllowedKinds,
  fhirBundle,
  fhirFromRecord,
});
// Phase 2 / P1-01: username and clinician-roster lookups no longer scan every
// wallet/link on each request. Both caches are invalidated on local writes and
// change-stream updates.
const usernameIndex = createUsernameIndex();
const clinicianDisplayNameLocal = clinicianDisplayName;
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

function applyRemoteChange(change) {
  const descriptor = STORE_COLLECTIONS.find((item) => item.collection === change.collection);
  if (!descriptor) return;
  // The echo of our own previous flush carries the state from before an edit that
  // is still waiting to be written. Applying it would roll that document back in
  // memory, and the edit would then never reach the database (a prescription
  // written moments after a care link was created used to disappear this way).
  // Skip it: the pending batch publishes the newer local version on its way out.
  // Two sources, because a write spends its life in two places: the tracker while
  // the request holds it, then the sync batch after persist() takes it away.
  const pendingLocally =
    hasPendingLocalChange(mutationTracker.peek(), descriptor.key, change.id) ||
    storeSync.hasPendingWrite?.(descriptor.collection, change.id) === true;
  if (pendingLocally) return;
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
  empty.clinicLedger = seedClinicLedger();
}

function seedClinicLedger() {
  const rows = [
    ["2026-01-05","Income","Consultation fees","General consultation x3","Cash","Walk-in patients",15000,0],
    ["2026-01-05","Income","Laboratory tests","Blood panel + malaria RDT","Cash","Patient Nkembi",8000,0],
    ["2026-01-06","Income","Pharmacy / medicines","Amoxicillin + Paracetamol","Cash","Patient Fotsing",4500,0],
    ["2026-01-06","Expense","Medicines / drugs purchase","Restock antimalarials","MTN MoMo","CENAME Bamenda",0,35000],
    ["2026-01-07","Income","Consultation fees","General consultation x5","Cash","Walk-in patients",25000,0],
    ["2026-01-07","Income","Injections / procedures","IM injections x4","Cash","Various patients",6000,0],
    ["2026-01-08","Income","Dressings / wound care","Wound dressing x2","Cash","Walk-in patients",3000,0],
    ["2026-01-08","Expense","Medical consumables","Gloves + cotton wool + gauze","Cash","Pharmacy Ndop",0,12000],
    ["2026-01-10","Income","Maternity / antenatal","ANC visit x2","Cash","Walk-in patients",10000,0],
    ["2026-01-10","Income","Laboratory tests","Urine analysis x3","Cash","Various patients",6000,0],
    ["2026-01-12","Expense","Staff salaries / wages","Nurse salary January","Bank","Nurse Mbah",0,85000],
    ["2026-01-12","Expense","Staff salaries / wages","Lab tech salary January","Bank","Lab tech Fon",0,75000],
    ["2026-01-15","Income","Consultation fees","General consultation x8","Cash","Walk-in patients",40000,0],
    ["2026-01-15","Income","Ultrasound / imaging","Obstetric ultrasound","Cash","Patient Ndi",15000,0],
    ["2026-01-18","Income","Laboratory tests","Full blood count x2","Cash","Various patients",12000,0],
    ["2026-01-18","Expense","Electricity / water","ENEO bill January","MTN MoMo","ENEO",0,18000],
    ["2026-01-20","Income","Pharmacy / medicines","Medication dispensing x6","Cash","Various patients",9000,0],
    ["2026-01-20","Income","Minor surgery","Abscess drainage","Cash","Patient Tita",20000,0],
    ["2026-01-22","Expense","Generator fuel","Diesel 40L","Cash","Station Total Ndop",0,28000],
    ["2026-01-25","Income","Consultation fees","General consultation x6","Cash","Walk-in patients",30000,0],
    ["2026-01-25","Income","Vaccination / immunisation","Childhood vaccines x4","Cash","Walk-in patients",8000,0],
    ["2026-01-28","Expense","Cleaning / waste disposal","Monthly waste collection","Cash","Hysacam agent",0,10000],
    ["2026-01-30","Income","Admissions / observation","24h observation x1","Cash","Patient Wirba",25000,0],
    ["2026-01-30","Expense","Internet / telephone","Internet + phone bundle","MTN MoMo","MTN",0,8000],
    ["2026-02-03","Income","Consultation fees","General consultation x4","Cash","Walk-in patients",20000,0],
    ["2026-02-03","Income","Laboratory tests","Malaria RDT x5","Cash","Various patients",10000,0],
    ["2026-02-05","Income","Pharmacy / medicines","Medication dispensing x4","Cash","Various patients",6000,0],
    ["2026-02-05","Expense","Medicines / drugs purchase","Restock antibiotics","MTN MoMo","CENAME Bamenda",0,42000],
    ["2026-02-07","Income","Injections / procedures","IV infusion x2","Cash","Walk-in patients",8000,0],
    ["2026-02-07","Income","Dressings / wound care","Wound dressing x3","Cash","Walk-in patients",4500,0],
    ["2026-02-10","Income","Consultation fees","General consultation x7","Cash","Walk-in patients",35000,0],
    ["2026-02-10","Income","Maternity / antenatal","ANC + delivery","Cash","Patient Che",45000,0],
    ["2026-02-12","Expense","Staff salaries / wages","Nurse salary February","Bank","Nurse Mbah",0,85000],
    ["2026-02-12","Expense","Staff salaries / wages","Lab tech salary February","Bank","Lab tech Fon",0,75000],
    ["2026-02-15","Income","Laboratory tests","Blood panel x3","Cash","Various patients",12000,0],
    ["2026-02-15","Income","Ultrasound / imaging","Pelvic ultrasound","Cash","Patient Ngwa",15000,0],
    ["2026-02-18","Expense","Electricity / water","ENEO bill February","MTN MoMo","ENEO",0,18000],
    ["2026-02-20","Income","Consultation fees","General consultation x5","Cash","Walk-in patients",25000,0],
    ["2026-02-20","Income","Minor surgery","Wound suturing","Cash","Patient Bih",15000,0],
    ["2026-02-22","Expense","Generator fuel","Diesel 35L","Cash","Station Total Ndop",0,24500],
    ["2026-02-25","Income","Pharmacy / medicines","Medication dispensing x8","Cash","Various patients",12000,0],
    ["2026-02-25","Income","Vaccination / immunisation","Childhood vaccines x3","Cash","Walk-in patients",6000,0],
    ["2026-02-28","Expense","Cleaning / waste disposal","Monthly waste collection","Cash","Hysacam agent",0,10000],
    ["2026-02-28","Income","Admissions / observation","48h observation x1","Cash","Patient Tanyi",35000,0],
    ["2026-02-28","Expense","Internet / telephone","Internet + phone bundle","MTN MoMo","MTN",0,8000],
    ["2026-03-02","Income","Consultation fees","General consultation x6","Cash","Walk-in patients",30000,0],
    ["2026-03-02","Income","Laboratory tests","Widal test + blood panel","Cash","Patient Suh",10000,0],
    ["2026-03-04","Expense","Medicines / drugs purchase","Restock IV fluids + ORS","Cash","CENAME Bamenda",0,28000],
    ["2026-03-05","Income","Dressings / wound care","Burn dressing x2","Cash","Walk-in patients",5000,0],
    ["2026-03-05","Income","Injections / procedures","IM injections x6","Cash","Various patients",9000,0],
    ["2026-03-08","Income","Maternity / antenatal","ANC visit x3","Cash","Walk-in patients",15000,0],
    ["2026-03-08","Income","Pharmacy / medicines","Medication dispensing x5","Cash","Various patients",7500,0],
    ["2026-03-10","Expense","Staff salaries / wages","Nurse salary March","Bank","Nurse Mbah",0,85000],
    ["2026-03-10","Expense","Staff salaries / wages","Lab tech salary March","Bank","Lab tech Fon",0,75000],
    ["2026-03-12","Income","Consultation fees","General consultation x9","Cash","Walk-in patients",45000,0],
    ["2026-03-12","Income","Laboratory tests","Full panel x4","Cash","Various patients",16000,0],
    ["2026-03-15","Income","Ultrasound / imaging","Obstetric ultrasound x2","Cash","Various patients",30000,0],
    ["2026-03-15","Expense","Electricity / water","ENEO bill March","MTN MoMo","ENEO",0,20000],
    ["2026-03-18","Income","Minor surgery","Circumcision","Cash","Patient Nfor",25000,0],
    ["2026-03-18","Expense","Equipment maintenance","Autoclave repair","Cash","Technician Bamenda",0,35000],
    ["2026-03-20","Income","Consultation fees","General consultation x5","Cash","Walk-in patients",25000,0],
    ["2026-03-20","Income","Vaccination / immunisation","Vaccines x5","Cash","Walk-in patients",10000,0],
    ["2026-03-22","Expense","Generator fuel","Diesel 45L","Cash","Station Total Ndop",0,31500],
    ["2026-03-25","Income","Pharmacy / medicines","Medication dispensing x7","Cash","Various patients",10500,0],
    ["2026-03-25","Income","Admissions / observation","24h observation x2","Cash","Walk-in patients",50000,0],
    ["2026-03-28","Expense","Cleaning / waste disposal","Monthly waste collection","Cash","Hysacam agent",0,10000],
    ["2026-03-28","Expense","Internet / telephone","Internet + phone bundle","MTN MoMo","MTN",0,8000],
    ["2026-03-30","Income","Donations / grants","NGO health grant Q1","Bank","Health Africa NGO",150000,0],
    ["2026-03-30","Income","Other clinical services","Medical certificates x4","Cash","Various patients",8000,0],
  ];
  return rows.map(([date, type, category, description, method, counterparty, income, expense], i) => ({
    id: `ledger-${String(i + 1).padStart(3, "0")}`,
    facility: "Bamunka Ndop Clinic",
    date,
    type,
    category,
    description,
    method,
    counterparty,
    income,
    expense,
    createdBy: "admin",
    createdAt: new Date(date + "T08:00:00Z").toISOString(),
  }));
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
  if (!Array.isArray(store.clinicLedger)) store.clinicLedger = [];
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

function ensureMediaErasures() {
  if (!Array.isArray(store.mediaErasures)) store.mediaErasures = [];
  return store.mediaErasures;
}

function ensureClinicLedger() {
  if (!Array.isArray(store.clinicLedger)) store.clinicLedger = [];
  return store.clinicLedger;
}

/**
 * Queue a reminder before touching the network. The request returns as soon as
 * the row is durable in memory; the worker below retries with backoff and marks
 * permanently failed rows `dead` for operator inspection.
 */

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
  return /\/(?:profile|avatar|result)(?:\/|$)/.test(path) ? MAX_MEDIA_JSON_BYTES : MAX_JSON_BYTES;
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
    address: clinician.address || "",
    latitude: clinician.latitude ?? null,
    longitude: clinician.longitude ?? null,
    phone: clinician.phone || "",
    email: clinician.email || "",
    yearsExperience: Number(clinician.yearsExperience || 0),
    languages: Array.isArray(clinician.languages) ? clinician.languages : [],
    bio: clinician.bio || "",
    photoUrl: clinician.photoUrl || "",
    // Only doctors take consultations; a lab or pharmacy keeps its own
    // opening hours in its profile, never a doctor-style weekly schedule.
    availability: clinician.role === "doctor" ? normalizeAvailability(clinician.availability) : null,
    verification: ensureClinicianVerification(clinician),
    // Accounts created before approvals existed count as approved.
    approval: { status: clinician.approval?.status || "approved" },
  };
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

function listPublicClinicians(query = "", role = "doctor") {
  const needle = String(query || "").trim().toLowerCase();
  return Object.values(store.clinicians || {})
    .filter((item) => {
      if (role && item.role !== role) return false;
      if (item.closedAt) return false;
      if (clinicianApprovalStatus(item) !== "approved") return false;
      if (isTestClinician(item)) return false;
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
  // Local demo only: the seeded laboratory and pharmacy publish a profile so
  // the patient app has a bookable lab and live stock to show.
  if (DEMO_CLINICIANS) {
    const lab = store.clinicians.bonanjo;
    if (lab?.role === "lab" && !lab.labProfile) {
      lab.labProfile = normalizeLabProfile({
        lat: 4.0442,
        lng: 9.6912,
        address: "Rue Joss, Bonanjo",
        city: "Douala",
        phone: "677000300",
        hours: { open: "07:30", close: "16:30", days: [0, 1, 2, 3, 4, 5, 6] },
        homeCollection: true,
        published: true,
        exams: [
          { code: "nfs", price: 5000, turnaroundHours: 6 },
          { code: "glycemie", price: 2000, turnaroundHours: 2 },
          { code: "hba1c", price: 8000, turnaroundHours: 24 },
          { code: "malaria", price: 2500, turnaroundHours: 2 },
          { code: "creatinine", price: 3000, turnaroundHours: 6 },
          { code: "ionogram", price: 6000, turnaroundHours: 6 },
          { code: "lipids", price: 9000, turnaroundHours: 24 },
          { code: "urine", price: 6000, turnaroundHours: 48 },
          { code: "widal", price: 4000, turnaroundHours: 24 },
        ],
      }).profile;
      changed = true;
    }
    const pharmacy = store.clinicians.deido;
    if (pharmacy?.role === "pharmacist" && !pharmacy.pharmacyProfile) {
      pharmacy.pharmacyProfile = normalizePharmacyProfile({
        lat: 4.0612,
        lng: 9.7094,
        address: "Marché Deido",
        city: "Douala",
        phone: "677000200",
        hours: "Daily 08:00–21:00",
        delivery: true,
        published: true,
        stock: [
          { name: "Amlodipine 5 mg", status: "in_stock", price: 1500 },
          { name: "Paracetamol 500 mg", status: "in_stock", price: 500 },
          { name: "Metformin 500 mg", status: "low", price: 1800 },
          { name: "Coartem", status: "in_stock", price: 3500 },
          { name: "Augmentin 1 g", status: "out", price: 6500 },
          { name: "Losartan 50 mg", status: "in_stock", price: 2500 },
        ],
      }).profile;
      changed = true;
    }
  }
  for (const clinician of Object.values(store.clinicians || {})) {
    if (clinician.role === "doctor" && !clinician.availability) {
      clinician.availability = defaultAvailability();
      changed = true;
    }
    // Laboratories and pharmacies never carry a doctor title or clinic hours.
    if (clinician.role !== "doctor") {
      if (/^dr\.?$/i.test(String(clinician.title || "").trim())) {
        clinician.title = clinician.role === "lab" ? "Lab." : clinician.role === "pharmacist" ? "Pharm." : "";
        changed = true;
      }
      if (clinician.availability) {
        clinician.availability = null;
        changed = true;
      }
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

function allWallets() {
  return Object.values(store.wallets || {});
}

function walletByPhone(phone) {
  return store.wallets[phone] || null;
}

function ensureWallet(phone) {
  if (!store.wallets[phone]) {
    store.wallets[phone] = emptyWalletSlot();
  }
  return store.wallets[phone];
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
    // Report D8: without an explicit charset a conforming client may decode
    // these UTF-8 bytes as Latin-1, so every non-ASCII character in a message
    // arrives mangled. Say what the body actually is.
    "Content-Type": "application/json; charset=utf-8",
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

const careNetwork = createCareNetwork({
  getStore: () => store,
  persist,
  randomUUID,
  send,
  readBody,
  sendDownload,
  MAX_MEDIA_JSON_BYTES,
  requirePatientAuth,
  requireClinicianAuth,
  walletByToken,
  clinicianByToken,
  bearerToken,
  walletByPhone,
  normalizePhone,
  addLog,
  integrityHash,
  careFacilities,
  findClinicianById,
  clinicianDisplayNameLocal,
  listPublicClinicians,
  openSlotsFor,
  activeCareLink,
  activeNegotiation,
  isWithinAvailability,
  normalizeAvailability,
  ensureLabOrders,
  ensureRefills,
  ensureAppointments,
  ensureMessages,
  threadIdFor,
  postAvailabilityMessage,
  formatWhenLabel,
  syncWalletAppointment,
  publicMessage,
  canPatientMessageClinician,
  patientCareTeam,
  queueOutbox,
  ensurePushTokens,
  drainOutbox,
});

const routeRequest = createRoutes({
  careNetwork,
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
  canClose,
  canPatientMessageClinician,
  canRespond,
  canWithdraw,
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
  ensureClinicLedger,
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
  clinicianReminderLeads,
  DEFAULT_REMINDER_LEADS,
  normalizeNotificationPrefs,
  normalizePatientRecord,
  normalizePhone,
  normalizeReferralInput,
  normalizeSurveyAnswers,
  normalizeTimeOff,
  normalizeUsername,
  normalizeWindow,
  notifyProviderStatus,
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
  APPOINTMENT_REMINDER_MINUTES,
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
  updateClinicianReminderSettings,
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

    // Laboratories, pharmacies, reminders: their own route table, tried first.
    if (await careNetwork.route(req, res, { path, method, url })) return;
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
  try {
    await closeSharedSignupThrottle();
  } catch {
    /* a cache connection is not worth delaying exit for */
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
          if (report.queued || report.messages) {
            process.stdout.write(
              `[reminders] ${report.messages || 0} appointment reminder message(s), ${report.queued} delivery(ies) queued\n`,
            );
          }
          return careNetwork.runPersonalReminderSweep();
        })
        .then((report) => {
          if (report?.due) {
            process.stdout.write(`[reminders] ${report.due} personal reminder(s) due\n`);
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
