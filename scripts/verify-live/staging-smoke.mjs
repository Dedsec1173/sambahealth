#!/usr/bin/env node
/**
 * Phase 3 / P0-12: post-deploy staging smoke test.
 *
 * Required:
 *   SMOKE_BASE_URL=https://staging.example.com
 *
 * Optional (strongly recommended for a real deployment gate):
 *   SMOKE_PATIENT_PHONE=... SMOKE_PATIENT_PIN=...
 *   SMOKE_PROVIDER_USERNAME=... SMOKE_PROVIDER_PIN=...
 *
 * It calls only health endpoints and authentication, reads the patient wallet
 * summary, then revokes the sessions it created. It never creates clinical data
 * and never prints tokens.
 */
const BASE_URL = String(process.env.SMOKE_BASE_URL || "").replace(/\/+$/, "");
const PATIENT_PHONE = String(
  process.env.SMOKE_PATIENT_PHONE || process.env.SMOKE_PATIENT_USERNAME || "",
).trim();
const PATIENT_PIN = String(process.env.SMOKE_PATIENT_PIN || "").trim();
const PROVIDER_USERNAME = String(process.env.SMOKE_PROVIDER_USERNAME || "").trim();
const PROVIDER_PIN = String(process.env.SMOKE_PROVIDER_PIN || "").trim();

if (!BASE_URL) {
  process.stderr.write("SMOKE_FAILED SMOKE_BASE_URL is required\n");
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // The caller reports the status and path only.
  }
  return { status: response.status, json, headers: response.headers };
}

async function smokePatient() {
  const signedIn = await request("/v1/auth/patient", {
    method: "POST",
    body: { identifier: PATIENT_PHONE, pin: PATIENT_PIN },
  });
  assert(signedIn.status === 200, `patient sign-in returned ${signedIn.status}`);
  assert(signedIn.json?.token, "patient sign-in returned no token");

  const summary = await request("/v1/wallet/summary", { token: signedIn.json.token });
  assert(summary.status === 200, `wallet summary returned ${summary.status}`);
  assert(summary.json?.patient?.fullName, "wallet summary has no patient");

  const signedOut = await request("/v1/auth/logout", {
    method: "POST",
    token: signedIn.json.token,
  });
  assert(signedOut.status === 200, `logout returned ${signedOut.status}`);
  assert(Number(signedOut.json?.revoked) >= 1, "logout did not revoke the session");

  const afterLogout = await request("/v1/wallet/summary", {
    token: signedIn.json.token,
  });
  assert(afterLogout.status === 401, `revoked token still returned ${afterLogout.status}`);
  process.stdout.write("SMOKE_PATIENT_OK\n");
}

async function smokeProvider() {
  const signedIn = await request("/v1/auth/provider", {
    method: "POST",
    body: { username: PROVIDER_USERNAME, pin: PROVIDER_PIN },
  });
  assert(signedIn.status === 200, `provider sign-in returned ${signedIn.status}`);
  assert(signedIn.json?.token, "provider sign-in returned no token");

  const me = await request("/v1/provider/me", { token: signedIn.json.token });
  assert(me.status === 200, `provider profile returned ${me.status}`);
  assert(me.json?.profile?.username, "provider profile has no username");

  const signedOut = await request("/v1/auth/logout", {
    method: "POST",
    token: signedIn.json.token,
  });
  assert(signedOut.status === 200, `provider logout returned ${signedOut.status}`);
  assert(Number(signedOut.json?.revoked) >= 1, "provider logout did not revoke the session");
  process.stdout.write("SMOKE_PROVIDER_OK\n");
}

async function main() {
  const health = await request("/health");
  assert(health.status === 200, `/health returned ${health.status}`);
  assert(health.json?.ok === true, "/health is not ok");
  assert(health.json?.service === "samba-health-api", "/health service name changed");
  assert(health.headers.get("x-request-id"), "/health has no X-Request-Id");

  const ready = await request("/health/ready");
  assert(ready.status === 200, `/health/ready returned ${ready.status}`);
  assert(ready.json?.ready === true, "readiness is false");

  const details = await request("/health/details");
  assert(details.status === 404, `public diagnostics returned ${details.status}`);
  process.stdout.write("SMOKE_HEALTH_OK\n");

  let authenticated = false;
  if (PATIENT_PHONE && PATIENT_PIN) {
    await smokePatient();
    authenticated = true;
  }
  if (PROVIDER_USERNAME && PROVIDER_PIN) {
    await smokeProvider();
    authenticated = true;
  }
  if (!authenticated) {
    process.stdout.write("SMOKE_SKIP_AUTH set SMOKE_PATIENT_* or SMOKE_PROVIDER_* creds\n");
  }
  process.stdout.write(`SMOKE_OK base=${BASE_URL} auth=${authenticated}\n`);
}

main().catch((error) => {
  process.stderr.write(`SMOKE_FAILED ${error?.message || error}\n`);
  process.exit(1);
});
