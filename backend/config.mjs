// Production configuration guard (P0-15).
//
// The API used to boot happily with a default PIN pepper, published demo
// clinician accounts, log-only OTP delivery and a missing MONGODB_URI (which
// silently wrote PHI to a container-local JSON file). In production that is a
// data-loss and credential incident waiting for a deploy, so this module fails
// closed and reports every problem at once instead of the first one.
//
// Kept dependency-free so it can be unit-tested without booting the server.

export const DEFAULT_PIN_PEPPER = "samba-health-pin-pepper";
export const MIN_PIN_PEPPER_LENGTH = 32;

function value(env, key) {
  return String(env[key] ?? "").trim();
}

function flag(env, key, fallback = false) {
  const raw = value(env, key);
  if (!raw) return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

/** Which SMS/email providers the current environment variables would enable. */
export function describeProviders(env = process.env) {
  const sms = value(env, "ESMS_API_KEY")
    ? "esms"
    : value(env, "TWILIO_ACCOUNT_SID") &&
        value(env, "TWILIO_AUTH_TOKEN") &&
        value(env, "TWILIO_FROM")
      ? "twilio"
      : value(env, "AFRICASTALKING_USERNAME") && value(env, "AFRICASTALKING_API_KEY")
        ? "africastalking"
        : null;
  const email =
    value(env, "BREVO_API_KEY") && value(env, "BREVO_SENDER_EMAIL")
      ? "brevo"
      : value(env, "RESEND_API_KEY") && value(env, "RESEND_FROM")
        ? "resend"
        : null;
  return { sms, email };
}

/**
 * Validate the environment before any store connection or listener is created.
 * Returns { ok, production, errors, warnings, summary }; `summary` is safe to
 * log and never contains secrets.
 */
export function validateProductionConfig(env = process.env) {
  const nodeEnv = value(env, "NODE_ENV").toLowerCase() || "development";
  const production = nodeEnv === "production";
  const errors = [];
  const warnings = [];

  const providers = describeProviders(env);
  const anyProvider = Boolean(providers.sms || providers.email);
  const notifyMode = value(env, "NOTIFY_MODE").toLowerCase() === "live" ? "live" : "log";
  const explicitEcho = value(env, "AUTH_OTP_ECHO") !== "";
  const otpEcho = explicitEcho
    ? flag(env, "AUTH_OTP_ECHO")
    : !(notifyMode === "live" && anyProvider);
  const pepper = value(env, "PIN_PEPPER");
  const demoClinicians = flag(env, "DEMO_CLINICIANS");
  const seedDemo = flag(env, "SEED_DEMO");
  const requireVerified = flag(env, "REQUIRE_VERIFIED");
  const mongoUri = value(env, "MONGODB_URI");
  const healthToken = value(env, "HEALTH_TOKEN");

  const summary = {
    nodeEnv,
    port: Number(env.PORT || 8080),
    store: mongoUri ? "mongo" : "json",
    demoClinicians,
    seedDemo,
    notifyMode,
    providers,
    requireVerified,
    otpEcho,
    aiConfigured: Boolean(value(env, "AI_API_KEY")),
    healthDetails: Boolean(healthToken),
  };

  if (!production) {
    if (demoClinicians) {
      warnings.push(
        "Demo clinicians are enabled (published PIN 123456). Never use this mode with real patient data.",
      );
    }
    if (!mongoUri) {
      warnings.push("Using the local JSON store. Production requires MongoDB.");
    }
    return { ok: true, production: false, errors, warnings, summary };
  }

  if (!mongoUri) {
    errors.push(
      "MONGODB_URI is required in production; refusing to fall back to the container-local JSON store.",
    );
  }
  if (!pepper) {
    errors.push("PIN_PEPPER is required in production.");
  } else if (pepper === DEFAULT_PIN_PEPPER) {
    errors.push("PIN_PEPPER is still the public default. Generate a unique secret.");
  } else if (pepper.length < MIN_PIN_PEPPER_LENGTH) {
    errors.push(
      `PIN_PEPPER must be at least ${MIN_PIN_PEPPER_LENGTH} characters of random data (e.g. openssl rand -base64 48).`,
    );
  }
  if (demoClinicians) {
    errors.push("DEMO_CLINICIANS must be false in production (the demo PIN is public).");
  }
  if (seedDemo) {
    errors.push("SEED_DEMO must be false in production.");
  }
  if (notifyMode !== "live") {
    errors.push(
      "NOTIFY_MODE must be live in production so OTP codes are actually delivered.",
    );
  }
  if (!anyProvider) {
    errors.push(
      "No SMS or email provider is configured. Set ESMS_* / TWILIO_* / AFRICASTALKING_* and/or BREVO_* / RESEND_*.",
    );
  }
  if (otpEcho) {
    errors.push("AUTH_OTP_ECHO must be false in production; codes must never be returned to clients.");
  }
  if (!requireVerified) {
    errors.push("REQUIRE_VERIFIED must be true in production.");
  }
  if (!summary.aiConfigured) {
    warnings.push("AI_API_KEY is not set; the companion will report itself unavailable.");
  }
  if (!healthToken) {
    warnings.push("HEALTH_TOKEN is not set; /health/details is disabled.");
  }

  return { ok: errors.length === 0, production: true, errors, warnings, summary };
}
