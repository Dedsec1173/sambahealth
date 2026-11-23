# SMS + Email setup guide (WS-1)

How to get real credentials for OTP delivery, where to put them, and how to prove delivery works.

The same credentials also carry the doctor's **care consent renewal reminder** (`POST /v1/provider/access/:linkId/remind`, copy in `backend/access-reminders.mjs`). Nothing extra to configure: once SMS or email works here, the reminder leaves the app too, and the provider portal reports which channel actually sent.

Two behaviours worth knowing when you test it: the copy follows the **patient's saved language** (`PUT /v1/patient/language`, default English), and a timer chases grants that are about to expire without anyone clicking (`REMINDER_SWEEP_MINUTES`, default 60). Set it to a small value such as `0.05` if you want to watch the sweep fire while testing.

---

## 1. Answering the limitation first

Right now the code ships **in log mode**. That means:

- No credentials → the 6-digit code is printed to the **server log** and returned as `devOtp` so you can develop offline.
- Nothing is blocked: the whole verification feature (patient + clinician) works today in log mode, and the Flutter/portal UI is fully functional.
- What is **not** proven yet: that a real SMS/email actually lands in a real inbox on a real handset.

Two separate blockers:

| Blocker | Affects | Status |
|---|---|---|
| No provider credentials | both channels | Fixable in ~15 min (free tiers, no phone needed) |
| No phone to *receive* a test SMS | SMS delivery proof only | Optional — the email channel proves the pipeline end-to-end |

**You can complete and prove email verification today with no phone at all.** SMS can be proven later with the options in §4.

---

## 2. Email — Brevo (do this first, it is free and phone-free)

Free plan: **300 emails/day (9,000/month)**. [brevo.com](https://www.brevo.com) → *Sign up free* (email only).

### Steps

1. **Create the account** and finish the onboarding.
2. **Verify a sender address** (required — Brevo will not send from an unverified sender):
   *Senders, Domains & Dedicated IPs → Senders → Add a sender* → enter an address you control (your own Gmail works) → confirm via the email Brevo sends you.
3. **Create the API key**: click the account menu (top-right) → **Settings → SMTP & API → API Keys & MCP** → **Generate a new API key** → name it `samba-health` → copy it immediately (it is shown once). Brevo asks for a 2FA code on your account email to confirm.

### What to do with it

Two values:

| Env var | Value |
|---|---|
| `BREVO_API_KEY` | the key you copied |
| `BREVO_SENDER_EMAIL` | the **verified** sender address from step 2 |
| `BREVO_SENDER_NAME` | optional, defaults to `Samba Health` |
| `BREVO_SMS_SENDER` | optional: the Sender ID registered in Brevo for the SMS destination country (Cameroon allows letters only, no spaces; `SambaHealth` fits). Setting it turns Brevo SMS on. |

### Prove it works (no key needed first)

Before spending a real credential, the live branches are already asserted end to end against an
emulated provider — the exact URL, auth header, form/JSON payload and every failure path:

```bash
# Unit level: the four provider branches, timeouts, 4xx bodies, E.164 validation
cd backend && node --test notify-live.test.mjs

# Server level: real HTTP, fake keys, emulated provider, Mongo round-trip, 44 checks
node ../scripts/verify-live/run.mjs     # needs a scratch MongoDB (PROBE_MONGO)
```

### Prove it works with your key

```bash
cd backend
NOTIFY_MODE=live \
BREVO_API_KEY=xkeysib-xxxxxxxx \
BREVO_SENDER_EMAIL=you@example.com \
STORE_PATH=./store.json node server.mjs
```

Then request a verification code for a wallet that has your email on file, and check the response:

```bash
# response should say "provider":"brevo" and MUST NOT contain devOtp
curl -s -X POST http://localhost:8080/v1/auth/verify/request \
  -H "Authorization: Bearer <PATIENT_TOKEN>" \
  -H "Content-Type: application/json" -d '{"channel":"email"}'
```

Confirm it in Brevo's **Statistics → Email → Logs** (shows delivered/blocked) — not just the API response. Reset your daily quota note: the free tier resets daily.

---

## 3. SMS — provider choice (corrected)

**Correction to the earlier plan:** Africa's Talking is **not** live in Cameroon. Their own [coverage page](https://help.africastalking.com/en/articles/2727792-which-countries-are-africa-s-talking-products-in) lists Kenya, Uganda, Tanzania, Rwanda, Malawi, Zambia, Nigeria, Côte d'Ivoire, Ethiopia, Ghana and South Africa for SMS — **Cameroon is absent**. Cameroon only appears on their pricing page as a **destination** you can send *to* from another market. So "local sender ID in Cameroon" was wrong; do not count on it for a pilot.

Both providers are already supported in the code — switching is an env change, not a code change.

### Free-first choice: eSMS Africa (direct Cameroon routes)

eSMS Africa has direct MTN, Orange, Nexttel and Camtel routes and, unlike Africa's Talking, a **free test key that needs no card**. Test sends are simulated; a live send costs roughly **XAF 20–30 per SMS** after a small top-up.

1. Create an account at [sms.esmsafrica.io](https://sms.esmsafrica.io).
2. **API Keys → Create key → test environment** → copy the `esms_test_…` key.
3. For real handset delivery, raise a sender ID in the dashboard and top up; the same API key switches to `esms_live_…`.
4. Set the variables and restart.

| Env var | Value |
|---|---|
| `ESMS_API_KEY` | `esms_test_...` or `esms_live_...` |
| `ESMS_SENDER_ID` | approved sender ID; optional in test mode, required for live CM sends |

The adapter posts JSON to `https://sms.esmsafrica.io/api/messages/send` with a Bearer key. It is selected after Brevo SMS and before Africa's Talking and Twilio when `ESMS_API_KEY` is present.

### Brevo SMS (same account as the OTP email)

Brevo the email provider also sends SMS. Cameroon is a supported destination and Sender ID
registration is free (only UAE, Romania, New Zealand and the USA/Canada charge); messages cost
roughly 34 credits (~USD 0.37) each in Cameroon.

1. In Brevo: **SMS → Senders → Add a sender**, country **Cameroon**, sender `SambaHealth`
   (11 characters, letters only — Brevo forbids spaces in a Cameroon Sender ID).
2. **SMS → Credits**: buy a pack. No credits means every send is rejected.
3. Check the API key you already use has **SMS** access; Brevo keys are scoped, so if it is
   email-only create a second key and use it as `BREVO_API_KEY`.
4. Set `BREVO_SMS_SENDER` (and the key) and restart. Without `BREVO_SMS_SENDER` the adapter is
   dormant and the phone channel keeps falling back to email.

The adapter posts JSON to `https://api.brevo.com/v3/transactionalSMS/sms` with the `api-key`
header and `{ sender, recipient, content, type: "transactional" }`.

### Alternative free real-SMS trial: Tekhook

[Tekhook](https://tekhook.co/pricing) advertises **1,000 free SMS credits, no card**, with direct Cameroon routes. Its REST API details are account-gated, so the repo has no adapter yet. If you create an account and want it wired in, send the endpoint + auth header and it is a ~20-line branch in `backend/notify.mjs`.

### International fallback: Twilio

Twilio explicitly supports sending SMS to Cameroon ([Cameroon SMS guidelines](https://www.twilio.com/en-us/guidelines/cm/sms)):

- **International long code**: supported, no registration.
- **Alphanumeric sender ID**: supported but requires **pre-registration, ~3 weeks provisioning**; on MTN it *only* works pre-registered.
- **Two-way SMS: not supported** in Cameroon — fine for OTP (outbound only).
- Sending to a landline returns Twilio error `21614`.
- Don't use `Google` as a sender ID (prohibited in CM).

**Steps**

1. Sign up at [twilio.com](https://www.twilio.com) (trial credit included).
2. **Verify your own phone number** in the console → *Phone Numbers → Verified Caller IDs*. Trial accounts can only text **verified** numbers, so this is the number you will receive test SMS on.
3. Get a number with SMS capability: *Phone Numbers → Buy a number* (search, tick SMS).
4. Copy **Account SID** and **Auth Token** from the console home (Account Info panel).

| Env var | Value |
|---|---|
| `TWILIO_ACCOUNT_SID` | from the console |
| `TWILIO_AUTH_TOKEN` | from the console |
| `TWILIO_FROM` | the SMS-capable number, E.164, e.g. `+15551234567` |

### Alternative: Africa's Talking (only if you have a non-CM test number, or use their sandbox)

1. Sign up at [africastalking.com](https://africastalking.com).
2. Sandbox: the dashboard shows a **username `sandbox`** and an **API key**. In the sandbox you must **add the destination number to your sandbox recipients list** first, and sandbox numbers are typically non-Cameroonian.
3. Live: request a sender ID (alphanumeric) and fund the account; sending **to** `+237` is charged at the destination rate.

| Env var | Value |
|---|---|
| `AFRICASTALKING_USERNAME` | `sandbox` or your live app username |
| `AFRICASTALKING_API_KEY` | from Settings |
| `AFRICASTALKING_SENDER_ID` | optional; omit in sandbox |

### For real Cameroon scale (later, not needed for the pilot)

Local Carrier routes require a registered business and a signed contract:

- **MTN Cameroon** bulk SMS / A2P gateway
- **Orange Cameroon** SMS API
- Aggregators reselling CM routes: Termii, Infobip, Vonage

When you pick one, the integration is the same shape as Twilio (`POST` + credentials) — a new branch inside `backend/notify.mjs` (~20 lines), no changes elsewhere.

---

## 4. The "no phone" problem — your options

| Option | Effort | Good for |
|---|---|---|
| **Email only** (Brevo) | 15 min, free | Proving the whole pipeline end-to-end today, no phone needed |
| **eSMS Africa test key** | 10 min, free | Proving the eSMS branch and payload without spending credit (simulated delivery) |
| **Tekhook 1,000 free credits** | 15 min, no card | A first real SMS on a real handset, subject to their account approval |
| **Twilio trial** + verify your own number | 20 min | Proving SMS delivery on a real handset (trial credit expires) |
| **Someone else's phone** (colleague/family, any country) | 5 min | Quick SMS proof — the destination can be any supported country |
| **Africa's Talking sandbox** + your number on their recipient list | 20 min | A provider-side sandbox proving the AT integration branch |
| **Stay in log mode** | 0 min | Local dev and CI — the code is printed in the server log, `devOtp` keeps the app usable |

You never need a *Cameroonian* number to prove the code works; only to prove final in-country deliverability.

---

## 5. Where the credentials go (and where they must NOT go)

### Local development

The backend reads **real environment variables only** — there is **no `.env` loader**, so a `.env` file will be ignored. Export them in the shell before starting:

```bash
cd backend
export NOTIFY_MODE=live
export BREVO_API_KEY=... BREVO_SENDER_EMAIL=...
export TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... TWILIO_FROM=+1...
node server.mjs
```

### Render (production)

*Service → Environment → Add Environment Variable*, add each one, then **Manual Deploy → Deploy latest commit** (env changes need a restart).
Do **not** set secrets in Netlify — the API holds them, the patient web build only talks to the API.

### Rules

- **Never commit** keys. `assets/`, `docker-compose`, `.env` files are not in this repo; keep it that way.
- Rotate any key that has been pasted into a chat, ticket or screenshot (including during this project).
- `PIN_PEPPER` is also a secret — set a long random value in production; the code has a default fallback that must not be used live.

### The complete notification env reference

(Deployment vars — `PORT`, `STORE_PATH`, `SEED_DEMO`, `SAMBA_*` roots — are in the README's Railway table.)

| Env var | Default | Meaning |
|---|---|---|
| `NOTIFY_MODE` | `log` | `live` = real delivery. `log` = print only (kill-switch) |
| `AUTH_OTP_ECHO` | *auto* | Unset → echo only in dev; **explicitly `true` forces codes into API responses even in production** — leave it unset |
| `OTP_TTL_MS` | `600000` | code lifetime (10 min) |
| `OTP_RESEND_COOLDOWN_MS` | `60000` | per-destination resend cooldown |
| `OTP_DAILY_SEND_LIMIT` | `10` | max codes per destination per 24 h |
| `VERIFY_FAIL_LOCK_MS` | `900000` | lockout after 5 failed confirmations (15 min) |
| `REQUIRE_VERIFIED` | `false` | `true` blocks PIN sign-in until phone **or** email is verified |
| `NOTIFY_DEFAULT_COUNTRY` | `237` | country code added to local numbers (`677124408` → `+237677124408`) |
| `NOTIFY_TIMEOUT_MS` | `10000` | outbound provider call timeout |
| `REMINDER_SWEEP_MINUTES` | `60` | interval of the unattended consent-reminder sweep; `0` disables the timer |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | — | email (Brevo) |
| `BREVO_SMS_SENDER` | — | SMS (Brevo, first choice; needs the key above plus SMS credits) |
| `RESEND_API_KEY`, `RESEND_FROM` | — | email fallback (Resend) |
| `ESMS_API_KEY`, `ESMS_SENDER_ID` | — | SMS (eSMS Africa, first choice) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | — | SMS (Twilio fallback) |
| `AFRICASTALKING_USERNAME`, `AFRICASTALKING_API_KEY`, `AFRICASTALKING_SENDER_ID` | — | SMS (Africa's Talking) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | avatar storage (Backblaze B2 or any S3-compatible store) |

Provider auto-selection: **SMS** tries Brevo (only when `BREVO_SMS_SENDER` is set), then eSMS Africa, then Africa's Talking, then Twilio. **Email** tries Brevo, then Resend. Whichever credentials are present is used — no other switch to set.

---

## 6. Go-live checklist

1. [ ] Brevo sender verified, `BREVO_API_KEY` + `BREVO_SENDER_EMAIL` set on Render.
2. [ ] One real verification code received by email; Brevo **Logs** shows *delivered*.
3. [ ] SMS provider credentials set; one real code received on a handset.
4. [ ] `NOTIFY_MODE=live` in production (log mode is a silent failure in prod: users see "code sent" but no code arrives).
5. [ ] Confirm a response no longer contains `devOtp` (it should not, in live mode).
6. [ ] Only then set `REQUIRE_VERIFIED=true`.
7. [ ] `PIN_PEPPER` set to a long random secret (and rotated if it was ever default).
8. [ ] Test the failure path once: temporarily use a wrong Brevo key → expect HTTP `502` to the client and `delivery FAILED provider=brevo` in the log, with no code stored.

---

## 7. Troubleshooting map

| Symptom | Cause | Fix |
|---|---|---|
| API returns `502 We could not send the code right now` | provider rejected the call | check the log line `[AUTH_OTP] delivery FAILED ... provider=... error=...` |
| Log says `error=Key not found` (brevo) | wrong/revoked API key, or sender not verified | regenerate the key; verify the sender address |
| Nothing arrives, API says success with `"provider":"log"` | `NOTIFY_MODE` is not `live`, or no credentials present | set `NOTIFY_MODE=live` and the provider vars, then restart/redeploy |
| `429 Please wait Ns before requesting another code` | 60 s per-destination cooldown | wait, or lower `OTP_RESEND_COOLDOWN_MS` while testing |
| `429 Too many codes requested today` | 10/day cap hit | raise `OTP_DAILY_SEND_LIMIT` while testing |
| `429 Too many failed attempts...` | 5 wrong codes → 15 min lockout | wait, or lower `VERIFY_FAIL_LOCK_MS` while testing |
| Twilio error `21614` | destination is a landline | use a mobile number |
| SMS delivered but sender looks wrong | sender ID not preserved on the international route (normal in CM without pre-registration) | pre-register an alphanumeric sender ID (≈3 weeks) |
| Email lands in spam | no domain authentication | authenticate your domain in Brevo (SPF/DKIM) — needed for volume, not for a pilot |

---

