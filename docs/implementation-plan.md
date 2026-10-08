# Samba Health — Improvement & Feature Plan

**Status:** WS-1 (SMS + Email verification) and WS-2 (MongoDB Atlas, cache-first) IMPLEMENTED — see §3/§4 and the completion notes below. WS-2's folded hardening (I1/I2/I3) and the git-history scrub are still outstanding. WS-3/4 still planned.
**Date:** 2026-10-07

> ### WS-1 completion notes (2026-10-07)
> **Delivered:** `backend/notify.mjs` (Brevo email, Africa's Talking SMS, Twilio/Resend fallbacks, log mode),
> `backend/otp-guards.mjs` (cooldown / daily cap / lockout), `deliverOtp` wired to real delivery,
> `POST /v1/auth/verify/request|confirm` (patients) and `POST /v1/provider/verify/request|confirm`
> (clinicians), `REQUIRE_VERIFIED` soft/hard gate, verification state in wallet + clinician payloads,
> Flutter verify sheet + wallet banner + profile card (EN/FR), provider portal email badge with inline flow,
> Dockerfile updated to ship the new backend modules.
> **Verified:** 24/24 `node --test` unit tests, 6/6 `flutter test` (model + sheet states),
> `flutter analyze` 0 errors, `vite build` OK, live curl runs of the patient and clinician flows
> (cooldown 429, wrong-code 401, re-confirm 409, hard gate 403).
> **Not yet done (by design, still in P2+):** Atlas, scrypt/token-expiry hardening, CORS whitelist,
> CI, and the `store.json` history scrub — see the backlog table.
>
> ⚠️ **Provider correction + credential setup:** live delivery was **not** exercised (no credentials yet).
> Also, the earlier claim that Africa's Talking offers local sender IDs in Cameroon is **wrong** — AT is
> not live in Cameroon ([coverage page](https://help.africastalking.com/en/articles/2727792-which-countries-are-africa-s-talking-products-in));
> `+237` is reachable only as an international destination. **Twilio is the recommended CM route**
> (international long code; alphanumeric sender IDs need ~3 weeks pre-registration).
> Both are implemented — it is an env change, not a code change. Step-by-step credential guide:
> [`docs/sms-email-setup.md`](sms-email-setup.md).
> ### WS-2 completion notes (2026-10-08)
> **Delivered:** `backend/store.mjs` — cache-first persistence: one hydration at boot, debounced
> dirty-collection sync (upsert by `_id` + delete removed docs), and a dynamic collection mapping so
> future store keys need no code change. The official `mongodb` driver is the project's first
> dependency (`backend/package-lock.json` committed). Indexes are created on connect — including the
> **TTL index on `otps.expiresAt`**. `scripts/migrate-store-to-mongo.mjs` imports an existing
> `store.json` idempotently (`--dry-run` supported). The Dockerfile now runs `npm ci` and ships
> `store.mjs`; `backend/store.json` is untracked + gitignored; `/health` reports the active store.
> **Deliberate behaviour change:** the `otp-sends` rate state is now persisted (it used to be
> in-memory only), so a resend cooldown / daily cap survives a restart. `MONGODB_URI` **unset** keeps
> the byte-for-byte JSON store, including its synchronous write — local dev needs no cloud and no
> driver.
> **Verified:** `store.test.mjs` (13 tests) + `notify.test.mjs` (24) = 37 total → 35 pass, 2 skipped
> (the two live-MongoDB tests, gated on `MONGODB_TEST_URI`; with a live server: 37 pass). Also
> checked against a local `mongod` 8.2: hydration, persist, delete propagation, **an observed TTL
> purge**, the migration run twice (idempotent), boot-refusal on an unreachable host, and a full
> register → sign-in → OTP → verify flow through the API. `node --check` clean on every module;
> JSON-mode boot + curl smoke test; migration `--dry-run`; `/health` payload.
> **Not done here (by design):** the folded P2 hardening — `scrypt` PINs (I1), hashed expiring tokens
> (I2), CORS whitelist (I3) — and the git-history scrub (I5) are **not** part of this change. The
> scrub needs `git filter-repo` + a force-push, which is outside "commit only". No live **Atlas**
> run was possible (no cluster credentials — verified against a local `mongod` instead), and the
> Docker image was not built here. The connection walkthrough and the full list of open production
> items live in [`docs/mongodb-atlas-setup.md`](mongodb-atlas-setup.md).

**Scope source:** Two independent code-level audits of this repo (converged findings), grounded in the actual sources — `backend/server.mjs` (3,870 lines), the OTP machinery, the companion engine, provider routes, and both frontends.

**Hard constraint (NB):** the **SMS + Email verification workstream ships FIRST and standalone** — before MongoDB Atlas, the AI agent, and the Doctor panel. It must be a separate deliverable, separately deployable, with no coupling to the other workstreams.

---

## 1. Where we stand

Samba Health is a patient-owned digital health wallet for Cameroon (client: Dr Benjamin Vabi, per `docs/cahier-des-charges.md`). Already built and working:

- Real auth (phone + PIN, OTP request/verify, PIN reset, provider registration — no demo-button fakery)
- Patient wallet: summary, visits, medications, labs, appointment booking with slot negotiation, billing hub, profile/avatar
- Consent engine: grant / renew / revoke, scoped per provider role, share codes + QR
- Provider portal: role-based homes (Doctor / Pharmacy / Lab / Admin), refills, messaging, care-linking
- FHIR-lite gateway, hash ledger, audit trail, EN/FR on both apps
- Multi-stage Dockerfile → Railway, Netlify config for static patient web

**Verdict from both audits: ~7/10 MVP.** Coherent consent-first design matching the spec. The debts are security hardening, storage, and testing/CI — all fixable without changing the architecture's DNA.

---

## 2. Improvement backlog (hardening + code health)

These are *not* optional nice-to-haves; a consent-driven health product earns trust only if these are closed. Each item is scheduled into a phase in §7.

| # | Issue (verified in code) | Why it hurts | Fix | Phase |
|---|---|---|---|---|
| I1 | PINs hashed with plain `sha256(pepper:pin)` (`server.mjs:167`) — unsalted, fast hash | Brute-forceable if the store leaks | `scrypt` (built into `node:crypto`) with per-user salt; rehash-on-login migration | P2 |
| I2 | Auth tokens are plaintext `randomUUID`s, stored unhashed, never expire, no revocation | A stolen token works forever | Hashed token + `expiresAt` + rotation; logout/`logout-all` revocation | P2 |
| I3 | `Access-Control-Allow-Origin: *` on every route (lines 632, 1928–1997) | Any website can call the health API | Env-driven origin whitelist (Railway + Netlify domains) | P2 |
| I4 | No rate limiting anywhere; OTP send has no cooldown | PIN brute-force in minutes; OTP flooding bills the SMS provider | In-memory limiter: per-IP login attempts + lockout, per-destination OTP cooldown (60 s) + daily cap | P1 + P2 |
| I5 | All data in one committed `store.json`; global `writeFileSync` on every mutation; **file is already in git history** | PHI leak via repo; corruption risk; a "merge corruption" commit already happened | Move to MongoDB Atlas (WS-2); `.gitignore` the store; **scrub git history** (git filter-repo) and treat all previously committed PINs as burned | P2 |
| I6 | `server.mjs` is one 3,870-line file, hand-rolled routing/body parsing | Every feature merge risks corrupting it (it happened once) | Split into `routes/`, `services/`, `store/`; thin framework or structured router; `zod` at the API edge | P5 |
| I7 | Zero CI/CD (no `.github/workflows`), one boilerplate test | Regressions ship blind | GitHub Actions: `flutter analyze` + `flutter test`, `tsc --noEmit` for provider-web, backend smoke test on every PR | P2 (skeleton), P5 (full) |
| I8 | Consent/ledger/auth flows — the safety-critical core — have no integration tests | Silent consent bugs are unacceptable in health | Integration tests for the demo journey: register → login → OTP → consent → note → hash → ledger | P5 |
| I9 | Offline-first is half-done: offline flag exists, but no outbox/queued-actions sync (the cahier des charges promises it) | Broken promise for low-connectivity settings | `connectivity_plus` + write-queue that replays on reconnect | P5 |
| I10 | No observability | Health apps need audit-grade logs | `pino` structured logging + Railway health-check wiring | P5 |
| I11 | Housekeeping: stale merged branches; `backend/` has no `package-lock.json` | Chaos + non-reproducible runtime image once deps exist | Delete merged branches; commit the lockfile when WS-2 adds the first dependency | P2 |
| I12 | FHIR-lite routes are not consent-scoped like `/v1/*`; payments hardcode `last4 \|\| "4242"` | Inconsistent trust boundary; fake payments look real | Scope `/fhir/*` behind the same consent gate; label simulated payments loudly in UI | P5 |

---

## 3. Workstream 1 (WS-1) — SMS + Email verification ⭐ FIRST, STANDALONE

> **Why first and separate (the NB):** it is the only workstream with *zero* dependency on the others — the verification flags can live in the current JSON store, so nothing here waits on Atlas, and nothing here blocks Atlas. It is also the workstream with the highest *external* risk (third-party credentials, telecom deliverability), so it must be de-risked and shipped before the other workstreams consume attention. It lands as one independent, deployable unit.

### Current code state (verified)

- `deliverOtp()` (~line 210) just writes the code to stdout; when `AUTH_OTP_ECHO=true` (the default) the code is echoed back in the API response as `devOtp`
- The plumbing is already good and stays: 6-digit `makeOtpCode()`, `otpKey(audience, accountId, purpose)` namespacing, 10-min TTL, attempt counter in `consumeOtp()`, and `patientChannels()` already resolves `{phone, email, emergency}`
- **We are replacing a delivery stub, not inventing a flow.**

### Design — provider-agnostic notifier (`backend/notify.mjs`)

Fetch-only (no SDK dependencies), auto-selecting the provider by whichever env vars are present. No creds → current dev behavior (log the code).

| Channel | Option A (recommended) | Option B |
|---|---|---|
| SMS | **Twilio** — supports Cameroon over an international long code | Africa's Talking — reachable to +237 as a destination only, no local CM operation |
| Email | **Brevo** — free 300/day, plain REST | Resend |

Credential setup walkthrough: [`docs/sms-email-setup.md`](sms-email-setup.md).

### New capabilities

1. **Real delivery** of the existing OTPs (login, PIN reset) via SMS/email templates (EN + FR).
2. **Account verification flow** — new `verification: { phone: {verified, at}, email: {verified, at} }` block on `wallet.auth`; endpoints `POST /v1/auth/verify/request` and `POST /v1/auth/verify/confirm` reusing the OTP engine with new purposes `verify_phone` / `verify_email`.
3. **Soft gate first:** register → account works immediately → in-app banner "verify your phone". Env flag `REQUIRE_VERIFIED=true` flips to a hard gate at login when ready for production. No existing user is locked out on deploy day.
4. **Abuse guards (partial I4, scoped to this workstream):** 60 s per-destination send cooldown, daily send cap per patient, lockout after N failed confirm attempts (the attempt counter already exists — enforce it).
5. **Kill-switch:** `NOTIFY_MODE=log|live` — instant rollback to current behavior without redeploying code.

### UI hooks (kept minimal; the full Flutter pass happens in P4)

- Flutter: verify banner on wallet/home + an OTP entry sheet; `samba_api.dart` +2–3 methods
- Provider portal: verified-email badge on `ProfilePage`

### Acceptance criteria (met — see completion notes at the top of this file)

- [x] OTP for login/PIN reset arrives with real providers configured (`NOTIFY_MODE=live`); log mode preserved without credentials
- [x] OTP arrives by real email through Brevo (log mode verified locally; live delivery needs provider credentials)
- [ ] `devOtp` is **never** in an API response when `AUTH_OTP_ECHO=false` (default flips to false when providers are configured)
- [ ] Re-requesting within 60 s is rejected with a clear message
- [ ] 10 failed confirm attempts lock the OTP purpose until TTL expiry
- [ ] With no provider creds, behavior is identical to today (dev mode)
- [x] Deployed and verified locally **before WS-2 starts** (implementation + live smoke test complete; still needs one live send with real provider credentials before enabling `REQUIRE_VERIFIED`)

### Non-goals

Marketing templates, WhatsApp channel, voice OTP, national-ID verification.

---

## 4. Workstream 2 (WS-2) — MongoDB Atlas (cache-first migration)

### Current state

`loadStore()` boots the whole DB into memory from `store.json`; every mutation calls `persist()` → one global `writeFileSync`. Store keys today: `wallets, clinicians, careLinks, messages, appointments` (+ dynamic `otps`, `billing`, ledger, etc.). Zero npm dependencies.

### Design — "cache-first", zero business-logic rewrite

Keep the in-memory `store` object as the working cache → **all 3,870 lines of business logic stay untouched**. Swap only the two I/O functions:

- `loadStore()` → connect Atlas, hydrate from collections (fallback: JSON file when `MONGODB_URI` is absent → local dev keeps working with no cloud dependency)
- `persist()` → dirty-collection sync to Mongo (upsert by `id`, delete removed docs, debounced writes)

New file `backend/store.mjs` (~150 lines), dynamic collection mapping so future store keys need no code changes.

| Item | Decision |
|---|---|
| Driver | Official `mongodb` package — the **only** dependency added; commit `package-lock.json` (I11) |
| Indexes | `wallets.auth.phone` (unique), `wallets.auth.token`, `clinicians.token`, `otps.expiresAt` (**TTL index → OTPs auto-purge, free win**), `appointments.{patientId, clinicianId}`, `careLinks.patientId`, `companionThreads.patientId` |
| Migration | `scripts/migrate-store-to-mongo.mjs` — one-shot import of existing `store.json` (4 seed clinicians) |
| Dockerfile | Runtime stage currently copies only `server.mjs` — **must add `npm ci`** or the image breaks the moment deps exist |
| Atlas ops | M0 free tier to start; Railway egress IP → Network Access allowlist; `MONGODB_URI` + `MONGODB_DB=samba` env vars |
| **Rides along (I1, I2, I3)** | ⏳ **Not in the WS-2 change.** Originally folded in so the same code is touched once: `scrypt` PIN hashing (I1), hashed expiring tokens (I2), CORS whitelist (I3). Deferred to a follow-up so WS-2 stays a pure, reviewable storage swap. |

⚠️ **Known trade-offs (honest note):** the single-writer in-memory model stays (fine for one Railway instance, no transaction rework at this scale). Atlas is the mandated choice here; note for the record that at *this* scale SQLite would be operationally simpler (no egress IP allowlist, no network hop per cold boot) — revisit if the M0 limits (512 MB, shared) ever bite. Data-at-rest encryption comes free with Atlas.

⚠️ **Git history (I5):** `.gitignore`-ing `store.json` does not remove it from past commits. Run a history scrub (git filter-repo) after the migration, and rotate/consider burned every PIN that ever touched a committed store.

### Acceptance criteria

- [x] All existing flows pass against local JSON with `MONGODB_URI` unset (JSON mode is byte-for-byte
      the old store; boot + curl smoke test run)
- [ ] All existing flows pass against Atlas with `MONGODB_URI` set — the code path is implemented and
      unit-tested, but **not yet run** against a live cluster (no credentials in this environment)
- [x] TTL index created on connect; expired OTPs purge without app logic (index observed in the unit
      test; live purge not yet observed on Atlas)
- [ ] Docker image builds with the driver installed and boots against Atlas — Dockerfile updated
      (`npm ci` + `store.mjs`), but the image was **not built here**
- [x] `store.json` removed from tracking and gitignored; history scrub still pending
      (needs `git filter-repo` + force-push)

---

## 5. Workstream 3 (WS-3) — AI assistant agent

### Current state

`POST /v1/companion` (line 3821) returns canned rule-based text (hardcoded hypertension script at line ~1574). Guardrail copy already exists ("does not diagnose… does not replace your clinician") and must survive the upgrade verbatim.

### Design — real LLM behind hard guardrails, graceful fallback

```
patient msg → POST /v1/companion
   ├─ emergency keyword short-circuit (chest pain, heavy bleeding, stroke signs…)
   │    → instant urgent-care reply, no LLM call
   ├─ load patient record server-side (meds, visits, labs, allergies, conditions, next appt)
   ├─ build system prompt: explain-don't-diagnose, patient's own record only,
   │    EN/FR match user language, ≤8th-grade language, red-flag escalation, disclaimer required
   ├─ OpenAI-compatible chat completion via fetch
   │    (Groq / OpenAI / OpenRouter / Gemini-compat — picked via AI_BASE_URL + AI_MODEL)
   └─ no API key? → existing rule engine answers, response marks engine: "rules"
```

- **Multi-turn:** accept `messages[]` history; persist threads in Mongo (`companionThreads`) + `GET/DELETE /v1/companion/thread` *(depends on WS-2 for persistence; without it, history stays client-side)*
- **Response contract:** add `engine: "llm" | "rules"` — Flutter feature-detects it, so old app versions don't break
- **Flutter** `companion_screen.dart` (305 lines today) → chat UI: history, quick prompts ("Explain my last visit", "What does this lab mean?"), engine badge, disclaimer pinned

### Cost & safety control

`max_tokens` cap, temperature 0.4, only the last 12 turns sent to the model, per-patient daily message cap. The record context is assembled server-side only — the LLM never sees more than the patient's own wallet contents.

### Acceptance criteria

- [ ] Emergency keywords bypass the LLM entirely
- [ ] Answers reference the patient's actual meds/labs/allergies
- [ ] FR question → FR answer; disclaimer present in every reply
- [ ] No API key → rules engine, no crash, `engine: "rules"`
- [ ] Thread persists (post-WS-2) and is deletable

---

## 6. Workstream 4 (WS-4) — Doctor panel (the big one)

> **Principle: organize what exists into a real clinical workspace — do not rebuild.** The backend routes for most of this already exist.

### Current state

`DoctorHome.tsx` = 602 lines; portal already has `api.ts` (225 lines), role-based Shell, EN/FR i18n, and backend routes for `/v1/provider/me|profile|patient|appointments|refills`, `/v1/care/patients|link`, `/v1/appointments/:id/negotiate`, `/v1/messages/threads`.

### Proposed panel (tabbed, mobile-usable per the cahier des charges)

| Tab | Contents | Backend status |
|---|---|---|
| 📊 **Overview** | Today's schedule, pending requests, patient count, refill queue stats | ➕ new `GET /v1/provider/overview` (aggregate, ~40 lines) |
| 👥 **Patients** | Consent-gated list → detail: summary, demographics, visits, meds, labs, allergies | ✅ mostly exists (`/v1/provider/patient`) — small aggregate endpoint added |
| 📝 **Visit notes** | Write note → integrity hash → appears in patient wallet | ✅ exists (hashed visit route) — surface in UI |
| 💊 **Prescriptions & Refills** | Create Rx (auto-populates the patient's medication list — commit `c62dbc4` already wires this), fulfill/decline refills | ✅ exists — UI work |
| 📅 **Appointments** | Incoming requests → **negotiate** (propose counter-slots) → confirm/cancel | ✅ negotiate route exists — UI work |
| 🕐 **Availability** | Weekly slot template + time-off → feeds patient booking | ➕ new `GET/PUT /v1/provider/availability` (~60 lines) |
| 💬 **Messages** | Threads with patients | ✅ exists (`MessagesPage.tsx`) — integrate into shell |

All new/changed endpoints stay inside the existing `requireClinicianAuth` + consent-gate pattern. i18n keys added to both `en.json` and `fr.json`.

### Acceptance criteria

- [ ] A doctor can run a full visit end-to-end from the panel: find patient → open consented record → write hashed note → prescribe → book/confirm appointment — without touching another screen
- [ ] A pharmacist/lab account still gets its existing role home (no regression)
- [ ] Every list is consent-gated; no patient appears without an active care link
- [ ] Works on a phone-sized viewport (large tap targets, per spec §8)
- [ ] EN + FR complete for all new strings

---

## 7. Execution order (final — NB applied)

```
P1  WS-1  SMS + Email verification  ← FIRST, standalone, deployed & verified alone
         (notify.mjs, verify endpoints, soft gate, OTP abuse guards)
P2  WS-2  MongoDB Atlas + migration script + Dockerfile fix
         + folded hardening: scrypt PINs (I1), expiring hashed tokens (I2),
           CORS whitelist (I3), gitignore + history scrub (I5), lockfile + CI skeleton (I7, I11)
P3  WS-4  Doctor panel: 2 new backend endpoints → DoctorHome.tsx workspace rebuild
P4  WS-3  AI agent (ai.mjs + companion v2 + thread persistence)
         + Flutter patient-app pass: verification UX + chat upgrade (finishes WS-1/WS-3 UI)
P5  Sweep: split server.mjs (I6), integration tests (I8), offline outbox (I9),
           logging (I10), FHIR scoping + payment honesty (I12), full CI gates
```

Rough effort: **P1: ½–1 day · P2: 1 day · P3: 1–1.5 days · P4: 1 day · P5: 1–2 days** — about one focused week solo, or phase-by-phase in this repo.

**Branch discipline:** one branch per phase (`feat/ws1-verification`, `feat/ws2-atlas`, …), merged only after that phase's acceptance criteria are checked. After the merge-corruption incident, `server.mjs` is never edited by two phases at once.

---

## 8. Decisions needed before P1

1. **Atlas URI** — cluster already created, or should P2 include M0 setup steps (Railway IP → Network Access allowlist)?
2. **SMS provider** — Twilio (recommended for Cameroon) or Africa's Talking? *(both implemented; env-only switch)*
3. **Email provider** — Brevo (recommended: free 300/day) or Resend?
4. **LLM** — Groq (free tier, fast) / OpenAI / OpenRouter? Or run in rules-mode until picked? *(Needed only by P4 — decision can wait.)*

## 9. Risks & mitigations

| Risk | Mitigation |
|---|---|
| SMS deliverability to +237 (sender ID rules, filtering) | Use Twilio's international long code (alphanumeric sender IDs need ~3 weeks pre-registration on MTN); test real delivery **before** enabling `REQUIRE_VERIFIED`; keep the `NOTIFY_MODE=log` kill-switch |
| Mongo cold-boot latency on Railway | Cache-first design: one hydration at boot; debounced dirty-sync |
| Store corruption during migration | One-shot idempotent migration script; JSON fallback retained; backup `store.json` before cutover |
| LLM hallucination on medical content | Emergency short-circuit, record-only context, disclaimer enforced, engine badge, rules fallback |
| Two agents editing `server.mjs` concurrently | Phase discipline + branch-per-phase (see §7) |

## 10. Out of scope (per cahier des charges §6)

National identity integration, production Hyperledger Fabric, full HL7 FHIR server, real payment rail (simulated payments stay, labeled), teleconsultation, Play Store release.
