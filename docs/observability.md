# Observability and Phase 3 proof

**Updated:** 2026-11-08
**Status:** Structured request logs, latency/error metrics and staging proof
tooling are implemented locally. The CI workflow and the staged load test have
not run yet on GitHub or against a deployed staging environment.

## Structured request logs (P2-04)

Every completed request emits one JSON line to stdout:

```json
{
  "time": "2026-11-08T12:34:56.789Z",
  "level": "info",
  "service": "samba-health-api",
  "event": "http_request",
  "requestId": "7c6a...",
  "method": "GET",
  "route": "/v1/wallet/summary",
  "status": 200,
  "durationMs": 42.1
}
```

The same ID is returned in the `X-Request-Id` response header, so a patient
report can be matched to one log line without recording who the patient is.

What is deliberately absent from the log line: query string, headers, bearer
tokens, request/response bodies, phone numbers, emails, names, message text,
AI prompts and IP addresses. Dynamic path segments are replaced with `:id` or
`:code` before logging, including consent codes, clinician IDs, message thread
IDs, media keys and provider assets.

Set `REQUEST_LOG=false` to turn request lines off (metrics keep working).
`SLOW_REQUEST_MS` controls the `warn` threshold (default `1000`). A 5xx is always
logged at `error`.

## Metrics

`GET /health/details` remains gated by `HEALTH_TOKEN` and now includes:

| Field | Meaning |
| --- | --- |
| `requests` | Finished requests since boot |
| `responses4xx` / `responses5xx` | Error counts |
| `slowRequests` | 5xx or duration above `SLOW_REQUEST_MS` |
| `byStatus` | Counts keyed by HTTP status |
| `byRoute` | Counts keyed by the redacted route label |
| `latency.samples` | Size of the bounded recent-duration window (max 2,048) |
| `latency.p50Ms` / `p95Ms` / `p99Ms` / `maxMs` | Recent request latency, in ms |
| `totalDurationMs` / `maxDurationMs` | Cumulative and worst recent duration |

The latency percentiles are over the **recent** bounded window, not a lifetime
histogram. They are useful for an incident snapshot; the k6 summary is the
authoritative load evidence.

## Minimum alert set

No external alert route is configured in this repository yet. When a log drain
or uptime provider is connected, alert on:

1. `/health/ready` failing for 2 consecutive probes.
2. 5xx rate above 1% over 5 minutes.
3. p95 above 500 ms over 5 minutes, or p99 above 1,500 ms.
4. `loginLockouts` increasing faster than the normal background rate.
5. Any outbox row in `dead` state, or repeated outbox drain errors.
6. A failed scheduled backup or failed S3 backup upload.
7. Process exit from `uncaughtException`/`unhandledRejection` (the process exits
   non-zero; the uptime check is the pager).

Do not put PHI in alert labels or annotations. Use `requestId`, route, status,
duration and aggregate counts.

## Staging smoke after deploy

```bash
SMOKE_BASE_URL=https://staging.example.com \
SMOKE_PATIENT_PHONE=... SMOKE_PATIENT_PIN=... \
SMOKE_PROVIDER_USERNAME=... SMOKE_PROVIDER_PIN=... \
node scripts/verify-live/staging-smoke.mjs
```

The smoke test checks liveness, readiness, that diagnostics are not public, then
signs in, reads the patient wallet summary and revokes the session. It also
reuses the revoked token to assert it now returns `401`. It creates no clinical
records and prints no credentials.

## Load proof

The 500-user and 2× peak scenario, seeding instructions and thresholds are in
[`scripts/load/README.md`](../scripts/load/README.md). A load run is not evidence
until the k6 summary, backend `/health/details` snapshot and run date are attached
to the result.

## CI expectations

`.github/workflows/ci.yml` runs backend tests with a MongoDB service, every
backend module through `node --check`, Flutter analyze/tests, provider `tsc`, and
a Docker build followed by a container boot, clinician sign-in and logout probe.
This file records the intent; the workflow itself has not yet run on GitHub.
