# Samba Health — limitation register

**Updated:** 2026-11-15
**Scope:** every limitation found in the Phase 0 and Phase 1 security work, plus the
known open findings from the production audit. Each row names the phase that owns
the fix. "Closed" means a test or a recorded manual check exists; it does not mean
the whole product is production-ready.

## Status legend

| Status | Meaning |
| --- | --- |
| ✅ Closed | Implemented and verified in this repository. |
| 🟡 Mitigated | Risk reduced, but a named part remains open. |
| ⛔ Blocked | Code is ready, but the check needs an external environment/credential. |
| ⬜ Open | Not implemented yet; target phase is listed. |

## 1. Closed in Phase 0

| ID | Limitation | Resolution | Evidence |
| --- | --- | --- | --- |
| P0-07 | Docker image omitted six runtime modules | Copy all `backend/*.mjs`, remove tests, `node --check` every module | Dockerfile; static import check; **image not built — see L-01** |
| P0-08 | Demo clinicians enabled by default with a published PIN | Default `false`; production rejects `true`; client-side provider demo fallback removed | `config.test.mjs`, `health.test.mjs`, provider-panel tests |
| P0-15 | Missing configuration silently fell back to JSON | Fail-closed production validation with all errors reported at once | `config.test.mjs`, manual boot exit 1 |
| P1-15 | Public `/health` leaked counts, DB name and AI URL | Minimal `/health` and `/health/live`; `/health/ready` boolean; details behind `HEALTH_TOKEN` | `health.test.mjs` |

## 2. Closed in Phase 1

| ID | Limitation | Resolution | Evidence |
| --- | --- | --- | --- |
| P0-01 | Unsalted `sha256(pepper:pin)` PINs | Salted scrypt with versioned format; legacy hash verifies once and rehashes on login | `auth.test.mjs`, `security.test.mjs` migration test |
| P0-02 | No login throttling | Per-account and per-IP counters; 5 failures → 30 s, exponential to 15 min; lockout log + metrics | `login-guard.test.mjs`, `security.test.mjs` |
| P0-03 | Tokens never expired, stored plaintext, no logout | 256-bit tokens, only SHA-256 hash stored, expiry, logout, revoke-all, migration of old tokens | `security.test.mjs` (login, logout, revoke-all, expiry, migration) |
| P0-04 | Wildcard CORS | Exact origin allowlist, `Vary: Origin`, disallowed origins receive `403` | `http-hardening.test.mjs`, `security.test.mjs` |
| P0-05 | Unbounded bodies and no timeouts | 1 MB JSON / 8 MB profile cap, `413`, `400` on bad JSON, request/header/keep-alive timeouts | `security.test.mjs`, server settings |
| P0-14 | No security headers, compression or HTTPS redirect | `nosniff`, `DENY`, referrer/permissions policy, CSP, HSTS in production, gzip, `no-store` on API, production HTTPS redirect | `http-hardening.test.mjs`, `security.test.mjs` |
| P0-13 | Silent crashes, no request correlation or metrics | `uncaughtException`/`unhandledRejection` fail fast, request IDs, JSON request logs and latency/status/route counters in token-gated `/health/details` | server code; request-ID assertion in `security.test.mjs`; `observability.test.mjs` |

## 3. Closed or advanced in Phase 2 (current slice)

| ID | Limitation | Resolution | Evidence |
| --- | --- | --- | --- |
| P1-04 | Retries duplicate writes | Optional `Idempotency-Key` on authenticated `/v1/` writes; 24 h replay record, `409` on body mismatch, TTL index, immediate flush | `idempotency.test.mjs`; provider-panel replay test |
| L-20 | Hydration silently dropped later collections | `hydrateCollectionDefaults()` now fills every registered collection; lab orders, referrals, companion threads and idempotency records survive a restart | `store.test.mjs` hydration test |
| L-21 | Session/consent writes could sit in the 5 s debounce window | Session issue/revoke and consent grant/revoke/renew use `persistCritical()` (immediate flush); a mutation during an in-flight flush stays dirty instead of being lost | code path; JSON mode tests; live Atlas store tests and the two-process check verify the Mongo flush |
| L-22 | Share-code lookup scanned every wallet | In-memory consent index plus Mongo multikey index on `consents.shareCode`; fallback scan repairs a stale index | provider-panel consent/link tests |
| P0-11 | No dependable backups | Logical export, AES-256-GCM encryption, scheduled backup timer, S3 upload of encrypted files, atomic restore CLI and tests; Atlas PITR/restore drill remain external | `backup.test.mjs`; `restore-store.mjs`; `export-store.mjs` |
| P0-06 | Whole-store rewrite and single writer | Mutation tracker writes only changed documents; Mongo flushes send field-level `$set`/`$unset` and guard each document with an optimistic `__rev`. A missed guard re-reads and applies a three-way policy: terminal status wins, balance/counter deltas apply, consent arrays merge by id, and other collisions are counted and logged by field path. Change streams apply remote docs and refresh indexes | `mutation-tracker.test.mjs`, `store-merge.test.mjs`, `field-conflicts.test.mjs`; live Atlas store tests (including two writers and a stale revoke-vs-renew race) pass; two local API processes against Atlas pass the consent grant/revoke propagation check — `scripts/verify-live/two-instance.mjs` |
| P0-09 | Avatars on ephemeral disk | S3-compatible adapter with SigV4, local fallback, private-bucket media proxy | `s3-media.test.mjs`; live bucket **not run** — L-03 |
| P1-01 | Username/roster scans | ✅ Username index extracted to `username-index.mjs` and benchmarked at 10k/100k/1M wallets; clinician-roster and consent indexes remain invalidated on writes and change-stream updates | `username-index.test.mjs`; `node benchmark-indexes.mjs 10000 100000 1000000` → p95 lookup 0.8/0.9/1.5 µs, rebuild 13.5 ms/152.8 ms/3.6 s, heap 19/79/461 MB. The 1M rebuild cost is a boot-time memory limit, not a per-request scan |
| P1-02 | Full-wallet responses | `GET /v1/wallet/summary` projection; opt-in cursor pagination on refills and thread messages | `pagination.test.mjs` |
| P1-05 | Notification/audit partial failure | Durable outbox rows with retry, jitter, dead-letter state, a flushed `sending` lease before provider calls, and a single MongoDB transaction for the care-link/message/outbox batch; reminder request returns after enqueue | `outbox.test.mjs`, `store.test.mjs` (live rollback); at-least-once after a post-send crash, and delivery remains at-least-once by design |
| P1-06 | Notifications block requests | Live reminders no longer await the SMS/email gateway; OTP stays synchronous by design | `outbox.test.mjs`, provider-panel tests |

**Phase 2 exit test is not met yet.** The API still hydrates the whole dataset into one
process. The live two-instance check now passes with two local API processes against
Atlas, but production autoscaling still needs a staging run and the external load,
PITR and provider rows below.

## 3b. Closed in Phase 3 (current slice)

| ID | Limitation | Resolution | Evidence |
| --- | --- | --- | --- |
| P2-04 | Unstructured logs and manual incident correlation | One JSON line per finished request with `requestId`, method, redacted route, status and duration; query strings, bodies, headers, tokens and dynamic path identifiers are excluded; latency/status/route counters in `/health/details` | `observability.test.mjs`, `health.test.mjs`; log schema in [`observability.md`](observability.md) |

## 3c. Advanced in Phase 4 (current slice)

| ID | Limitation | Resolution | Evidence |
| --- | --- | --- | --- |
| P0-16 | No export, deletion, retention or tamper-evident audit | Patient JSON/plain-text export, PIN-confirmed deletion with legal hold, inactive-account retention sweep, per-wallet hash-chained audit and an archived chain that survives deletion | `patient-rights.test.mjs`, `patient-rights-http.test.mjs`; encryption/backup suite unaffected |
| L-25 | Patient export and account deletion were API-only | Patient app screen at `Profile → Data & privacy`: JSON/plain-text export (browser download, clipboard on mobile), typed `DELETE` plus PIN before deletion, legal-hold error surfaced, local token and wallet cache cleared on success | `data_rights_screen.dart`, `export_saver_*`, ARB sync via `flutter gen-l10n`; `flutter analyze` and `flutter test` pass |
| P1-09 | FHIR-lite exports ignored consent scope | `/fhir/*` accepts a patient token (whole wallet) or an active share code (`?code=`); the grant role sets a ceiling, the declared scope narrows it, `Patient` keeps only identity without a full-record scope, and share-code reads are appended to the audit chain | `fhir-scope.test.mjs` (5 HTTP tests: per-resource scoping, contact redaction, audit event, unknown/revoked codes); backend suite 248 pass, 2 Mongo-gated skips |
| L-13 | Sign-out only cleared the local token | Patient sign-out posts `/v1/auth/logout` with the live token before clearing it and offers “Every device” (`/v1/auth/sessions/revoke-all`); the provider portal posts logout too. Both still sign out locally when the API is unreachable | `sign_out_test.dart` (3 tests: endpoint choice, live token captured, local state cleared); `flutter analyze` clean, `flutter test` 14 pass; provider `tsc --noEmit` clean |
| P1-07 | Offline queue only covered consent | Profile edits, doctor messages, appointment booking and negotiation now queue while the API is unreachable, show locally as pending, replay with their stored `Idempotency-Key`, and are removed only after the server accepts them; a plain refresh keeps pending items, and a failed replay stops without losing the rest | `offline_queue_test.dart` (5 tests: message, profile, appointment, refresh keeps queue, replay uses stored keys and clears); `flutter analyze` clean, `flutter test` 23 pass |
| P1-10 | No push or appointment reminders | 🟡 Push devices and reminder preferences are API-managed (`push-tokens`, `notification-preferences`), the patient app registers and refreshes its Firebase device token on sign-in and removes it on sign-out, doctors and patients can choose reminder stages, one reminder per approved visit is queued through the durable outbox, quiet hours defer rather than drop it, SMS is the fallback, and templates follow the patient's language | `appointment-reminders.test.mjs` (prefs, quiet windows, doctor/patient stage intersection, FR/EN), `push.test.mjs`, `appointment-reminders-http.test.mjs`, `apps/patient/test/push_registration_test.dart`, provider Reminders tab browser check; a real Firebase/APNs project, `PUSH_GATEWAY_URL` gateway and on-device delivery remain external — see `docs/push-setup.md` |
| P1-03 | No HTTP ETags | `/v1/wallet` and `/v1/wallet/summary` send a strong `ETag` with `private, no-cache` and answer `If-None-Match` with `304`; the unscheduled appointment timestamp is now stable so the tag only changes on a real write; static files send `mtime+size` tags and revalidate, while every other API response stays `no-store`. The patient app keeps the wallet body and ETag, revalidates on refresh, reuses it on `304`, and drops it when the token or base URL changes | `caching.test.mjs` (5 HTTP tests); `wallet_revalidation_test.dart` (4 tests: validator reuse, changed tag, account switch, 401 still errors); `fingerprint-web-build.mjs` stamps `main.dart.js?v=<hash>` into the Flutter loaders (idempotent on the built output) so the server serves that URL as `immutable`; backend suite 253 pass, 2 Mongo-gated skips; `flutter analyze` clean, `flutter test` 18 pass |

**P0-16 is not fully closed.** The API and the patient-app entry point are
implemented and tested, but the retention periods are engineering defaults
awaiting legal sign-off. Row L-26 tracks that gap; avatar erasure and its retry
queue are implemented.

## 4. Open limitations and findings

### 3.1 Verification / environment limitations

| ID | Limitation | Impact | Owner phase | Action to close |
| --- | --- | --- | --- | --- |
| L-01 | Docker is not installed on the development machine, so the image was not built or booted here | The Dockerfile is checked statically only locally; a missing file or build-stage break could reach deployment | Phase 3 / P0-12 | CI now builds the image and boots it with a test env, calls `/health`, signs in as a demo clinician and revokes the session. The workflow has not run on GitHub yet. |
| L-02 | No Atlas/MongoDB URI or live `mongod` is available here | 🟡 Store-level Mongo behaviour runs against Atlas and passes, including max-staleness flush, hydrate/persist, TTL index, deleted-doc handling, atomic rollback and concurrent-writer merges. `scripts/verify-live/two-instance.mjs` also passes with two local API processes against Atlas. The full `verify-live`/`PROBE_MONGO` scenario and a second **Render** instance are still not run. | Phase 3 / P1-12 | Run the full `verify-live` probe set and a second Render service before autoscaling; the local two-process check is now evidence for change-stream propagation and merge behaviour. |
| L-03 | No live SMS/email/AI credentials | Delivery adapters were tested with mocks only; a real provider may still reject a key or sender | Phase 3 / P1-08 | One controlled send per channel; provider callback/error-rate check |
| L-04 | No browser/device E2E in this phase | 🟡 Playwright now loads both SPAs in Chromium at 1440x900 and 390x667 against a production-shaped local server (prebuilt patient bundle, provider `dist`, foreign-only `ALLOWED_ORIGINS`) and fails on console errors, failed requests, CSP violations or a black shell: 8/8 pass (`e2e/public.spec.ts`). The same suite flagged the production asset 403s and the Google Fonts CSP break, both now fixed. Still not exercised: a real phone/emulator run of the Flutter app and a Flutter integration test. | Phase 4/5 | Run `flutter drive`/integration_test on a device, then run `npm run e2e` against the deployed URL after the next Render build |
| L-05 | No load test has been executed | Scrypt, session writes and the read path are not measured at 500 users; a scenario existing is not evidence | Phase 3 / P1-12 | Run the seeded k6 scenario at 500 and 1,000 VUs against staging; record p95/error budget and `/health/details` |
| L-06 | No live restore drill or Atlas PITR | The local encrypted backup/restore path is tested, but no timed restore into a clean environment exists | Phase 2 remaining | Atlas M10+, 7-day PITR, timed restore into staging using `restore-store.mjs` |
| L-07 | PHI may remain in git history | ⛔ Confirmed by `scripts/scan-git-history.mjs`: two historical blobs of `backend/store.json` contain `fullName`, `sambaId`, `pinHash`, `birthDate`, `allergies` and `conditions`; five commits touched the file. The current tree is clean and ignored (`.gitignore:34`). | Phase 5 / P0-10 | The scan is complete. Rewrite history with `git filter-repo` only after explicit owner approval, then force-push, invalidate existing clones and rotate every secret that was ever committed. |

### 3.2 Phase 1 limitations that remain

| ID | Limitation | Impact | Owner phase | Action to close |
| --- | --- | --- | --- | --- |
| L-08 | Login counters were in-process only | ✅ Counters now live in the shared store (`loginCounters`): a restart keeps the failure count and each instance reads the same entry. Failed attempts flush immediately; a success clears both keys | Phase 2 | Closed by `login-guard-store.mjs`; `login-guard-store.test.mjs` proves cross-instance sharing, restart backoff and pruning. A live two-instance run remains tracked by L-02 |
| L-09 | Lockout alerts are structured logs plus counters, not an external alert | Nobody is paged during an attack unless the log drain or uptime provider is configured | Phase 3 / P2-04 | Structured request/security logs and a documented alert set now exist; connect the log drain/error tracker and alert on the `loginLockouts` rate |
| L-10 | Legacy SHA-256 PIN hashes remain for accounts that never sign in again | ✅ Dormant legacy accounts are detected from patient creation, audit-log and session activity; the campaign flags them with `pinResetRequired`, sign-in returns `403 PIN_RESET_REQUIRED`, and the existing OTP reset clears the flag after writing a scrypt hash | Phase 2 data migration | Closed by `dormant-reset.mjs`, `scripts/dormant-pin-reset.mjs` (dry-run by default, `--apply` to write) and `dormant-reset-http.test.mjs` (blocked sign-in → OTP reset → old PIN rejected → new PIN works). Run the campaign against Atlas once real accounts exist. |
| L-11 | Old demo clinician rows are not deleted by the default change | An existing database keeps `nkomo`/`deido`/`bonanjo`/`admin` until an operator removes them | Phase 2 remaining | Run the documented cleanup against the live database, then verify zero rows |
| L-12 | `lastUsedAt` is updated in memory but not persisted each request | ✅ `lastUsedAt` still moves in memory on every touch, and is now flushed at most once per session per hour, so a restart loses at most an hour of precision instead of all activity after login | Phase 2 | Closed by `session-touch.mjs`; `session-touch.test.mjs` covers the window, the hourly flush and later touches |
| L-14 | CSP allows `unsafe-inline`/`unsafe-eval` for the Flutter web build | ✅ The HTML shell no longer contains inline scripts/styles and the CSP is `script-src 'self' 'wasm-unsafe-eval'` with no `unsafe-eval` or script `unsafe-inline`. A custom `flutter_bootstrap.js` passes `fontFallbackBaseUrl: '/flutter-fallbacks/'`; the engine's Roboto and Noto Symbols fallback files ship locally, so no `fonts.gstatic.com` request is attempted. A headless Chromium load under the production CSP reached and rendered the Flutter onboarding screen with no blocked font requests. | Phase 5 / P2 | Closed; browser check recorded. |
| L-15 | `TRUST_PROXY` defaults to `false` | Behind Render/Railway every request shares the proxy IP, so the per-IP counter is coarse | Operations | Set `TRUST_PROXY=true` only on a deployment that strips client-supplied forwarding headers |
| L-16 | Sessions are stored inside the whole-store snapshot | ✅ Sessions are a first-class `sessions` collection; the mutation tracker marks only the session document, `persistCritical()` flushes only that document, and lookup remains O(1) through `sessionIndex`. The collection has a unique `tokenHash` index, an account index and a TTL index on `expiresAt` | Phase 2 remaining | Closed by the per-document write path (`store.mjs`, `mutation-tracker.mjs`) and the live Atlas store tests. No whole-store write remains for a session change. |
| L-17 | Migration from plaintext tokens assumes one booting instance | ✅ Adopted sessions use a deterministic id (`legacy_` + token-hash prefix), so two instances booting together upsert the same document instead of inserting two rows that violate the unique `tokenHash` index | Phase 2 remaining | Closed by `legacy-session.mjs`; `legacy-session.test.mjs` pins the shared id, the lifetime fields and the same-document outcome |
| L-18 | Scrypt runs on Node's libuv thread pool per login | A burst of logins saturates the pool and is CPU/memory heavy; measured only at unit scale | Phase 2/3 | Benchmark at 500 users; tune `UV_THREADPOOL_SIZE`, queue sign-ins, or move to an external identity service |
| L-19 | OTPs issued before this deploy used the old SHA-256 `codeHash` | In-flight codes (10-minute TTL) fail once after deployment; users must request a new code | Operations | Accept the one-time invalidation during a low-traffic window; no stored data migration is needed |
| L-23 | Idempotency is opt-in and not applied to auth or the streaming companion | ✅ Every queued write (consent/revoke/renew, profile edits, messages, appointment booking and negotiation) reuses a stable `Idempotency-Key`; no remaining queued write lacks one | Client rollout / Phase 4 | Closed by the offline queue replay and its tests; auth and the streaming companion remain deliberately uncached |
| L-24 | Scheduled backups have no off-host retention proof | Encrypted files are uploaded to S3 when configured, but no lifecycle/retention rule or quarterly restore has been exercised | Phase 3 / P0-11 | Set bucket lifecycle retention and run a timed restore into staging from the uploaded object |
| L-26 | Retention periods and media erasure are not legally settled | 🟡 Account deletion removes the patient's avatar first — an S3 `DELETE` when a bucket is configured, plus the local file — and reports `media.erased`. A failed erase is queued in `mediaErasures` and retried with backoff. Retention periods still default to 3,650 inactive days and await counsel | Phase 4 remaining | Erasure closed by `deleteObject` in `s3-media.mjs`, the HTTP deletion test and `media-erasure-queue.test.mjs`; legal sign-off on per-data-class periods and bucket lifecycle remains external |

### 3.3 Still-open production findings (from the audit plan)

| ID | Finding | Target phase | Notes |
| --- | --- | --- | --- |
| P0-06 | Whole-store rewrite, single writer, 5 s loss window | Phase 2 | ✅ Per-document writes, field-level `$set`/`$unset`, optimistic `__rev` guards and a three-way same-field policy are implemented. Atlas store tests cover two writers, terminal-status precedence, balance deltas, consent-array merges and deletion races; two local API processes propagate grant/revoke changes through change streams. |
| P0-09 | Media on ephemeral disk | Phase 2 | 🟡 S3-compatible adapter and private-bucket proxy are tested with a fake transport. The free route is documented: Backblaze B2 (10 GB, no card), configured through the existing `S3_*` variables. A real bucket upload is still external. |
| P0-11 | No dependable backups | Phase 2 remaining | 🟡 Encryption, scheduler and restore CLI are verified locally; Atlas M10+ PITR and a timed off-host restore drill remain external. |
| P0-12 | No CI/CD gate | Phase 3 | 🟡 `.github/workflows/ci.yml` now runs backend tests with Mongo, all-module syntax checks, Flutter analyze/test, provider `tsc`, Docker build, and a container boot/sign-in/logout probe. Staging smoke tooling exists. The workflow has not run on GitHub yet; staging deployment, branch protection and remote promotion are still missing. |
| P0-16 | No export, deletion or retention | Phase 4 | 🟡 Export, deletion with legal hold, retention sweep and hash-chained audit are implemented and tested over HTTP, and the patient app now exposes export and deletion at `Profile → Data & privacy`. Remaining: legal retention periods (L-26); avatar erasure is implemented. |
| P0-17 | AI not clinically governed | Phase 4 | 🟡 FR/EN eval set and prompt-injection containment tests added (`ai-eval.mjs`, `ai-eval.test.mjs`); per-patient daily message and USD cost ceilings enforced (`AI_DAILY_COST_LIMIT_USD`, `ai-cost.test.mjs`); the tool allowlist is five read-only record tools. DPA and clinical sign-off remain external. |
| P1-01 | Auth and consent scan all memory | Phase 2 remaining | ✅ Username index is a shared module (`username-index.mjs`) and is benchmarked at 10k/100k/1M wallets: p95 lookup 0.8/0.9/1.5 µs, rebuild 13.5 ms/152.8 ms/3.6 s, heap 19/79/461 MB. Clinician-roster and consent indexes were already invalidated on writes/change streams. |
| P1-02 | Full-wallet responses | Phase 2 | ✅ `GET /v1/wallet/summary` plus opt-in cursor pages (50 default, 200 max) on refills and thread messages. |
| P1-03 | No HTTP caching/ETags | Phase 4 | ✅ Wallet snapshots and static files revalidate with ETag/304; the production web build fingerprints the entrypoint URL (`?v=<content hash>`) so it is served `immutable`; PHI stays `no-store`. |
| P1-05 | Consent/audit/notification can partially fail | Phase 2 | ✅ `flushAtomic()` runs the whole pending batch inside one Mongo session with snapshot read concern and majority write concern. The manual reminder route, the reminder sweep and the appointment sweep commit the care-link update, thread message, audit line and outbox rows together; a failed batch rolls all of them back (live Atlas failure-injection test). Delivery itself remains at-least-once by design. |
| P1-06 | Notifications block the request | Phase 2 | 🟡 Live reminders enqueue and return; OTP delivery stays synchronous because sign-in needs the code. |
| P1-07 | Offline queue only covers consent | Phase 4 | ✅ Profile, messages, appointments and appointment negotiation queue with idempotency keys and pending state; consent behaviour is unchanged. |
| P1-08 | Live SMS/email never verified | Phase 3 | Controlled test send, callbacks, delivery alert |
| P1-09 | FHIR-lite ignores consent scope | Phase 4 | ✅ Every FHIR export is scoped by grant role and declared scope, with per-resource HTTP tests; see section 3c. |
| P1-10 | No push or appointment reminders | Phase 4 | 🟡 Backend stores push tokens and reminder preferences, schedules one reminder per approved visit about 24 h ahead, defers quiet hours, falls back to SMS and renders FR/EN templates. The patient app registers and removes Firebase tokens; the doctor portal manages doctor reminder stages. A real Firebase/APNs project, the FCM/APNs gateway (`PUSH_GATEWAY_URL`) and on-device delivery remain external — see `docs/push-setup.md`. |
| P1-11 | Payments are simulated | Phase 4 | ✅ The payment sheet says plainly that payments are simulated: the ledger updates, no card is charged and no money moves. A real provider (webhooks, ledger reconciliation) is still not integrated and is not claimed. |
| P1-12 | No staging or load evidence | Phase 3 | 🟡 Synthetic seeder, k6 500/1,000-VU scenario and staging smoke script exist; neither has been run against staging. |
| P1-13 | No DPIA, DPAs or breach runbook | Phase 4 (legal) | Named owner, processor agreements, 72 h notification procedure, staff training |
| P1-14 | 5,281-line monolith | ✅ `server.mjs` is now a 2,016-line HTTP/startup shell (configuration, store bootstrap, middleware, timers and process lifecycle). `routes.mjs` holds the 3,850-line route table behind an explicit dependency object. Domain modules: `identity.mjs`, `authentication.mjs`, `messaging.mjs`, `care.mjs`, `scheduling.mjs`, `companion.mjs`, `patient-records.mjs`, `audit.mjs`, `consent.mjs`, `media.mjs`, `notifications.mjs`, `billing.mjs` and `fhir.mjs`; `demo-records.mjs` holds the opt-in seed fixture. No route behaviour changed and the full backend suite passes (335 tests: 331 pass, 0 fail, 4 Mongo-gated skips). | Phase 5 | Closed; auth, records, consent, messaging, companion, scheduling, notifications, media and audit are separate modules. |
| P2-01 | Google Fonts fetched at runtime | ✅ Manrope and Fraunces TTFs (weights 400–800) ship under `assets/fonts`; `GoogleFonts.config.allowRuntimeFetching = false` makes a missing weight a build error instead of a network request. The loading shell also uses the bundled faces. | Phase 5 | Closed; `flutter analyze` and `flutter build web` pass. |
| P2-02 | PWA/service worker disabled | ✅ `web/sw.js` uses a content-hash cache name stamped from the whole web shell (`main.dart.js`, `flutter_bootstrap.js`, `boot.js`, `index.html`), caches the shell and hashed assets, never caches `/v1`, `/health`, `/media`, `/fhir` or `/provider`, and offers an explicit Reload banner instead of activating a new worker under a running app. `scripts/stamp-pwa.mjs` is wired into Docker, Netlify and local builds. | Phase 5 | Closed by the worker, `boot.js` registration and build-stamp checks. |
| P2-03 | No API contract | ✅ `backend/openapi.mjs` is served at `GET /openapi.json` (OpenAPI 3.1) and covers health, auth, wallet, consent, care, billing, records, provider, admin and FHIR paths; `openapi.test.mjs` validates operations and security declarations. Typed client generation remains a follow-up, not a contract gap. | Phase 5 | Closed by the served contract and contract tests. |
| P2-05 | No dependency automation | Phase 5 | ✅ `.github/dependabot.yml` opens grouped weekly npm (backend, provider), pub (patient) and GitHub Actions updates. CI audits production dependencies at `--audit-level=high` and publishes a CycloneDX SBOM for the backend. Node stays on the CI/Docker major version (22). |
| P2-06 | JSON fallback trap | Phase 0/1 (partly) | ✅ `config.mjs` fails closed when production has no `MONGODB_URI` (`config.test.mjs`: "missing MONGODB_URI fails closed"); the JSON store remains the explicit local-dev path only. |

## 5. Rules for closing a row

1. The fix must have a test or a recorded manual check with the exact command.
2. A skipped environment test stays ⛔ or ⬜, never ✅.
3. Update this table in the same change as the fix.
4. Never close a security row by weakening an assertion or suppressing an error.
