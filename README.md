# Samba Health

Patient wallet (Flutter mobile + web) and provider portal, sharing one Railway backend.

## Architecture

| Surface | How it runs |
| --- | --- |
| Patient mobile | Flutter APK / iOS, talks to Railway API |
| Patient web | Same Flutter app, served by Railway at `/` |
| Doctor / clinic portal | React app at `/provider` on the same Railway service |
| Shared API | Node `backend/server.mjs` on Railway |

Real registration + PIN sign-in. No demo login button.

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
| `PIN_PEPPER` | a long random secret |
| `PORT` | `8080` (Railway usually injects this) |
| `NOTIFY_MODE` | `live` to deliver codes, `log` (default) to print them |
| `BREVO_API_KEY` | Brevo API key (email delivery) |
| `BREVO_SENDER_EMAIL` | verified Brevo sender address |
| `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_FROM` | Twilio SMS credentials (recommended for Cameroon) |
| `AFRICASTALKING_USERNAME` + `AFRICASTALKING_API_KEY` | Africa's Talking credentials (destination-only for +237) |
| `AFRICASTALKING_SENDER_ID` | optional alphanumeric sender ID |
| `REQUIRE_VERIFIED` | `true` to block PIN sign-in until phone or email is verified (default `false`) |
| `AI_API_KEY` | LLM provider key — **unset means the AI companion reports itself unavailable (it never answers from a script)** |
| `AI_BASE_URL` | OpenAI-compatible base URL, e.g. `https://api.groq.com/openai/v1` (default `https://api.openai.com/v1`) |
| `AI_MODEL` | Model id, e.g. `llama-3.3-70b-versatile` (default `gpt-4o-mini`) |
| `AI_DAILY_MESSAGE_LIMIT` | Per-patient daily companion message cap (default `40`) |
| `DEMO_CLINICIANS` | `false` on a real deployment — disables the four demo logins below (default `true`, which seeds them on every boot) |
| `REMINDER_SWEEP_MINUTES` | how often the unattended consent-reminder sweep runs (default `60`; `0` disables the timer, the admin route still works) |

6. After deploy, open the Railway public URL (patient wallet).
7. Doctors open `https://YOUR-APP.up.railway.app/provider` and create a deep clinician profile (or seed login `nkomo` / PIN `123456`).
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

- **`MONGODB_URI` set** → one hydration at boot, then debounced dirty-collection
  sync (upsert by `_id`, delete removed docs). Writes are debounced, and capped so
  a change is never unsynced for longer than `STORE_MAX_FLUSH_INTERVAL_MS`. Indexes
  are created on connect, including a **TTL index on `otps.expiresAt`** so expired
  codes purge themselves. `SIGTERM`/`SIGINT` flush in-flight writes on shutdown
  (note: Windows cannot deliver `SIGTERM`, so the cap is the real guarantee there).
- **`MONGODB_URI` unset** → the previous synchronous `store.json` file. Local dev
  keeps working with no cloud dependency and without the driver installed.

Import an existing `store.json` (idempotent — safe to re-run):

```bash
MONGODB_URI="mongodb+srv://..." node scripts/migrate-store-to-mongo.mjs
MONGODB_URI="..." node scripts/migrate-store-to-mongo.mjs --dry-run   # preview counts
```

Step-by-step Atlas setup (cluster, database user, network access, migration, Railway
variables, production hardening): [`docs/mongodb-atlas-setup.md`](mongodb-atlas-setup.md).

Health check reports the active store: `GET /health` → `store: { mode, db, … }`.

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

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/companion` | patient bearer | One live turn; returns `reply`, `engine`, `emergency`, `toolsUsed` |
| `POST /v1/companion/stream` | patient bearer | Same, streamed as SSE `delta` frames |
| `GET /v1/companion/thread` | patient bearer | Persisted conversation + provider status |
| `DELETE /v1/companion/thread` | patient bearer | Clear the conversation |

Provider setup, env vars and the open production items: [`docs/ai-companion-setup.md`](docs/ai-companion-setup.md).
**Getting an API key (and whether you must pay): [`docs/ai-api-keys-guide.md`](docs/ai-api-keys-guide.md)** — a free Groq key needs no credit card.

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

Clinic demo logins: `nkomo` / `deido` / `bonanjo` / `admin`, PIN `123456`.

These four accounts are created on every boot. Set **`DEMO_CLINICIANS=false`** on a deployment that
must not carry logins whose PIN is published here; the doctor panel then starts empty and clinicians
register through the normal provider flow.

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
