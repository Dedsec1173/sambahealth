import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PIN_PEPPER,
  MIN_PIN_PEPPER_LENGTH,
  describeProviders,
  validateProductionConfig,
} from "./config.mjs";

function productionEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    MONGODB_URI: "mongodb+srv://user:pass@cluster.example/samba",
    PIN_PEPPER: "p".repeat(48),
    DEMO_CLINICIANS: "false",
    SEED_DEMO: "false",
    NOTIFY_MODE: "live",
    BREVO_API_KEY: "brevo-key",
    BREVO_SENDER_EMAIL: "clinic@samba.health",
    AUTH_OTP_ECHO: "false",
    REQUIRE_VERIFIED: "true",
    ...overrides,
  };
}

test("a complete production configuration passes", () => {
  const result = validateProductionConfig(productionEnv());
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.summary.store, "mongo");
  assert.equal(result.summary.notifyMode, "live");
  assert.equal(result.summary.providers.email, "brevo");
  assert.equal(result.summary.healthDetails, false);
});

test("missing MONGODB_URI fails closed", () => {
  const result = validateProductionConfig(productionEnv({ MONGODB_URI: "" }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("MONGODB_URI")));
});

test("the public default pepper is rejected", () => {
  const result = validateProductionConfig(
    productionEnv({ PIN_PEPPER: DEFAULT_PIN_PEPPER }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("public default")));
});

test("a short pepper is rejected", () => {
  const result = validateProductionConfig(
    productionEnv({ PIN_PEPPER: "x".repeat(MIN_PIN_PEPPER_LENGTH - 1) }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("at least")));
});

test("demo clinicians and demo seeding are rejected in production", () => {
  const result = validateProductionConfig(
    productionEnv({ DEMO_CLINICIANS: "true", SEED_DEMO: "true" }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("DEMO_CLINICIANS")));
  assert.ok(result.errors.some((message) => message.includes("SEED_DEMO")));
});

test("log-only notifications are rejected in production", () => {
  const result = validateProductionConfig(productionEnv({ NOTIFY_MODE: "log" }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("NOTIFY_MODE")));
});

test("live mode without any provider is rejected", () => {
  const result = validateProductionConfig(
    productionEnv({ BREVO_API_KEY: "", BREVO_SENDER_EMAIL: "" }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("provider")));
});

test("echoing OTP codes is rejected in production", () => {
  const result = validateProductionConfig(productionEnv({ AUTH_OTP_ECHO: "true" }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("AUTH_OTP_ECHO")));
});

test("unverified accounts are rejected in production", () => {
  const result = validateProductionConfig(productionEnv({ REQUIRE_VERIFIED: "false" }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("REQUIRE_VERIFIED")));
});

test("every problem is reported at once, not just the first", () => {
  const result = validateProductionConfig({
    NODE_ENV: "production",
    PIN_PEPPER: DEFAULT_PIN_PEPPER,
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 6, `expected 6+ errors, got ${result.errors.length}`);
});

test("development mode stays permissive but warns about the JSON store", () => {
  const result = validateProductionConfig({ NODE_ENV: "development" });
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((message) => message.includes("JSON store")));
  assert.equal(result.summary.store, "json");
});

test("providers are detected for both channels", () => {
  const providers = describeProviders({
    TWILIO_ACCOUNT_SID: "AC1",
    TWILIO_AUTH_TOKEN: "token",
    TWILIO_FROM: "+15551230000",
    RESEND_API_KEY: "re-key",
    RESEND_FROM: "clinic@samba.health",
  });
  assert.deepEqual(providers, { sms: "twilio", email: "resend" });
});

test("eSMS Africa is the preferred SMS provider when its key is present", () => {
  const providers = describeProviders({
    ESMS_API_KEY: "esms_test_key",
    TWILIO_ACCOUNT_SID: "AC1",
    TWILIO_AUTH_TOKEN: "token",
    TWILIO_FROM: "+15551230000",
  });
  assert.equal(providers.sms, "esms");
});
