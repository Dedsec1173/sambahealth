# Load-test staging (P1-12)

This scenario proves the API under the audit target: **500 concurrent users**,
then **1,000 (2× peak)**. It is read-heavy and uses synthetic accounts only.

> Run it only against a scratch staging database. `seed-patients.mjs` creates
> wallets and writes bearer tokens to `scripts/load/work/patients.json`; that
> directory is gitignored. Never point it at production.

## 1. Seed synthetic patients

```bash
LOAD_BASE_URL=https://staging.example.com \
LOAD_COUNT=500 \
LOAD_CONCURRENCY=8 \
node scripts/load/seed-patients.mjs
```

Re-running is safe: an existing synthetic phone signs in instead of failing.
The output is `SEED_OK count=500 file=...`.

## 2. Run the 500-user target

Install k6 (https://k6.io/docs/get-started/installation/), then:

```bash
cd ehealth
BASE_URL=https://staging.example.com \
k6 run scripts/load/k6-500.js
```

The scenario ramps over 5 minutes, holds for 10 minutes, then ramps down. The
pass thresholds are:

- `http_req_failed < 1%`
- `http_req_duration p95 < 500 ms`
- `http_req_duration p99 < 1500 ms`
- checks pass at least 99% of the time

## 3. Run 2× peak

```bash
BASE_URL=https://staging.example.com \
PEAK_VUS=1000 \
HOLD=10m \
k6 run scripts/load/k6-500.js
```

Record the run date, k6 summary, backend `/health/details` snapshot, instance
size and Mongo tier with the result. These numbers are the evidence; a passing
unit suite is not load evidence.

## What is and is not covered

Covered: authenticated wallet summary (optimized projection), full wallet and
care-team reads, request correlation and response latency under ramp/soak.

Not covered yet: write-heavy consent/appointment traffic, scrypt login bursts,
provider portal traffic, external SMS/email/AI latency, Redis/queue saturation
and multi-instance failover. Add those only after this read path has a recorded
baseline.
