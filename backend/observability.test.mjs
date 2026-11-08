import test from "node:test";
import assert from "node:assert/strict";
import {
  createObservability,
  routeLabel,
  summarizeDurations,
} from "./observability.mjs";

test("routeLabel removes query strings and redacts dynamic identifiers", () => {
  assert.equal(routeLabel("/v1/wallet/summary?phone=677900323"), "/v1/wallet/summary");
  assert.equal(routeLabel("/v1/clinicians/clin-nkomo"), "/v1/clinicians/:id");
  assert.equal(
    routeLabel("/v1/messages/threads/677900323-clin-nkomo?limit=20"),
    "/v1/messages/threads/:id",
  );
  assert.equal(routeLabel("/v1/consents/ABC12345"), "/v1/consents/:id");
  assert.equal(routeLabel("/media/avatars/patient/677900323.jpg"), "/media/:key");
  assert.equal(routeLabel("/provider/assets/index-abc123.js"), "/provider/:asset");
  assert.equal(routeLabel("/unknown/amina%40example.com"), "/unknown/:id");
  assert.equal(routeLabel("/health/ready"), "/health/ready");
});

test("a request records counters, latency and one PHI-free JSON line", () => {
  const lines = [];
  const metrics = { loginFailures: 0 };
  const observability = createObservability({
    service: "samba-health-api",
    metrics,
    enabled: true,
    slowMs: 500,
    maxSamples: 4,
    logLine: (line) => lines.push(line),
    now: () => Date.parse("2026-11-08T12:00:00.000Z"),
  });

  observability.record({
    requestId: "req-1",
    method: "get",
    path: "/v1/wallet/summary?token=super-secret",
    status: 200,
    durationMs: 12.34,
  });
  observability.record({
    requestId: "req-2",
    method: "POST",
    path: "/v1/auth/patient",
    status: 500,
    durationMs: 510,
  });
  observability.record({
    requestId: "req-3",
    method: "GET",
    path: "/v1/wallet",
    status: 404,
    durationMs: 8,
  });
  observability.record({
    requestId: "req-4",
    method: "GET",
    path: "/v1/wallet",
    status: 200,
    durationMs: 700,
  });

  assert.equal(lines.length, 4);
  const first = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(first).sort(), [
    "durationMs",
    "event",
    "level",
    "method",
    "requestId",
    "route",
    "service",
    "status",
    "time",
  ]);
  assert.equal(first.route, "/v1/wallet/summary");
  assert.equal(first.durationMs, 12.3);
  assert.equal(first.method, "GET");
  assert.equal(first.level, "info");
  assert.equal(first.time, "2026-11-08T12:00:00.000Z");
  assert.equal(lines.join("\n").includes("super-secret"), false);

  assert.equal(metrics.loginFailures, 0, "unrelated counters are preserved");
  assert.equal(metrics.requests, 4);
  assert.equal(metrics.responses5xx, 1);
  assert.equal(metrics.responses4xx, 1);
  assert.equal(metrics.slowRequests, 2);
  assert.equal(metrics.byStatus["200"], 2);
  assert.equal(metrics.byRoute["/v1/wallet"], 2);
  assert.equal(metrics.maxDurationMs, 700);

  const snapshot = observability.snapshot();
  assert.equal(snapshot.latency.samples, 4);
  assert.equal(snapshot.latency.p95Ms, 700);
  assert.equal(snapshot.totalDurationMs, 1230.3);
});

test("the recent sample is bounded and logging can be disabled", () => {
  const observability = createObservability({
    enabled: false,
    maxSamples: 3,
    logLine: () => {
      throw new Error("logLine must not run when logging is disabled");
    },
  });
  for (const durationMs of [10, 20, 30, 40, 50]) {
    observability.record({
      requestId: "r",
      method: "GET",
      path: "/health",
      status: 200,
      durationMs,
    });
  }
  const snapshot = observability.snapshot();
  assert.equal(snapshot.requests, 5);
  assert.equal(snapshot.latency.samples, 3);
  assert.equal(snapshot.latency.p50Ms, 40);
  assert.equal(snapshot.latency.p95Ms, 50);
  assert.equal(summarizeDurations([]).p95Ms, null);
});
