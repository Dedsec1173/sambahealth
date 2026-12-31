/**
 * HTTP hardening helpers (Phase 1 / P0-04, P0-05, P0-14).
 *
 * Kept pure so they can be unit-tested without booting the API.
 */

const DEFAULT_DEV_ORIGINS = [
  "http://localhost:5173", // provider portal (vite dev)
  "http://127.0.0.1:5173",
  "http://localhost:5174", // patient web (`npm run patient:web`)
  "http://127.0.0.1:5174",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
];

/** Parse a comma-separated allowlist. Production defaults to same-origin only. */
export function parseAllowedOrigins(value, { production = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return new Set(production ? [] : DEFAULT_DEV_ORIGINS);
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export function requestOrigin(req) {
  return String(req?.headers?.origin || "").trim();
}

export function isOriginAllowed(req, allowedOrigins) {
  const origin = requestOrigin(req);
  if (!origin) return true; // native apps and same-origin server calls send no Origin
  if (allowedOrigins.has(origin)) return true;
  return isSameOrigin(origin, req);
}

/**
 * True when the Origin is this deployment's own host. Browsers attach an
 * Origin header to same-origin CORS-mode requests — `<script type="module"
 * crossorigin>`, dynamically imported engine modules and `crossorigin` font
 * fetches — so rejecting them breaks the very app the API serves. `Host` is
 * used rather than `X-Forwarded-Host` because the latter is client-settable
 * when no proxy overwrites it.
 */
function isSameOrigin(origin, req) {
  const host = String(req?.headers?.host || "").trim().toLowerCase();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/**
 * Exact-origin CORS. No wildcard, ever. `Vary: Origin` is always sent so a
 * shared cache cannot serve one origin's response to another.
 */
export function corsHeaders(req, allowedOrigins) {
  const origin = requestOrigin(req);
  const headers = { Vary: "Origin" };
  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Request-Id";
    headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

/**
 * Headers applied to every response. CSP allows inline/eval because the Flutter
 * web build needs them; it still blocks external scripts, frames and objects.
 * HSTS is only meaningful over HTTPS and is emitted in production.
 */
export function securityHeaders({ production = false, html = false } = {}) {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    // Cross-origin requests reveal only the origin (required by the OSM tile policy);
    // paths and query strings are never sent to other sites.
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
  if (html) {
    headers["Content-Security-Policy"] = [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      // Map cards load OpenStreetMap tiles directly; no other external image is allowed.
      "img-src 'self' data: blob: https://tile.openstreetmap.org",
      "font-src 'self' data:",
      "connect-src 'self' blob: https://tile.openstreetmap.org https://nominatim.openstreetmap.org",
      "worker-src 'self' blob:",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
  }
  if (production) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

/**
 * Client IP for throttling. Only trust `X-Forwarded-For` when the deployment
 * explicitly says it sits behind a proxy; otherwise a client can spoof it.
 */
export function clientIp(req, trustProxy = false) {
  if (trustProxy) {
    const forwarded = String(req?.headers?.["x-forwarded-for"] || "")
      .split(",")[0]
      .trim();
    if (forwarded) return forwarded.replace(/:\d+$/, "");
  }
  return String(
    req?.socket?.remoteAddress || req?.connection?.remoteAddress || "unknown",
  ).replace(/^::ffff:/, "");
}

export function bodyLimitError(limitBytes) {
  const error = new Error(`Request body is too large (limit ${limitBytes} bytes).`);
  error.statusCode = 413;
  error.publicMessage = `Request body is too large. The limit is ${Math.round(
    limitBytes / 1024,
  )} KB.`;
  return error;
}

export function badJsonError() {
  const error = new Error("Invalid JSON body.");
  error.statusCode = 400;
  error.publicMessage = "Send valid JSON in the request body.";
  return error;
}

/** True when the request advertises gzip support. */
export function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req?.headers?.["accept-encoding"] || ""));
}

export function isTextContentType(type) {
  return /^(text\/|application\/(json|javascript|xml)|image\/svg\+xml)/i.test(
    String(type || ""),
  );
}
