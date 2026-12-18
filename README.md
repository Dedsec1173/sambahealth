# Samba Health

Patient wallet (Flutter mobile + web) and provider portal, sharing one Railway backend.

## Architecture

| Surface | How it runs |
| --- | --- |
| Patient mobile | Flutter APK / iOS, talks to Railway API |
| Patient web | Same Flutter app, served by Railway at `/` |
| Doctor / clinic portal | React app at `/provider` on the same Railway service |
| Shared API | Node `backend/server.mjs` (HTTP shell) + `backend/routes.mjs` (route table) on Railway |

Real registration + PIN sign-in. No demo login button.

The API contract is served at `/openapi.json` (OpenAPI 3.1). The patient web build
uses bundled Manrope/Fraunces fonts, a strict CSP without script `unsafe-eval`,
and a content-hash-versioned service worker with an explicit update prompt.

## Deploy on Railway (recommended)

1. Push this repo to GitHub.
2. Railway → **New Project → Deploy from GitHub**.
3. Root Dockerfile builds Flutter web and starts the API.
4. Set the variables below. With `MONGODB_URI` set the data lives in Atlas and the
   `/data` volume is no longer required (it is only the JSON fallback).
5. Set variables:

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Atlas connection string (e.g. `mongodb+srv://user:pass@cluster.mongodb.net/`) |
| `MONGODB_DB` | database name (default `samba`) |
| `STORE_SYNC_DEBOUNCE_MS` | debounce window for the dirty-sync writes (default `250`) |
| `STORE_MAX_FLUSH_INTERVAL_MS` | hard cap on unsynced staleness (default `5000`) |
| `SEED_DEMO` | `false` |
| `PIN_PEPPER` | a long random secret (production requires ≥32 characters) |
| `PATIENT_SESSION_DAYS` | patient session lifetime in days (default `30`) |
| `PROVIDER_SESSION_HOURS` | clinician session lifetime in hours (default `12`) |
| `MAX_SESSIONS_PER_ACCOUNT` | oldest session is revoked beyond this limit (default `10`) |
| `ALLOWED_ORIGINS` | comma-separated exact CORS origins. Unset = same-origin only in production; local dev defaults to localhost |
| `TRUST_PROXY` | `true` when Render/Railway terminates TLS, so throttling uses `X-Forwarded-For` (default `false`) |
| `FORCE_HTTPS` | redirect HTTP to HTTPS (default `true` in production; `/health*` is exempt) |
| `MAX_JSON_BYTES` | JSON request cap (default `1048576`; media/profile routes allow `MAX_MEDIA_JSON_BYTES`) |
| `MAX_MEDIA_JSON_BYTES` | cap for profile/avatar JSON bodies (default `8388608`; decoded image still ≤900 KB) |
| `PORT` | `8080` (Railway usually injects this) |
| `NOTIFY_MODE` | `live` to deliver codes, `log` (default) to print them |
| `BREVO_API_KEY` | Brevo API key (email delivery) |
| `BREVO_SENDER_EMAIL` | verified Brevo sender address |
| `ESMS_API_KEY` | eSMS Africa API key (free test key; direct Cameroon routes; preferred SMS provider) |
| `ESMS_SENDER_ID` | optional eSMS sender ID (required for live +237 sends) |
| `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_FROM` | Twilio SMS credentials (international fallback) |
| `AFRICASTALKING_USERNAME` + `AFRICASTALKING_API_KEY` | Africa's Talking credentials (destination-only for +237) |
| `AFRICASTALKING_SENDER_ID` | optional alphanumeric sender ID |
| `REQUIRE_VERIFIED` | `true` to block PIN sign-in until phone or email is verified (default `false`) |
| `AI_API_KEY` | LLM provider key — **unset means the AI companion reports itself unavailable (it never answers from a script)** |
| `AI_BASE_URL` | OpenAI-compatible base URL, e.g. `https://api.groq.com/openai/v1` (default `https://api.openai.com/v1`) |
| `AI_MODEL` | Model id, e.g. `llama-3.3-70b-versatile` (default `gpt-4o-mini`) |
| `AI_DAILY_MESSAGE_LIMIT` | Per-patient daily companion message cap (default `40`) |
| `DEMO_CLINICIANS` | `true` only for local demo builds — seeds four clinic logins whose PIN is published below. Default `false`; production startup rejects `true`. |
| `REMINDER_SWEEP_MINUTES` | how often the unattended consent-reminder sweep runs (default `60`; `0` disables the timer, the admin route still works) |
| `RETENTION_SWEEP_MINUTES` | how often inactive wallets are anonymised/deleted (default `1440`; `0` disables the timer, the admin route still works) |
| `RETENTION_INACTIVE_DAYS` | inactive days before the retention sweep removes a wallet (default `3650`; legal sign-off still required) |
| `OUTBOX_INTERVAL_MS` | reminder outbox worker interval (default `3000`; `0` leaves rows pending) |
| `BACKUP_INTERVAL_HOURS` | recurring logical backup interval (default `24`; `0` disables) |
| `BACKUP_ENCRYPTION_KEY` | 64-hex AES key or passphrase; enables AES-256-GCM backup output |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | enable S3-compatible avatar storage |
| `S3_ENDPOINT` | custom S3 endpoint (Backblaze B2/R2/MinIO); omitted uses AWS S3 |
| `S3_PUBLIC_BASE_URL` | optional CDN/public base URL for uploaded media |
| `S3_FORCE_PATH_STYLE` | path-style bucket URLs for custom endpoints (default true when `S3_ENDPOINT` is set) |
| `S3_BACKUP_PREFIX` | object key prefix for encrypted backups (default `backups`) |
| `REQUEST_LOG` | `false` disables JSON request log lines (metrics keep working; default `true`) |
| `SLOW_REQUEST_MS` | request duration that emits a `warn` log line (default `1000`) |
| `HEALTH_TOKEN` | bearer token required by `/health/details`; unset makes diagnostics return 404 |

### Sessions and sign-in protection

- PINs are salted **scrypt** hashes (`scrypt$1$…`). Old SHA-256 hashes are accepted once and rehashed on the next successful sign-in.
- Bearer tokens are 256-bit random values; only their SHA-256 hash is stored. They expire (`PATIENT_SESSION_DAYS` / `PROVIDER_SESSION_HOURS`) and can be revoked with `POST /v1/auth/logout` or `POST /v1/auth/sessions/revoke-all`. Both apps call logout on sign-out; the patient flow also offers "Every device", and either one still signs out locally when the API is unreachable.
- Session activity (`lastUsedAt`) moves in memory on every request and is flushed at most once per session per hour, so a restart loses at most an hour of precision without turning reads into writes.
- Plaintext tokens left by an older build are adopted at boot under a deterministic session id, so two instances booting together upsert one document instead of colliding on the unique token hash.
- Deleting an account removes the patient's avatar before the wallet row: an S3 `DELETE` when a bucket is configured, plus any local copy. If that erase fails, the key stays in `mediaErasures` and is retried with backoff by the hourly sweep and `POST /v1/admin/media-erasures/sweep`.
- Login lockouts live with the rest of the store, so a restart keeps the failure count and two instances share one counter; a successful sign-in clears both the account and IP keys.
- Appointment reminders are scheduled for approved visits about 24 h ahead, honour the patient's quiet hours and opt-out, use the FR/EN template, and go to registered push devices (`POST /v1/patient/push-tokens`) with an SMS fallback. Delivery needs `PUSH_GATEWAY_URL` (and optionally `PUSH_GATEWAY_TOKEN`); without it the outbox reports a configuration error instead of claiming delivery.
- Five wrong PINs lock that account for 30 seconds; repeated failures double the lock up to 15 minutes. A per-IP counter also catches spraying. Set `TRUST_PROXY=true` behind Render/Railway or every request appears to come from the proxy IP.
- CORS is an exact-origin allowlist with `Vary: Origin`; there is no wildcard. API responses are `no-store` except the revalidatable wallet reads below, and JSON/HTML responses are gzip-compressed.
- JSON bodies are capped (default 1 MB; profile/avatar routes 8 MB) and oversized bodies return `413`. Malformed JSON returns `400`.

### Caching and revalidation (P1-03)

`GET /v1/wallet` and `GET /v1/wallet/summary` return a strong `ETag` with
`Cache-Control: private, no-cache`. A repeat request with `If-None-Match`
returns `304` and no body, so revalidating a wallet costs one round trip without
re-downloading PHI. The unscheduled appointment timestamp is stable between
reads, so the tag only changes when a write changes the wallet.

The patient app keeps the last wallet body and its ETag, sends `If-None-Match`
on later reads, and reuses the cached snapshot on `304`. That cache is dropped
when the token or base URL changes, so it can never cross accounts.

Static files send an `mtime+size` ETag and answer `If-None-Match` with `304`.
`index.html` and the bare Flutter entrypoint name stay `no-cache`. A production
web build is fingerprinted (`scripts/fingerprint-web-build.mjs` stamps
`main.dart.js?v=<content hash>` into the loaders), so that exact entrypoint URL
is served as `public, max-age=31536000, immutable`; other assets keep one hour,
and every other API response remains `no-store`.

6. After deploy, open the Railway public URL (patient wallet).
7. Doctors open `https://YOUR-APP.up.railway.app/provider` and create a deep clinician profile (local demo only, with `DEMO_CLINICIANS=true`: `nkomo` / PIN `123456`).
8. Patient registers a wallet, grants Access to a Doctor, then the clinician links that phone + share code to open a care relationship.

### Point the mobile app at Railway

```bash
cd apps/patient
flutter build apk --release --dart-define=SAMBA_API=https://YOUR-APP.up.railway.app
```

Or after install, open **Profile → Shared API** and paste the Railway URL.

## Storage — MongoDB Atlas, cache-first

The API keeps the whole dataset in memory and only swaps its two I/O operations
(`backend/store.mjs`), so none of the business logic knows where data lives:

- **`MONGODB_URI` set** → one hydration at boot, then document-level writes:
  the mutation tracker records only the wallet/message/consent that changed, and
  the store upserts or deletes just those `_id`s. Every registered collection is
  restored on boot, so lab orders, referrals and companion threads no longer
  disappear after a restart. Writes are debounced, and capped so a change is never
  unsynced for longer than `STORE_MAX_FLUSH_INTERVAL_MS`; sessions, consent changes
  and idempotency records flush immediately. A mutation that lands during an
  in-flight flush keeps the store dirty and is written on the next pass. Indexes
  are created on connect, including **TTL indexes on `otps.expiresAt` and
  `idempotency.expiresAt`**. `SIGTERM`/`SIGINT` flush on shutdown (Windows cannot
  deliver `SIGTERM`, so the cap is the real guarantee there).
- A second instance can follow writes through a MongoDB change stream. The
  stream applies remote documents without re-marking them dirty and refreshes the
  in-memory session/consent/username/roster indexes. Each document also carries an
  optimistic `__rev`; if a writer loses that guard, the store re-reads and applies
  a three-way field policy. Terminal statuses win, balance/counter changes apply as
  deltas, and arrays keyed by `id` merge element-by-element. This path requires a
  replica set (Atlas qualifies); the two-process check below passes against Atlas,
  but do not autoscale without a staging run.
- **`MONGODB_URI` unset** → the previous synchronous `store.json` file. Local dev
  keeps working with no cloud dependency and without the driver installed.

### Safe retries and backups

Authenticated write endpoints under `/v1/` (except `/v1/auth/*` and the streaming
companion) accept an optional `Idempotency-Key` header, 8–128 URL-safe characters.
The first successful response is replayed for 24 hours, and reusing the key with a
different body returns `409`. Clients can adopt the header incrementally; requests
without it behave exactly as before.

Before a migration or an incident, export a logical snapshot. Set
`BACKUP_ENCRYPTION_KEY` to write AES-256-GCM output (`.json.enc`):

```bash
cd backend
BACKUP_ENCRYPTION_KEY=... npm run backup -- ../backups/samba-$(date +%s).json.enc
BACKUP_ENCRYPTION_KEY=... npm run restore -- ../backups/samba-....json.enc ./store.json --overwrite
```

The server also schedules a backup every `BACKUP_INTERVAL_HOURS` (default 24).
The file contains PHI and password hashes: encrypt it at rest, never commit it,
and do not treat it as a replacement for Atlas M10+ point-in-time recovery.
Restore is verified on a temporary file; it refuses an existing destination
without `--overwrite`.

Reminder delivery now goes through a durable outbox with exponential backoff,
jitter and a dead-letter state after five attempts. The worker flushes a
`sending` claim with a two-minute lease before calling a provider, so a crash
cannot immediately resend from a second worker; a stale lease is retried.
Delivery is still at-least-once: a crash after the provider accepted a message
but before the `sent` status was persisted can duplicate it after the lease
expires. Live mode queues SMS/email and returns without waiting for the gateway;
OTP delivery intentionally stays synchronous because sign-in needs the code.

Avatar uploads use S3-compatible storage when the `S3_*` variables are set and
fall back to `SAMBA_MEDIA_ROOT` locally. User-supplied images are validated as
PNG/JPEG/WebP and capped at 900 KB; they are not re-encoded server-side yet.

When S3 is configured, each scheduled encrypted backup is also uploaded under
`S3_BACKUP_PREFIX` (default `backups`). A failed upload keeps the local file and
logs the error rather than deleting the only copy. `npm run restore` restores a
local/downloaded backup; Atlas PITR remains the database-level guarantee.

Phase 3 CI is in `.github/workflows/ci.yml`: backend tests with a MongoDB
service, every backend module syntax-checked, Flutter analyze/tests, provider
`tsc`, and a Docker image build followed by a container boot, clinician sign-in
and logout probe. The workflow has not run on GitHub yet.

### Offline writes in the patient app (P1-07)

Consent grants, revocations and renewals already queued while the API was
unreachable. Profile edits, doctor messages and appointment requests now queue
the same way: the patient sees the change locally (edited profile, chat bubble
marked pending, appointment with status `pending`), the offline banner counts
it, and replay sends it with the stored `Idempotency-Key` once the API answers.
A successful replay removes exactly the items it sent, and a plain refresh never
drops a pending item. Writes the app cannot honour offline still surface the real
API error instead of queueing blindly.

### Patient data rights (P0-16)

A signed-in patient can download every record that belongs to them and ask for
their account to be deleted. The JSON export follows `samba.patient-export.v1`
and includes the wallet, records, consents, care team, messages, appointments,
refills, lab orders, referrals, billing, companion history and the audit chain.
Credentials and session internals are never included. `format=text` returns the
same data as a plain-text file for a phone with no spreadsheet app.

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /v1/patient/export?format=json\|text` | patient bearer | Download the patient's own data; the download sets `Content-Disposition` |
| `GET /v1/patient/audit` | patient bearer | Return the audit chain and its verification result |
| `DELETE /v1/patient/account` | patient bearer | Delete the account after `{ "confirm": "DELETE", "pin": "123456" }` |
| `GET/POST /v1/admin/legal-holds` | admin bearer | List holds, or place/release one with `{ phone, active, reason }` |
| `POST /v1/admin/retention/sweep` | admin bearer | Run the inactive-account sweep now (optional `{ days }`) |
| `GET /v1/admin/audit/verify` | admin bearer | Verify every live wallet chain and every archived chain |

Deletion removes the clinical record, messages, appointments, refills, lab
orders, referrals, care links, outbox rows, companion thread, billing, sessions,
OTPs, idempotency records and the wallet itself, then releases the phone number.
A live legal hold returns `409 LEGAL_HOLD` and the account is untouched. The
non-clinical audit chain is archived under a patient reference before the wallet
is removed, so access history survives without clinical detail.

Each wallet has its own SHA-256 hash chain (`seq`, `prevHash`, `hash`) whose
entries record only an actor and a category such as `consent`, `labs` or
`record-read`; free-text clinical actions are never copied into the chain.
Older wallets are backfilled once, oldest first, and the patient response says
whether the chain verifies. The retention timer uses `lastActivityAt` (sign-in
or account activity), never a clinical date; wallets without a trustworthy
timestamp are skipped rather than guessed at.

The patient app exposes this from **Profile → Data & privacy**: the export card
downloads a JSON or plain-text file in the browser and copies the export to the
clipboard on mobile, where a file cannot be written without another dependency.
The deletion card requires the word `DELETE` plus the account PIN, shows the
legal-hold error when the server refuses, and clears the local token and cached
wallet on success.

Still open: the default retention period awaits legal approval, and deleting a
wallet does not remove an avatar object already uploaded to S3. That gap is
tracked as L-26 in [`docs/limitations-register.md`](docs/limitations-register.md).

### Consent-scoped FHIR exports (P1-09)

`GET /fhir/Patient`, `/fhir/Encounter`, `/fhir/MedicationRequest` and
`/fhir/Observation` accept either a patient bearer token or an active share code
as `?code=SH-…`. A patient token returns the whole wallet. A share code returns
only the resource types its grant allows: the role sets a ceiling (a laboratory
grant never reads encounters or prescriptions, a pharmacy grant never reads
labs) and the grant's scope narrows it further, so a doctor granted
"Lab requests" sees observations only. The `Patient` resource keeps the subject
identity but drops the phone number and address unless the scope includes the
full record. Unknown, revoked and expired codes return `403`, a request with
neither a token nor a code returns `401`, and every share-code read is appended
to the patient's audit chain.

### Observability and proof

Every finished request emits one JSON line to stdout with `requestId`, method,
redacted route, status and duration. Query strings, bodies, headers, tokens,
phone numbers and dynamic path identifiers are not logged. `REQUEST_LOG=false`
turns the lines off; `SLOW_REQUEST_MS` sets the warn threshold. The same request
ID is returned in `X-Request-Id`.

`/health/details` (behind `HEALTH_TOKEN`) now includes `responses4xx`,
`responses5xx`, `slowRequests`, `byStatus`, `byRoute` and recent p50/p95/p99
latency. See [`docs/observability.md`](docs/observability.md) for the schema and
the minimum alert set.

After a staging deploy, run:

```bash
SMOKE_BASE_URL=https://staging.example.com \
SMOKE_PATIENT_PHONE=... SMOKE_PATIENT_PIN=... \
SMOKE_PROVIDER_USERNAME=... SMOKE_PROVIDER_PIN=... \
node scripts/verify-live/staging-smoke.mjs
```

For the 500-user and 2× peak load evidence, seed synthetic staging accounts and
run the k6 scenario:

```bash
LOAD_BASE_URL=https://staging.example.com LOAD_COUNT=500 \
  node scripts/load/seed-patients.mjs
BASE_URL=https://staging.example.com k6 run scripts/load/k6-500.js
```

See [`scripts/load/README.md`](scripts/load/README.md) for thresholds, the 2× run
and the exact evidence to record. Neither the smoke test nor the load test has
been run against a deployed staging environment yet.

Remaining external checks (a real bucket, PITR and a restore drill) are tracked in
[`docs/limitations-register.md`](docs/limitations-register.md).

Two-instance live check (needs a scratch replica set or Atlas database):

```bash
MONGODB_TEST_URI="mongodb+srv://..." node scripts/verify-live/two-instance.mjs
```

Import an existing `store.json` (idempotent — safe to re-run):

```bash
MONGODB_URI="mongodb+srv://..." node scripts/migrate-store-to-mongo.mjs
MONGODB_URI="..." node scripts/migrate-store-to-mongo.mjs --dry-run   # preview counts
```

Step-by-step Atlas setup (cluster, database user, network access, migration, Railway
variables, production hardening): [`docs/mongodb-atlas-setup.md`](mongodb-atlas-setup.md).

What to pay for, in what order, and the load-balancer/Redis/CDN architecture past ~1,000
users, with November 2026 list prices: [`docs/deployment-and-cost-plan.md`](docs/deployment-and-cost-plan.md).

Health endpoints: `GET /health` returns only `{ ok, service }` (liveness). `GET /health/ready` returns `{ ready }` and is the probe to use behind a load balancer. Diagnostics (`store`, wallet count, AI status) are at `GET /health/details`, enabled only when `HEALTH_TOKEN` is set and called with `Authorization: Bearer $HEALTH_TOKEN`.

Before trusting a deployment with real credentials, run the live self-check — it boots the API with
fake provider keys and an emulated provider, then asserts every outbound request (URL, auth header,
payload, `devOtp` suppression, 502 on rejection) plus the AI agent turn and the Mongo round-trip:

```bash
node scripts/verify-live/run.mjs          # needs a scratch MongoDB (PROBE_MONGO, default 127.0.0.1:27018)
```

## Phone + email verification

Patients and clinicians verify their own phone/email with a 6-digit code.
Email goes through **Brevo** (free tier, 300/day). SMS goes through **Twilio**
(supports Cameroon over an international long code) or **Africa's Talking**
(no local Cameroon operation — it can only reach +237 as a destination).
Whichever credentials are present is used; no other switch to set.
Step-by-step credential setup: [`docs/sms-email-setup.md`](docs/sms-email-setup.md).

- No credentials → the notifier runs in **log mode**: the code is printed to the
  server log and (only then) echoed as `devOtp` in API responses.
- Credentials present + `NOTIFY_MODE=live` → real delivery, `devOtp` is never returned.
- `AUTH_OTP_ECHO=false` forces the code out of API responses in every mode.
- The live SMS branch is covered by `backend/notify-live.test.mjs` (stubbed transport), so the exact
  Twilio/Africa's Talking/Brevo/Resend request shapes are asserted without any key.

Endpoints:

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/auth/verify/request` | patient bearer | send a code to the wallet's own `phone` or `email` |
| `POST /v1/auth/verify/confirm` | patient bearer | confirm the code and mark the channel verified |
| `POST /v1/provider/verify/request` | clinician bearer | send a code to the clinician's own phone/email |
| `POST /v1/provider/verify/confirm` | clinician bearer | confirm the code |

Guards on every send: 60-second per-destination cooldown (`OTP_RESEND_COOLDOWN_MS`),
10 sends per destination per day (`OTP_DAILY_SEND_LIMIT`), 5 confirm attempts per
code, and a 15-minute lockout after the attempt limit (`VERIFY_FAIL_LOCK_MS`).

UI: the patient app shows a verification banner on the wallet and a card with a
code sheet on Profile. The provider portal shows an email badge on the clinician
profile with an inline verify flow.

## AI companion (real agent, no prewritten answers)

The patient "Health companion" is a **live AI agent** (`backend/ai.mjs`), not a
script. Every answer is generated by an OpenAI-compatible model that chooses its
own record tools (`get_my_record`, `get_my_medications`, `get_my_visits`,
`get_my_labs`, `get_next_appointment`), reads the patient's real record, and
replies in English or French. Red-flag messages (chest pain, heavy bleeding,
stroke signs…) inject an urgent directive so the model opens with immediate-care
guidance — still model-authored, never a canned string. A guardrail does one
corrective pass on diagnostic phrasing and enforces a disclaimer in every reply.

If `AI_API_KEY` is unset, or the provider fails, the API returns an **honest**
`503` and the app shows `AI · unavailable` — it never substitutes prewritten text
for an answer.

**Agent mode.** For a signed-in patient the companion also gets action tools
(`backend/care-network.mjs` → `companionActions`): `search_labs`, `get_lab_slots`,
`book_lab_visit`, `search_pharmacies`, `request_refill`, `set_reminder`,
`find_doctors`, `get_doctor_slots`, `book_doctor_visit`, `confirm_appointment`,
`message_my_doctor`, `lookup_medication`, `check_interactions`,
`get_my_lab_orders`, `get_my_reminders`. Each action runs the same validation as
the app's own endpoints, and the reply lists what was done in `actions`
(`{type,label,route}`) so the app can show a chip that opens the booking,
reminder or thread. A medicine outside the catalog is never a dead end: the
agent explains it from general knowledge, checks interactions, searches
pharmacies by name and offers a renewal or a message to the doctor. The app
sends `lat`/`lng` only when location is already allowed. Up to
`AI_MAX_STEPS` (default 6) tool rounds per turn. `GET /v1/companion/nudges` returns
the proactive suggestions (visit coming up, test not booked, new results,
medicine without a reminder).

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/companion` | patient bearer | One live turn; returns `reply`, `engine`, `emergency`, `toolsUsed`, `actions` |
| `POST /v1/companion/stream` | patient bearer | Same, streamed as SSE `delta` frames |
| `GET /v1/companion/thread` | patient bearer | Persisted conversation + provider status |
| `DELETE /v1/companion/thread` | patient bearer | Clear the conversation |

Provider setup, env vars and the open production items: [`docs/ai-companion-setup.md`](docs/ai-companion-setup.md).
**Getting an API key (and whether you must pay): [`docs/ai-api-keys-guide.md`](docs/ai-api-keys-guide.md)** — a free Groq key needs no credit card.

## Care network: laboratories, pharmacies, reminders

Patients, doctors, **laboratories** and pharmacies on one platform
(`backend/care-network.mjs`, catalogs in `lab-catalog.mjs`, `formulary.mjs`,
`geo.mjs`).

- **Doctor's order → lab.** A lab order's free text ("NFS + glycémie à jeun") is
  matched to catalog exams. The patient app (Care → Laboratories) lists labs that
  do those exams, nearest first (GPS, or the patient's city), with hours and
  prices, and books a 30-minute collection slot (Douala time).
- **Laboratory workspace** (role `lab`, provider portal): requests queue
  (confirm / decline / sample received / results with values and an optional
  PDF ≤ 3 MB), profile with map pin, opening days and hours, slot capacity and
  the exam catalog with prices; publish to appear in patient search. Results
  become a wallet record, close the doctor's order, and the doctor sees the
  booking status and the PDF in Labs & results. PDFs are served only through
  `GET /v1/lab-reports/:id` (patient, issuing lab, admin, or a doctor with a live
  care link) — never from public `/media`.
- **Pharmacies near you.** Pharmacy accounts publish location, hours, on-duty,
  delivery and stock (`in_stock`/`low`/`out`, brand and generic names matched).
  Renewing a prescription now starts with "Pharmacies near you" sorted by
  distance (out of stock last); the chosen pharmacy is attached to the request
  and that pharmacy sees it in its queue.
- **Appointment reminders** go out 14 days, 7 days, 1 day and 2 hours before an
  approved visit (patients can turn stages off via `reminderLeads` in
  notification preferences). Each lands in the Messages thread with
  **Confirm** / **Propose another time** (`POST /v1/appointments/:id/respond`),
  plus a push; SMS stands in for push only on the day-before stage.
- **Personal reminders** (`/v1/reminders`): daily or one-off, sent as push at
  Douala time; the AI companion can create them.

Local demo (`DEMO_CLINICIANS=true`): `bonanjo` is a published lab in Douala and
`deido` a published pharmacy with stock. Reference labs and pharmacies from the
care directory are listed as walk-in only (not bookable). The patient app needs
`flutter pub get` once for the new `geolocator` dependency; Android/iOS
location permission strings are in the manifests.

## Local development

```bash
# API — local JSON store (no cloud needed)
cd backend
SEED_DEMO=false STORE_PATH=./store.json node server.mjs

# API — against MongoDB Atlas instead
cd backend
MONGODB_URI="mongodb+srv://..." SEED_DEMO=false node server.mjs

# Backend unit tests
node --test "backend/*.test.mjs"

# Patient web (same codebase)
cd apps/patient
flutter run -d chrome --web-port 5174 --dart-define=SAMBA_API=http://localhost:8080
```

## Auth flow

1. Register: full name + phone + PIN → server stores hashed PIN + wallet
2. Sign in: phone + PIN → bearer token
3. Wallet / consent / companion require that token
4. Mobile and web stay in sync through the same Railway store

## Provider portal

Live on Railway at `/provider`.

Local:

```bash
cd apps/provider-web
npm install
npm run dev
```

Local demo logins (only when the API runs with `DEMO_CLINICIANS=true`): `nkomo` / `deido` /
`bonanjo` / `admin`, PIN `123456`.

These accounts are **off by default**, and production startup rejects `DEMO_CLINICIANS=true` because
the PIN is published here. The provider portal authenticates against the API — there is no
client-side demo bypass. Clinicians register through the normal provider flow.

### Doctor panel (WS-4)

The doctor role lands on a tabbed clinical workspace — **Overview, Patients, Access & consent, Visit
notes, Prescriptions & refills, Labs & results, Referrals, Appointments, Availability, Messages** —
so a full visit (find patient → check the consent window → open the record → write a hashed note →
prescribe → order a test → refer → confirm the visit) happens in one place. A phone-sized viewport
is a first-class target: tabs scroll horizontally, every control is ≥ 44 px, and the layouts stack to
a single column.

**Access is enforced, not decorative.** A care link is only the doctor's side of the relationship;
the patient's grant is the source of truth. If the patient revokes it, or its expiry date passes,
`/v1/care/patients`, `/v1/provider/patient`, `/v1/provider/labs`, the refill queue, lab orders and
referrals all stop returning that patient — without anyone re-linking. Renewing in the wallet
restores access with the same link. The rule lives in `backend/consent-liveness.mjs` and is unit
tested; an integration test revokes and renews a real consent over HTTP.
- **Access & consent** — per patient: scope, expiry date, days left, live/expiring/revoked state, the
doctor's own audit trail for that wallet, and a one-tap *Ask the patient to renew* that reaches the
patient **outside the app**: `POST /v1/provider/access/:linkId/remind` writes the message to the
thread and sends the same copy by SMS, plus email when the wallet has one, through the notifier's
existing providers. A 10-minute per-link cooldown stops repeat texts (`backend/access-reminders.mjs`),
and with no provider credentials the receipt says the reminder stayed in the app instead of
pretending it was sent. An expired or revoked relationship can also be closed from here, which ends
the stale care link instead of leaving it dangling.

The reminder is written in **the patient's own language**, not the clinician's: the patient app
reports its locale through `PUT /v1/patient/language` (and on launch when signed in), so the SMS and
email arrive in French or English as that wallet prefers.

**Unattended chase.** A timer (`REMINDER_SWEEP_MINUTES`, default 60) sweeps every active care link and
sends the same reminder once a live grant enters its last three days, at most once per expiry window
and never within 24 hours of any earlier reminder. `POST /v1/admin/reminders/sweep` runs the same
rule on demand, which is also how the integration test drives it; `REMINDER_SWEEP_MINUTES=0` disables
the timer without losing the endpoint.

- **Labs & results** — reads every `lab` record already in a consented patient's wallet and lets the
doctor *order* a test (`labOrders`), then close it as completed or cancelled. Results still arrive
through the existing laboratory path (`POST /v1/labs` with the patient's Laboratory share code).
- **Referrals** — hand a consented patient to another doctor (picked from `GET /v1/provider/colleagues`),
with urgency, reason and an optional note; the addressee accepts or declines. Both halves are written
to the patient's audit log, so the wallet shows who received the record and why.

Source layout (`apps/provider-web/src`):

```
shared/     api.ts · auth.tsx · Shell.tsx · format.ts · ui.tsx   (cross-feature primitives)
features/   auth/ doctor/ pharmacy/ lab/ admin/ messages/ profile/ scan/   (one folder per role)
```

Patient-facing and clinician-facing surfaces are separate folders and separate route trees; the only
shared code is `shared/`. Backend work for this phase: `backend/availability.mjs` holds the clinic
scheduling rules, `backend/lab-orders.mjs` and `backend/referrals.mjs` hold the validation and
ownership rules (all three unit-tested in isolation), and `server.mjs` exposes
`GET/PUT /v1/provider/availability`, `GET /v1/provider/overview` (one aggregate request for the first
screen), `GET /v1/provider/labs`, `GET/POST /v1/provider/lab-orders`,
`POST /v1/provider/lab-orders/:id/close`, `GET /v1/provider/colleagues`, `GET/POST /v1/provider/referrals`,
`POST /v1/provider/referrals/:id/respond` and `GET /v1/admin/ops`. All of them sit behind the existing
clinician auth + care-link consent gate — a doctor only ever sees the patients on their own roster,
and `/v1/provider/refills` is scoped the same way while the pharmacy counter keeps its shared queue.

Build the portal the way the Dockerfile does (the base path matters when it is served from `/provider`):

```bash
cd apps/provider-web
VITE_BASE=/provider/ npx vite build
```
