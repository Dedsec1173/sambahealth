/**
 * Phase 3 / P2-04: structured request observability.
 *
 * Log lines contain only correlation and routing metadata: no headers, query
 * strings, bodies, tokens, phone numbers or record text. Dynamic path segments
 * are replaced with `:id` so a share code or patient identifier never reaches a
 * log drain through the URL.
 */

const MAX_ROUTE_LENGTH = 160;

const DYNAMIC_ROUTES = [
  [/^\/v1\/clinicians\/[^/]+$/, "/v1/clinicians/:id"],
  [/^\/v1\/messages\/threads\/.+$/, "/v1/messages/threads/:id"],
  [/^\/v1\/pharmacy\/.+$/, "/v1/pharmacy/:code"],
  [/^\/v1\/lab\/.+$/, "/v1/lab/:code"],
  [/^\/v1\/provider\/access\/[^/]+\/remind$/, "/v1/provider/access/:id/remind"],
  [/^\/v1\/provider\/lab-orders\/[^/]+\/close$/, "/v1/provider/lab-orders/:id/close"],
  [/^\/v1\/provider\/referrals\/[^/]+\/respond$/, "/v1/provider/referrals/:id/respond"],
  [/^\/media\/.+$/, "/media/:key"],
  [/^\/provider\/.+$/, "/provider/:asset"],
];

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function redactSegment(segment) {
  const value = safeDecode(segment);
  if (!value) return "";
  if (value.includes("@")) return ":id";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return ":id";
  }
  if (/^\d{5,}$/.test(value)) return ":id";
  if (/^[A-Z0-9]{8,}$/.test(value)) return ":id";
  if (value.length >= 24) return ":id";
  if (/\d/.test(value) && value.length >= 6) return ":id";
  return segment;
}

/** Stable, PHI-free route label for logs and metric keys. */
export function routeLabel(input) {
  const clean = String(input || "/").split("?")[0].split("#")[0] || "/";
  for (const [pattern, label] of DYNAMIC_ROUTES) {
    if (pattern.test(clean)) return label;
  }
  const label = clean
    .split("/")
    .map((segment, index) => (index === 0 ? "" : redactSegment(segment)))
    .join("/");
  return (label || "/").slice(0, MAX_ROUTE_LENGTH);
}

/** Nearest-rank percentiles over the bounded recent-duration sample. */
export function summarizeDurations(samples = []) {
  const sorted = samples
    .map(Number)
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  if (!sorted.length) {
    return { samples: 0, p50Ms: null, p95Ms: null, p99Ms: null, maxMs: null };
  }
  const percentile = (fraction) => {
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil(fraction * sorted.length) - 1),
    );
    return sorted[index];
  };
  return {
    samples: sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    maxMs: sorted[sorted.length - 1],
  };
}

/**
 * Mutates the supplied counters object so existing metric increments in
 * server.mjs keep working, while every finished request also records latency,
 * status, route and one JSON log line.
 */
export function createObservability({
  service = "samba-health-api",
  metrics = {},
  enabled = true,
  slowMs = 1000,
  maxSamples = 2048,
  logLine,
  now = () => Date.now(),
} = {}) {
  metrics.startedAt ??= new Date(now()).toISOString();
  metrics.requests ??= 0;
  metrics.responses4xx ??= 0;
  metrics.responses5xx ??= 0;
  metrics.slowRequests ??= 0;
  metrics.totalDurationMs ??= 0;
  metrics.maxDurationMs ??= 0;
  metrics.byStatus ??= {};
  metrics.byRoute ??= {};

  const samples = [];
  const sampleLimit = Math.max(1, Number(maxSamples) || 2048);
  const slowThreshold = Math.max(0, Number(slowMs) || 1000);
  const emit =
    typeof logLine === "function"
      ? logLine
      : (line) => process.stdout.write(`${line}\n`);

  return {
    metrics,

    record({ requestId, method, path, status, durationMs }) {
      const code = Number(status) || 0;
      const duration = Math.max(0, Math.round((Number(durationMs) || 0) * 10) / 10);
      const route = routeLabel(path);
      const slow = code >= 500 || duration >= slowThreshold;

      metrics.requests += 1;
      metrics.totalDurationMs = Math.round((metrics.totalDurationMs + duration) * 10) / 10;
      metrics.maxDurationMs = Math.max(metrics.maxDurationMs, duration);
      metrics.byStatus[String(code)] = (metrics.byStatus[String(code)] || 0) + 1;
      metrics.byRoute[route] = (metrics.byRoute[route] || 0) + 1;
      if (code >= 500) metrics.responses5xx += 1;
      else if (code >= 400) metrics.responses4xx += 1;
      if (slow) metrics.slowRequests += 1;

      samples.push(duration);
      if (samples.length > sampleLimit) samples.shift();

      const entry = {
        time: new Date(now()).toISOString(),
        level: code >= 500 ? "error" : slow ? "warn" : "info",
        service,
        event: "http_request",
        requestId: String(requestId || ""),
        method: String(method || "GET").toUpperCase().slice(0, 12),
        route,
        status: code,
        durationMs: duration,
      };
      if (enabled) emit(JSON.stringify(entry));
      return entry;
    },

    snapshot() {
      return { ...metrics, latency: summarizeDurations(samples) };
    },
  };
}
