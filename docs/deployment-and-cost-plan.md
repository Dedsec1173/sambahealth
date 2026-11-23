# Samba Health — deployment & cost plan

What the free plan really costs you, what a paid production plan should buy, and the
architecture to switch on when the app passes ~1,000 users.

All prices are USD list prices checked on **23 November 2026** against
render.com/pricing, mongodb.com/pricing, brevo.com/pricing, cloudflare.com and
developers.cloudflare.com/r2/pricing. Re-check before you buy; they move.

---

## 1. Where the app runs today (free plan): $0/month

| Piece | What you have | The limit that will bite |
|---|---|---|
| API + patient app + provider panel | Render **Free** web instance, Frankfurt, one Docker image | Sleeps after 15 min idle; ~50 s cold start. 512 MB RAM shared |
| Database | MongoDB Atlas **M0** (Frankfurt) | 512 MB storage, **100 ops/sec**, **500 connections** |
| Email | Brevo **Free** | 300 emails/day, Brevo footer on every message |
| SMS | Brevo SMS (dormant until `BREVO_SMS_SENDER` is set) | Credits are paid per message: **$0.374/message to Cameroon** |
| Media (avatars, scans) | None — container filesystem | **Every deploy wipes uploaded images** |
| Redis | None | Signup/login throttles are per-process |
| Domain | `samba-health-bab6.onrender.com` | Not a domain you own |

**Verdict: fine as a pilot and a demo, not fine for a real patient record.** The two
hard blockers are the sleeping instance (a patient opening the app waits ~50 s) and the
missing media storage (avatars silently disappear). Put real data in only after at
least the media bucket and the paid instance exist.

Free-plan facts worth knowing before you rely on it: Render's free web services share a
750 instance-hour monthly budget per workspace, and free Atlas clusters are for
learning — no uptime SLA, no point-in-time restore.

---

## 2. Stage 1 — "paid pilot", one real clinic: ≈ **$53/month**

This is the smallest stack I would put a real patient in front of. Everything is a
one-line change in `render.yaml` plus dashboard settings.

| Item | Choice | Monthly | Why this size |
|---|---|---|---|
| Render web instance | **Standard** — 1 CPU, 2 GB | **$25.00** | Always on, no cold start; 2 GB fits the whole in-memory store with room to grow |
| Render workspace | **Hobby** | $0.00 | One instance, one seat — Pro only buys multi-instance/autoscaling |
| Redis | **Render Key Value 256 MB** | **$10.00** | Shared throttle + OTP cooldown across restarts and future instances |
| Database | **Atlas Flex** (5 GB, up to 500 ops/s) | **$8.00** | 5× the ops and 10× the storage of M0; $8 is the base band, capped at $30 |
| Email | **Brevo Starter** (5,000/month) | **$9.00** | Removes the 300/day ceiling and the Brevo footer |
| Media | **Cloudflare R2** (10 GB free) | $0.00 | Zero egress fees; avatars finally survive deploys |
| CDN / DNS / WAF | **Cloudflare Free** | $0.00 | Caches the Flutter bundle so Render bandwidth stays small |
| Domain | `.com` at Cloudflare Registrar (at cost) | ≈ **$0.93** | $11.17/year, no renewal markup |
| Uptime monitor | UptimeRobot / Better Stack free tier | $0.00 | Alert when `/health` fails |
| **Total** | | **≈ $53/mo (≈ $640/yr)** | before SMS credits and the AI key |

Notes:

- **Bandwidth.** The free workspace includes 5 GB/month, Pro 25 GB. A Flutter web first
  load is a few MB, so 5 GB is roughly 1,500–2,000 first loads — enough for one clinic,
  not enough for a launch. Cloudflare in front absorbs most of it (static assets are
  cached at the edge, R2 egress is free), and Render overage is $0.15/GB if it happens.
- **Cheaper variant if cash is tight:** Starter instance ($7) + Atlas M0 + Brevo Free +
  R2 + Cloudflare + domain ≈ **$8/month**. Everything except the sleeping instance and
  the database limits is solved. Not recommended once a real patient exists — M0 gives
  you no SLA, no restore, and 100 ops/sec.
- **Mailbox for `support@`** is separate from transactional email: Brevo sends, it does
  not receive. A cheap mailbox (Zoho Mail ~$1/user/mo, Google Workspace ~$7/user/mo —
  verify current prices) is enough for one shared address.
- **Turn on before real records:** Atlas continuous backup / point-in-time restore
  (add-on priced as a percentage of the cluster, available on dedicated tiers), and
  Render log retention. A medical record you cannot restore is a liability, not a backup.

### The line item that will actually surprise you: SMS

Infrastructure at this stage is ~$50/month. **SMS OTP is $0.374 per message to Cameroon.**
Two codes per user per month at 1,000 users is **≈ $748/month** — 14× the entire stack.

Order of operations:

1. Keep **email OTP as the default** for anyone with an email address (Brevo Starter
   gives 5,000/month, i.e. ~2,500 OTPs).
2. Spend SMS only where it is the only channel: patients with no email, or phone-number
   verification. Budget it as a per-message cost, not a flat plan.
3. Re-quote eSMS (and Africa's Talking) once volume passes a few hundred messages a
   month — the $100 one-off Cameroon sender registration only pays off above that, and
   Brevo's per-message rate is high by regional standards.

---

## 3. Stage 2 — past ~1,000 users: load balancer, 2–3 backends, Redis, CDN

Your sketch is the right shape. Two corrections before the diagram, because they change
what you buy:

**a) There is no PgBouncer for MongoDB.** PgBouncer exists because Postgres allocates a
process per connection. MongoDB's Node driver keeps its own pool per process, and Atlas
multiplexes everything behind `mongos` internally. What you actually control is the
**total connection count**:

```
3 instances × maxPoolSize 20 = 60 connections of Atlas M10's 1,500
```

So the "each backend has its own connection and that's bad" problem is solved by
capping the pool per instance (`maxPoolSize` in the connection string) and by the
batching the API already does on writes — not by adding a proxy. A pooler becomes
necessary if you ever move to Postgres/serverless functions; at that point add
PgBouncer or the provider's pooler.

**b) Horizontal scaling has a prerequisite in this codebase.** The API keeps the whole
MongoDB dataset in memory and stays coherent through a change stream per process, with a
per-process pending-write guard. Three instances therefore means three full copies and
cross-instance write races that the guard does not cover. For 1,000 users that is cheap
(a few tens of MB) and the change-stream echo makes it correct enough, but:

- Scale to **2 instances for availability** (zero-downtime deploys), not to 3+ for
  throughput, until the in-memory mirror is trimmed or moved behind Redis.
- The throttle I added is in-process too — 3 instances = 3× the intended limit. Redis
  fixes that, which is the first real job for it.

### Architecture

```
                    patients · clinicians · pharmacy
                                 │
                    ┌────────────▼─────────────┐
                    │  Cloudflare              │  DNS · TLS · WAF
                    │  CDN + cache rules       │  caches only static assets,
                    └────────────┬─────────────┘  never /v1 (patient data)
                                 │
                    ┌────────────▼─────────────┐
                    │  Render edge load        │  managed LB, no config:
                    │  balancer                │  round-robin + /health checks
                    └──┬──────────┬─────────┬──┘
             ┌─────────▼──┐  ┌────▼───────┐  ┌──▼─────────┐
             │  API #1    │  │  API #2    │  │  API #3    │  rolling deploys,
             │  Node      │  │  Node      │  │  Node      │  bearer tokens →
             │  pool 20   │  │  pool 20   │  │  pool 20   │  no sticky sessions
             └─────┬──────┘  └─────┬──────┘  └─────┬──────┘
                   │               │               │
        ┌──────────▼───────────────▼───────────────▼──────────┐
        │  Redis (Render Key Value)                          │
        │  signup throttle · OTP cooldown · login counters    │
        │  session cache · hot reads · reminder queue         │
        └──────────────────────────┬──────────────────────────┘
                                   │  60 pooled connections total
                    ┌──────────────▼─────────────┐
                    │  MongoDB Atlas M10         │  1,500 connections,
                    │  Frankfurt (eu-central-1)  │  replica set, change
                    │  10 GB · 2 GB RAM          │  streams, daily backups
                    └──────────────┬─────────────┘
                                   │
                    ┌──────────────▼─────────────┐
                    │  Cloudflare R2             │  avatars, scans,
                    │  (S3-compatible)           │  zero egress
                    └────────────────────────────┘
```

Same diagram as Mermaid, for a renderer that understands it:

```mermaid
flowchart TB
  C[Patients · clinicians · pharmacy] --> CF[Cloudflare<br/>DNS · TLS · WAF · CDN<br/>static assets only]
  CF --> LB[Render edge load balancer<br/>round-robin + /health]
  LB --> A1[API #1<br/>pool 20]
  LB --> A2[API #2<br/>pool 20]
  LB --> A3[API #3<br/>pool 20]
  A1 --> R[(Redis<br/>throttle · OTP cooldown<br/>session cache · hot reads)]
  A2 --> R
  A3 --> R
  A1 --> DB[(Atlas M10 Frankfurt<br/>1,500 conns · replica set<br/>change streams · backups)]
  A2 --> DB
  A3 --> DB
  A1 --> S[(Cloudflare R2<br/>media, no egress fee)]
  A2 --> S
  A3 --> S
```

### What each box buys you, and what it costs

| Box | Product | Price | Job |
|---|---|---|---|
| Load balancer | Render edge (built in) | $0 with 2+ instances | Spreads requests, drains an instance during deploys, removes a dead one from rotation via `/health` |
| 2–3 API instances | Render **Standard** $25 each | $50–75 | Handle concurrency; absorb a deploy with zero downtime |
| Multi-instance + autoscaling | Render **Pro workspace** | **$25** | Hobby has no horizontal autoscaling (Pro also adds HTTP/2 and private services); this is the switch that makes "2–3 backends" real |
| Redis | Render Key Value 256 MB | $10 | One shared truth for throttles and cooldowns; removes 3× limit drift |
| Database | Atlas **M10** | $56.94 | 1,500 connections, 10 GB, 2 GB RAM, dedicated CPU, daily snapshots |
| CDN | Cloudflare Free | $0 | Caches the app shell in Cameroon/Lagos/Paris; cuts Render bandwidth and latency |
| Media | R2 10 GB | $0 | Avatars and scans survive deploys |
| Email | Brevo Starter | $9 | 5,000 sends/month |
| Domain | Cloudflare Registrar | $0.93 | `.com` at cost ($11.17/yr); TLS handled by Cloudflare/Render. `.cm` is pricier and needs local paperwork — keep `.com` |
| Monitoring | Better Stack / UptimeRobot free | $0 | Alert on `/health` and 5xx rate |

### Cost at each population

| Users | Stack | Monthly |
|---|---|---|
| Pilot (1 clinic) | Standard ×1, Redis 256 MB, Atlas Flex, Brevo Starter, R2, Cloudflare, domain | **≈ $53** |
| **1,000** | Pro workspace $25 + Standard ×2 $50 + Redis $10 + Atlas M10 $56.94 + Brevo $9 + R2 ~$1 + domain | **≈ $152** |
| 1,000 with 3 instances | same, Standard ×3 + AWS/Azure egress buffer | **≈ $177** |
| 10,000 | Pro workspace $25 + Pro 2CPU/4GB ×3 $255 + Redis 1 GB $20 + Atlas M20 $146 + Brevo $17 + R2 ~$5 + domain | **≈ $468** |

SMS is excluded from every row on purpose — at $0.374/message it scales with *OTP
volume*, not with infrastructure, and can exceed the entire stack (see §2).

### Config changes that make Stage 2 work

These are the only code/config edits the architecture itself needs; nothing else in the
API changes.

```yaml
# render.yaml — the parts that differ from today
services:
  - type: web
    name: samba-health
    plan: standard          # was: free
    numInstances: 2         # rolling deploys + availability (needs Pro workspace)
    healthCheckPath: /health
    envVars:
      - key: REDIS_URL      # new: shared signup limits; unset = per-process
        sync: false
      - key: MONGODB_URI    # append pool sizing to the Atlas URI
        sync: false         # …mongodb.net/?retryWrites=true&maxPoolSize=20
```

Checklist in order, each step independently useful:

1. **Now:** custom domain + Cloudflare DNS/TLS, R2 bucket for media, Atlas Flex or M10,
   Render Standard instance. → app stops sleeping, images stop vanishing, no 100 ops/s wall.
2. **Before a second clinic:** Redis. Signup limits already share through
   `REDIS_URL` when it is set (`shared-signup-throttle.mjs`), and sign-in lockouts are
   already shared through MongoDB, so setting the variable is the whole change.
3. **At ~1,000 users:** Pro workspace + 2 instances, Atlas M10, `maxPoolSize=20`,
   Cloudflare cache rules that exclude `/v1/*` and anything with `Authorization`.
4. **Only after the in-memory store is trimmed:** 3+ instances and autoscaling.

### What not to buy yet

Kubernetes, a dedicated cloud load balancer, managed Postgres, a paid CDN/WAF plan,
Datadog, or a separate microservice per feature. None of them remove today's actual
bottleneck (one small VM, one shared database, media with nowhere to live), and every one
of them adds an operational surface you would maintain alone. Render + Atlas + Cloudflare
already give you TLS, DDoS protection, deploys and rollbacks at these prices.

---

## 4. Is Render still the right host?

Yes — for this app, at this size. It is not the cheapest per CPU-second, but it is the
cheapest in the currency you actually have: your own time.

| Host | Always-on 1 CPU / 2 GB | Managed Redis | 2–3 instances | Ops burden | Verdict |
|---|---|---|---|---|---|
| **Render** (current) | **$25** (Standard) | **$10** | Yes, Pro workspace $25 | Low — Dockerfile, blueprint, rollbacks, TLS | **Stay** |
| Railway | ≈ $40 at a full vCPU/2 GB (usage-billed; ~$21 for a light footprint) | Redis template on a volume (usage) | Yes, up to 5 replicas | Low–medium | Best alternative if Render pricing changes |
| Fly.io | $17.55 (shared-cpu-8x, 2 GB) | Upstash/Fly Redis from ~$0 | Manual machines + proxy | Medium | Cheapest managed-ish, more knobs |
| DigitalOcean App Platform | $25 (2 GB) | ≈ $15 | Yes | Low | Equivalent, no reason to migrate |
| Hetzner VPS | $4.90 (CX22, 2 GB) | self-hosted | DIY | High — you are the platform team | Cheapest, most work |

The deciding factors: the app already deploys from a `render.yaml` blueprint, the Docker
image builds Flutter web in one stage, Frankfurt is the closest cheap region to Cameroon,
and Redis, the web service and the deploy pipeline live in one dashboard. Moving to
Hetzner would save ~$45/month at pilot size and cost several evenings a year in TLS,
backups, patching and deploy plumbing — not a trade worth making before 10,000 users.

What would change the answer: sustained CPU above ~50% on one instance (Railway's
per-second billing gets cheaper), or a need for long-running workers and cron at volume
(Hetzner or Fly), or Render's bandwidth overage repeating month after month (Cloudflare
in front should prevent it).

## 5. Summary

| Stage | When | Monthly | The one thing it fixes |
|---|---|---|---|
| Free | today | $0 | nothing — pilot only |
| Minimum paid | before any real record | ≈ $8–18 | sleeping instance, lost media, 300 emails/day (the $8 skips Redis) |
| **Paid pilot** | **first real clinic** | **≈ $53** | always-on, restorable, real domain, real inbox |
| 1,000 users | after that | ≈ $152–177 | concurrency, shared throttles, 1,500 connections |
| 10,000 users | later | ≈ $468 | throughput and dedicated database capacity |

Year one, realistically: **~$640 of infrastructure + ~$11 domain + SMS credits**, with SMS
as the only line that can grow faster than the user base.
