import test from "node:test";
import assert from "node:assert/strict";
import {
  badJsonError,
  bodyLimitError,
  clientIp,
  corsHeaders,
  isOriginAllowed,
  parseAllowedOrigins,
  securityHeaders,
} from "./http-hardening.mjs";

function req(headers = {}, socket = { remoteAddress: "127.0.0.1" }) {
  return { headers, socket };
}

test("development allows the ports the local dev scripts actually use", () => {
  const dev = parseAllowedOrigins("");
  for (const origin of [
    "http://localhost:5173", // provider portal
    "http://localhost:5174", // patient web
    "http://localhost:8080", // API itself
  ]) {
    assert.equal(isOriginAllowed(req({ origin }), dev), true, origin);
  }
  assert.equal(isOriginAllowed(req({ origin: "http://evil.example" }), dev), false);
});

test("production CORS is same-origin only unless an allowlist is set", () => {
  assert.equal(parseAllowedOrigins("", { production: true }).size, 0);
  const allowed = parseAllowedOrigins("https://app.samba.health, https://providers.samba.health", {
    production: true,
  });
  assert.equal(allowed.size, 2);
  assert.equal(isOriginAllowed(req({ origin: "https://app.samba.health" }), allowed), true);
  assert.equal(isOriginAllowed(req({ origin: "https://evil.example" }), allowed), false);
  assert.equal(isOriginAllowed(req({}), allowed), true); // native app / server-to-server
});

test("a same-origin request carrying an Origin is allowed under the production default", () => {
  // Empty production allowlist means "same-origin only", not "no origin".
  const none = parseAllowedOrigins("", { production: true });
  assert.equal(
    isOriginAllowed(req({ origin: "https://samba-health.onrender.com", host: "samba-health.onrender.com" }), none),
    true,
  );

  // A configured allowlist must not break the deployment's own host either.
  const external = parseAllowedOrigins("https://app.samba.health", { production: true });
  assert.equal(
    isOriginAllowed(
      req({ origin: "https://samba-health.onrender.com", host: "samba-health.onrender.com" }),
      external,
    ),
    true,
  );
});

test("a different origin is still rejected when the request host is known", () => {
  const none = parseAllowedOrigins("", { production: true });
  assert.equal(
    isOriginAllowed(req({ origin: "https://evil.example", host: "samba-health.onrender.com" }), none),
    false,
  );
  // A spoofed forwarding header must not grant access.
  assert.equal(
    isOriginAllowed(
      req({
        origin: "https://evil.example",
        host: "samba-health.onrender.com",
        "x-forwarded-host": "evil.example",
      }),
      none,
    ),
    false,
  );
  assert.equal(isOriginAllowed(req({ origin: "not a url", host: "samba-health.onrender.com" }), none), false);
});

test("CORS reflects an exact origin and never emits a wildcard", () => {
  const allowed = parseAllowedOrigins("https://app.samba.health", { production: true });
  const headers = corsHeaders(req({ origin: "https://app.samba.health" }), allowed);
  assert.equal(headers["Access-Control-Allow-Origin"], "https://app.samba.health");
  assert.equal(headers.Vary, "Origin");
  assert.equal(headers["Access-Control-Allow-Origin"].includes("*"), false);
});

test("a disallowed origin gets no allow-origin header", () => {
  const allowed = parseAllowedOrigins("https://app.samba.health", { production: true });
  const headers = corsHeaders(req({ origin: "https://evil.example" }), allowed);
  assert.equal(headers["Access-Control-Allow-Origin"], undefined);
  assert.equal(headers.Vary, "Origin");
});

test("security headers include HSTS in production and CSP only for HTML", () => {
  const plain = securityHeaders({ production: true });
  assert.equal(plain["X-Content-Type-Options"], "nosniff");
  assert.equal(plain["X-Frame-Options"], "DENY");
  assert.equal(plain["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(plain["Strict-Transport-Security"], /max-age=31536000/);
  assert.equal(plain["Content-Security-Policy"], undefined);

  const html = securityHeaders({ production: false, html: true });
  assert.match(html["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.doesNotMatch(html["Content-Security-Policy"], /'unsafe-eval'/);
  assert.doesNotMatch(html["Content-Security-Policy"], /script-src[^;]*'unsafe-inline'/);
  assert.match(html["Content-Security-Policy"], /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(html["Content-Security-Policy"], /img-src 'self' data: blob: https:\/\/tile\.openstreetmap\.org/);
  assert.match(html["Content-Security-Policy"], /connect-src 'self' blob: https:\/\/tile\.openstreetmap\.org/);
  assert.equal(html["Strict-Transport-Security"], undefined);
});

test("client IP ignores a spoofed X-Forwarded-For unless the proxy is trusted", () => {
  const request = req({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, { remoteAddress: "::ffff:10.0.0.2" });
  assert.equal(clientIp(request, false), "10.0.0.2");
  assert.equal(clientIp(request, true), "203.0.113.9");
});

test("body errors carry the right HTTP status", () => {
  assert.equal(bodyLimitError(1024).statusCode, 413);
  assert.match(bodyLimitError(1024).publicMessage, /1 KB/);
  assert.equal(badJsonError().statusCode, 400);
});
