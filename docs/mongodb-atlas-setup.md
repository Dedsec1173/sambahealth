# Connecting Samba Health to MongoDB Atlas

**Workstream:** WS-2 (cache-first store migration) · **Code:** `backend/store.mjs`, `backend/server.mjs` · **Migrator:** `scripts/migrate-store-to-mongo.mjs`

> **The one rule that matters:** the API picks its storage from a single env var.
>
> | `MONGODB_URI` | Behaviour |
> | --- | --- |
> | **set** | Hydrate once from Atlas at boot, then debounced dirty-collection sync. |
> | **unset / empty** | Use the local JSON file at `STORE_PATH`. No cloud, no driver needed. |
>
> Everything else is the same code path — that is the whole point of the cache-first design.

---

## Part 1 — Create the Atlas cluster (do this first, once)

1. Sign in at <https://cloud.mongodb.com> and create a project (e.g. `samba-health`).
2. **Create a cluster.** Start with **M0 (free)** for dev/staging. See
   [Part 5](#part-5--production-hardening) before putting real patient data on M0.
3. **Create a database user** (Database Access → Add New Database User):
   - Authentication: **Password** (SCRAM).
   - Username: e.g. `samba-api`. Password: generate a long random one and store it in your
     password manager — Atlas shows it only once.
   - Built-in role: **`readWrite` on the specific database** (e.g. `samba`), *not* `atlasAdmin`
     and *not* `readWriteAnyDatabase`. Least privilege matters for patient data.
4. **Allow network access** (Network Access → Add IP Address):
   - **Railway is what needs access, not your laptop.** Railway's egress IP is not stable on all
     plans — check your Railway service's egress IP (or add a static egress proxy) and allowlist
     exactly that.
   - **Local development:** add your own IP, or temporarily `0.0.0.0/0`.
   - ⚠️ `0.0.0.0/0` means *the whole internet may attempt to log in*, protected only by the
     password. Use it only for a throwaway test cluster, and remove it before production.
5. **Copy the connection string** (Connect → Drivers → Node.js). It looks like:
   `mongodb+srv://samba-api:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
   - URL-encode special characters in the password (`@` → `%40`, `#` → `%23`, …).
   - The driver appends the database name from `MONGODB_DB`, so you can leave it off the path.

---

## Part 2 — Run it locally against Atlas

```bash
cd backend

# Requires the driver (already a dependency — run this once after cloning)
npm install

export MONGODB_URI="mongodb+srv://samba-api:<password>@cluster0.xxxxx.mongodb.net/"
export MONGODB_DB="samba"
export SEED_DEMO=false

node server.mjs
```

A correct boot prints:

```
[store] MONGODB_URI detected — using MongoDB (database "samba").
[store] Connected to MongoDB database "samba".
Samba Health API on http://0.0.0.0:8080
Store: MongoDB (database samba)
Config: env=production demoClinicians=false seedDemo=false notify=live requireVerified=true ai=off
Wallets: 0
```

**How to tell it actually worked** (this is the unambiguous check):

```bash
curl -s http://localhost:8080/health
# {"ok":true,"service":"samba-health-api"}          (public liveness, no internals)

HEALTH_TOKEN=... curl -s -H "Authorization: Bearer $HEALTH_TOKEN" \
  http://localhost:8080/health/details
# {"ok":true,...,"store":{"mode":"mongo","db":"samba","connected":true,"pendingWrites":false,"lastError":null},...}
```

- `mode: "mongo"` → Atlas. `mode: "json"` → the URI was empty or not visible to the process.
- `connected: true` → the ping succeeded.
- `lastError: null` → the last sync succeeded. A non-null value means writes are being retried.

Diagnostics are only returned when `HEALTH_TOKEN` is set and sent as a Bearer token; without it,
`/health/details` is a 404. The public `/health` never exposes the store, counts or AI config. The URL
is **never** logged (it contains the password) — only the database name is.

> **Production guard (Phase 0):** with `NODE_ENV=production` the API now refuses to boot unless
> `MONGODB_URI` is set, `PIN_PEPPER` is unique and at least 32 characters, `DEMO_CLINICIANS=false`,
> `SEED_DEMO=false`, `NOTIFY_MODE=live` with at least one SMS/email provider, `AUTH_OTP_ECHO=false`
> and `REQUIRE_VERIFIED=true`. It also refuses the JSON fallback instead of silently writing to disk.

---

## Part 3 — Import an existing `store.json`

`store.json` is no longer tracked by git (it is gitignored, see `backend/store.json`), so the file
on your machine is the only copy — the script only reads it.

```bash
# Preview the counts, write nothing
MONGODB_URI="mongodb+srv://..." node scripts/migrate-store-to-mongo.mjs --dry-run

# Do it
MONGODB_URI="mongodb+srv://..." node scripts/migrate-store-to-mongo.mjs

# Different file / database
node scripts/migrate-store-to-mongo.mjs --uri "..." --db samba --store backend/store.json
```

- **Idempotent** — documents are replaced by `_id`, never duplicated. Safe to re-run.
- It creates the indexes as part of the run.
- **Back up before the first cutover:** run `cd backend && npm run backup -- ../backups/pre-cutover.json`
  (or `cp backend/store.json backend/store.json.backup-$(date +%s)` while still on JSON). Encrypt the
  file and keep it until the API has served one full release on Atlas. It is your rollback.

### What ends up in Atlas

| Collection | Contents | `_id` |
| --- | --- | --- |
| `wallets` | patient wallets (incl. `auth.verification` and the hashed PIN; no plaintext token) | phone |
| `clinicians` | providers (hashed PIN; no plaintext token) | username |
| `sessions` | hashed bearer sessions with expiry | session `id` |
| `idempotency` | 24 h replay records for `Idempotency-Key` requests | SHA-256 key |
| `careLinks` | consent links | link `id` |
| `messages` | patient ↔ clinician threads | message `id` |
| `appointments` | bookings & negotiation | appointment `id` |
| `refillRequests` | pharmacy refills | request `id` |
| `labOrders` | clinician lab orders | order `id` |
| `referrals` | clinician referrals | referral `id` |
| `companionThreads` | AI companion threads | patient phone |
| `otps` | active codes + reset tickets | `audience:account:purpose` |
| `otpSends` | per-destination send-rate state | destination |
| `billing` | one nested document (accounts/payments/preferences) | `"billing"` |

### Indexes created on every boot

| Index | Purpose |
| --- | --- |
| `wallets.wallet_phone_unique` | unique + sparse on `auth.phone` |
| `wallets.wallet_username` | sparse username lookup |
| `wallets.wallet_consent_share_code`, `wallets.wallet_consent_expiry` | consent code/expiry scans |
| `clinicians.clinician_token` | legacy token lookup (sparse) |
| `sessions.session_token_hash` | unique hashed token lookup |
| `sessions.session_ttl` | TTL on `expiresAt` |
| `sessions.session_account` | revoke-all per account |
| **`otps.otp_ttl`** | **TTL on `expiresAt`** — expired codes delete themselves |
| **`idempotency.idempotency_ttl`** | **TTL on `expiresAt`** — replay records expire after 24 h |
| `appointments.appointment_patient_clinician`, `appointment_clinician_status_when`, `appointment_patient_when` | schedule and roster queries |
| `careLinks.carelink_patient`, `carelink_clinician`, `carelink_patient_status`, `carelink_clinician_status` | consent lookups |
| `messages.message_thread`, `message_patient_clinician`, `message_clinician` | thread and inbox queries |
| `refillRequests.refill_patient_requested`, `refill_clinician_status` | refill queues |
| `labOrders.laborder_clinician_status`, `laborder_patient` | lab worklists |
| `referrals.referral_target_status`, `referral_source`, `referral_patient` | referral inbox |

Verify from `mongosh`:

```js
use samba
db.getCollectionNames()
db.otps.getIndexes()            // expect otp_ttl with expireAfterSeconds: 0
db.wallets.getIndexes()
db.wallets.countDocuments()
```

---

## Part 4 — Deploy to Railway (production)

1. **Service → Variables** — add:

   | Variable | Value | Notes |
   | --- | --- | --- |
   | `MONGODB_URI` | `mongodb+srv://...` | Use a Railway **secret**, not a plain variable. |
   | `MONGODB_DB` | `samba` | |
   | `PIN_PEPPER` | long random secret | Unchanged from WS-1. |
   | `SEED_DEMO` | `false` | Must stay `false` in production. |
   | `NOTIFY_MODE`, `BREVO_*`, `TWILIO_*` | per `docs/sms-email-setup.md` | |
   | `STORE_SYNC_DEBOUNCE_MS` | `250` | Default is fine. |
   | `STORE_MAX_FLUSH_INTERVAL_MS` | `5000` | Max unsynced staleness. Lower = safer, more writes. |

2. **Add Railway's egress IP to Atlas Network Access** (see Step 4 in Part 1).
3. **Remove the `/data` volume** from the service. With Atlas in use it is dead weight; the JSON
   fallback path is never taken. (Keeping it is harmless but misleading.)
4. **Run the migration once** against the production database before the first deploy, or let the
   app start empty and register accounts fresh.
5. **Deploy, then check `GET /health/details` on the public URL** (with `HEALTH_TOKEN`) — `mode: "mongo"`, `connected: true`.
6. Register a throwaway patient, sign in, and confirm the wallet count rises in `mongosh`. Delete
   the throwaway afterwards.

### Two-instance status (do not assume it is safe yet)

> **The write path is now per-document, and MongoDB change streams propagate remote documents.**

The mutation tracker marks only the changed wallet/message/consent, so a flush upserts or deletes
those `_id`s instead of rewriting the whole collection. A booted instance starts a change stream and
applies remote documents without re-marking them dirty. Sessions, consent share codes, usernames and
the clinician roster are reindexed when a remote document arrives.

That is the code path required for two writers, but **a live two-instance run has not been possible
on this machine**. Until it passes against a replica set/Atlas, keep one Railway instance. Known
remaining limits: two writers can still race on the same document (last writer wins), the outbox is
at-least-once, and change streams require a replica set. Verify with:

```bash
MONGODB_TEST_URI="mongodb+srv://..." node scripts/verify-live/two-instance.mjs
```

---

## Part 5 — Production hardening

These are the WS-2 limitations, ordered by risk. Each one is a real, open item — none of them are
already handled by the WS-2 change.

### 5.1 Scale only after the live two-instance check

**Problem:** every instance still hydrates the whole dataset at boot. Writes are now per entity and
change streams propagate them, but same-document concurrency is last-writer-wins and no distributed
lock serialises two writers.
**Fix:** run the two-instance script against a scratch replica set first. At this size, keeping one
instance remains the cheapest correct choice; autoscaling requires the remaining concurrency work.

### 5.2 Change streams need a replica set

**Problem:** a standalone `mongod` does not support `db.watch()`. The API logs a warning and continues
with local writes, which means two instances would not see each other.
**Fix:** use Atlas or a replica set, confirm the change-stream start line at boot, and run the
`two-instance.mjs` check. Do not treat a standalone dev database as evidence of multi-instance safety.

### 5.3 Signal-independent durability (already partially done)

**Problem:** a debounced write is in memory until it is flushed. On Linux, `SIGTERM`/`SIGINT` flush
correctly (Railway sends `SIGTERM` on redeploy). On **Windows the handler never runs** — Windows
cannot deliver `SIGTERM`, so the process is killed without flushing.
**Already mitigated:** writes are forced out within `STORE_MAX_FLUSH_INTERVAL_MS` (default 5 s)
regardless of any signal.
**Fix for production:** keep `STORE_MAX_FLUSH_INTERVAL_MS` at or below your tolerance for lost
writes (5 s is fine); add a Railway **healthcheck** on `/health` (liveness) or `/health/ready`, and
inspect `pendingWrites: false` via `/health/details` in a steady state. For a stricter guarantee, write synchronously on money/PHI-critical mutations.

### 5.4 Auth persistence hardening (WS-2 folded work, NOT done)

The plan folds these in because the store swap touches auth persistence anyway. They are **not**
implemented yet:

| Item | Problem | Fix |
| --- | --- | --- |
| **I1** | PINs are `sha256(pepper:pin)` — unsalted and fast. | `scrypt` (in `node:crypto`) with a per-user salt; rehash on next successful login so no one is locked out. |
| **I2** | Tokens are plaintext UUIDs, stored unhashed, never expire, no revocation. | Store `sha256(token)` + `expiresAt`; rotate on login; add `logout` and `logout-all`. |
| **I3** | `Access-Control-Allow-Origin: *` on every route. | Env-driven origin whitelist (Railway + Netlify domains). |

### 5.5 Git history still contains patient data (do this before production)

**Problem:** `store.json` is untracked now, but it is **still in past commits**. Anyone with repo
access can read old PINs and PHI.
**Fix:**
```bash
# after coordinating with everyone who has a clone
git filter-repo --path backend/store.json --invert-paths
```
Then **force-push** and have every collaborator re-clone. **Rotate every PIN that ever touched a
committed `store.json`** — treat them all as burned. This is destructive and needs team
coordination; it was deliberately left out of the WS-2 commit.

### 5.6 Atlas tier, backups and monitoring

- **M0 (free)** is shared, 512 MB, no automated backups. Fine for dev/staging. For real patient
  data use **M10+**, which gives dedicated resources and **Cloud Backup / point-in-time recovery**.
- Enable **Atlas alerts** for connections, disk, and slow queries.
- Record the retention policy for PHI in Atlas.
- `billing` is stored as a **single document**. A wallet with thousands of payments could approach
  the 16 MB document limit — split `billing.accounts` / `billing.payments` into their own
  collections before that becomes real.

### 5.7 Network access must stay tight

Remove any `0.0.0.0/0` rule before production. Allowlist Railway's egress IP (or route egress
through a static IP / NAT gateway) and your operators' IPs. Enable **VPC peering / PrivateLink** if
you want the traffic off the public internet entirely.

### 5.8 Secrets

`MONGODB_URI` contains the database password. Keep it in Railway service secrets and in your local
shell export — **never** in code, never in a committed `.env` (`.gitignore` already covers `.env*`).
Rotate the Atlas database user password on staff changes. The URI is deliberately never logged.

### 5.9 CI and image verification (not done here)

The Dockerfile now runs `npm ci --omit=dev` and ships `backend/store.mjs`, but **the image was never
built in the WS-2 environment** (no Docker available) and there is no CI. Before trusting production:
```bash
docker build -t samba-health .
docker run --rm -e MONGODB_URI="..." -e MONGODB_DB=samba -p 8080:8080 samba-health
curl -s localhost:8080/health   # expect {"ok":true,"service":"samba-health-api"}
curl -s -H "Authorization: Bearer $HEALTH_TOKEN" localhost:8080/health/details  # expect mode:"mongo"
```
Then add a GitHub Actions job that builds the image and runs `npm test` in `backend/`.

### 5.10 Verify against real Atlas (not done here)

WS-2 was verified against a local `mongod` 8.2 — hydrate, persist, delete propagation, a live TTL
purge, the migration run twice, and boot-refusal on an unreachable host. **Not** verified: the SRV
handshake (`mongodb+srv://`), Atlas network access, and M0 limits. Do Part 2 and Part 4 on a
throwaway cluster before go-live.

---

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `/health/details` shows `mode: "json"` | `MONGODB_URI` is empty or not set for that process. Check the Railway variable name and restart. |
| Boot fails with `Could not connect to MongoDB` and exit code 1 | Atlas unreachable, wrong password, or the IP is not allowlisted. This is intentional — the API refuses to start rather than serve an empty store over live data. |
| `MongoServerSelectionError` on boot | Network Access / egress IP. Add the Railway egress IP in Atlas. |
| Boot fails: `mongodb driver could not be loaded` | `MONGODB_URI` is set but the driver is missing. Run `npm install` in `backend/` (Docker does `npm ci`). |
| `lastError` non-null in `/health/details` | The last sync failed; the change stays dirty and retries on the next write. Check Atlas connectivity and the logs for the message. |
| Wallets reset to 0 after deploy | Wrong `MONGODB_DB`, or a fresh database. Confirm the DB name and that the migration targeted it. |
| Data looks stale by a few seconds | Expected — writes are debounced. Tune `STORE_SYNC_DEBOUNCE_MS` / `STORE_MAX_FLUSH_INTERVAL_MS`. |

---

## Reference — env vars

| Variable | Default | Meaning |
| --- | --- | --- |
| `MONGODB_URI` | *(unset)* | Atlas connection string. **Unset = JSON file mode.** |
| `MONGODB_DB` | `samba` | Database name. |
| `STORE_SYNC_DEBOUNCE_MS` | `250` | Coalesce bursty writes into one round-trip. |
| `STORE_MAX_FLUSH_INTERVAL_MS` | `5000` | Hard cap on how stale an unsynced change may get. |
| `STORE_PATH` | `backend/store.json` | JSON fallback path (also where the migrator reads from). |
| `SEED_DEMO` | `false` | Must stay `false` in production. |
