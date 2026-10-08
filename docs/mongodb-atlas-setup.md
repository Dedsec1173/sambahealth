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
SEED_DEMO=false
Wallets: 0
```

**How to tell it actually worked** (this is the unambiguous check):

```bash
curl -s http://localhost:8080/health
# {"ok":true,...,"store":{"mode":"mongo","db":"samba","connected":true,"pendingWrites":false,"lastError":null},...}
```

- `mode: "mongo"` → Atlas. `mode: "json"` → the URI was empty or not visible to the process.
- `connected: true` → the ping succeeded.
- `lastError: null` → the last sync succeeded. A non-null value means writes are being retried.

The URL is **never** logged (it contains the password) — only the database name is.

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
- **Back up before the first cutover:** `cp backend/store.json backend/store.json.backup-$(date +%s)`.
  Keep that copy until the API has served one full release on Atlas. It is your rollback.

### What ends up in Atlas

| Collection | Contents | `_id` |
| --- | --- | --- |
| `wallets` | patient wallets (incl. `auth.verification`, hashed PIN, token) | phone |
| `clinicians` | providers | username |
| `careLinks` | consent links | link `id` |
| `messages` | patient ↔ clinician threads | message `id` |
| `appointments` | bookings & negotiation | appointment `id` |
| `refillRequests` | pharmacy refills | request `id` |
| `otps` | active codes + reset tickets | `audience:account:purpose` |
| `otpSends` | per-destination send-rate state | destination |
| `billing` | one nested document (accounts/payments/preferences) | `"billing"` |

### Indexes created on every boot

| Index | Purpose |
| --- | --- |
| `wallets.wallet_phone_unique` | unique + sparse on `auth.phone` |
| `wallets.wallet_token` | token lookup (sparse) |
| `clinicians.clinician_token` | token lookup (sparse) |
| **`otps.otp_ttl`** | **TTL on `expiresAt`** — expired codes delete themselves |
| `appointments.appointment_patient_clinician` | schedule queries |
| `careLinks.carelink_patient`, `careLinks.carelink_clinician` | consent lookups |
| `messages.message_thread` | thread listing |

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
5. **Deploy, then check `GET /health` on the public URL** — `mode: "mongo"`, `connected: true`.
6. Register a throwaway patient, sign in, and confirm the wallet count rises in `mongosh`. Delete
   the throwaway afterwards.

### The one production invariant you must not break

> **Run exactly ONE API instance.**

The store is an in-memory cache with a whole-store sync. Two instances would each hold their own
copy and overwrite each other's collections (last-writer-wins per `_id`) — silent data loss. This is
fine on a single Railway service, and it is why the design is "cache-first" rather than a rewrite.
**Do not enable horizontal scaling.** See [Part 5](#part-5--production-hardening) for what has to
change before you ever do.

---

## Part 5 — Production hardening

These are the WS-2 limitations, ordered by risk. Each one is a real, open item — none of them are
already handled by the WS-2 change.

### 5.1 Do not scale past one instance (highest risk)

**Problem:** every instance hydrates the whole dataset and writes back whole collections.
**Fix:** either (a) keep a single instance — cheapest and correct at this size; or (b) convert the
mutation paths to targeted Mongo updates (`updateOne`/`findOneAndUpdate` per entity) instead of
whole-collection sync, and add a shared coordination primitive (e.g. an outbox or change stream)
before adding replicas. Do not "just" raise the replica count.

### 5.2 Multi-instance-safe write path (if you need scale)

**Problem:** the flush is a full-collection diff per collection; safe for one writer only.
**Fix:** split `persist()` into per-entity writes. That is the WS-2 follow-up that unlocks scaling.

### 5.3 Signal-independent durability (already partially done)

**Problem:** a debounced write is in memory until it is flushed. On Linux, `SIGTERM`/`SIGINT` flush
correctly (Railway sends `SIGTERM` on redeploy). On **Windows the handler never runs** — Windows
cannot deliver `SIGTERM`, so the process is killed without flushing.
**Already mitigated:** writes are forced out within `STORE_MAX_FLUSH_INTERVAL_MS` (default 5 s)
regardless of any signal.
**Fix for production:** keep `STORE_MAX_FLUSH_INTERVAL_MS` at or below your tolerance for lost
writes (5 s is fine); add a Railway **healthcheck** on `/health` and confirm `pendingWrites: false`
in a steady state. For a stricter guarantee, write synchronously on money/PHI-critical mutations.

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
curl -s localhost:8080/health   # expect mode:"mongo"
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
| `/health` shows `mode: "json"` | `MONGODB_URI` is empty or not set for that process. Check the Railway variable name and restart. |
| Boot fails with `Could not connect to MongoDB` and exit code 1 | Atlas unreachable, wrong password, or the IP is not allowlisted. This is intentional — the API refuses to start rather than serve an empty store over live data. |
| `MongoServerSelectionError` on boot | Network Access / egress IP. Add the Railway egress IP in Atlas. |
| Boot fails: `mongodb driver could not be loaded` | `MONGODB_URI` is set but the driver is missing. Run `npm install` in `backend/` (Docker does `npm ci`). |
| `lastError` non-null in `/health` | The last sync failed; the change stays dirty and retries on the next write. Check Atlas connectivity and the logs for the message. |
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
