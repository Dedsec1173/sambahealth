/**
 * Minimal S3-compatible media adapter (Phase 2 / P0-09).
 *
 * Works with AWS S3, Cloudflare R2, MinIO and other S3 API providers without
 * adding the AWS SDK. The adapter is only active when a bucket + key + region
 * are configured; otherwise the API keeps its existing local-disk fallback.
 */
import { createHash, createHmac } from "node:crypto";

export function loadS3Config(env = process.env) {
  return {
    bucket: String(env.S3_BUCKET || "").trim(),
    region: String(env.S3_REGION || "us-east-1").trim(),
    endpoint: String(env.S3_ENDPOINT || "").trim().replace(/\/+$/, ""),
    accessKeyId: String(env.S3_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: String(env.S3_SECRET_ACCESS_KEY || "").trim(),
    publicBaseUrl: String(env.S3_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, ""),
    forcePathStyle:
      env.S3_FORCE_PATH_STYLE == null
        ? Boolean(env.S3_ENDPOINT)
        : String(env.S3_FORCE_PATH_STYLE).toLowerCase() === "true",
  };
}

export function s3Configured(config) {
  return Boolean(config?.bucket && config?.region && config?.accessKeyId && config?.secretAccessKey);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key, value) {
  return createHmac("sha256", key).update(value).digest();
}

function encodePath(key) {
  return String(key || "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function objectUrl(config, key) {
  const encoded = encodePath(key);
  if (!config.endpoint) {
    return new URL(`https://${config.bucket}.s3.${config.region}.amazonaws.com/${encoded}`);
  }
  const base = new URL(config.endpoint);
  if (config.forcePathStyle) {
    base.pathname = `/${config.bucket}/${encoded}`;
  } else {
    base.hostname = `${config.bucket}.${base.hostname}`;
    base.pathname = `/${encoded}`;
  }
  return base;
}

function signedRequest({ config, method, key, body, contentType, now, fetchImpl }) {
  const url = objectUrl(config, key);
  const payload = body == null ? Buffer.alloc(0) : Buffer.from(body);
  const payloadHash = sha256(payload);
  const stamp = (now || new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = stamp.slice(0, 8);
  const headers = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": stamp,
  };
  if (contentType) headers["content-type"] = contentType;
  const signedHeaders = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaders
    .map((name) => `${name}:${String(headers[name]).trim()}\n`)
    .join("");
  const canonicalRequest = [
    method,
    url.pathname || "/",
    "",
    canonicalHeaders,
    signedHeaders.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonicalRequest)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, date), config.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  headers.authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`;
  return {
    url: url.toString(),
    init: { method, headers, body: method === "GET" || method === "HEAD" ? undefined : payload },
  };
}

export function createS3Client({ config = loadS3Config(), fetchImpl = globalThis.fetch } = {}) {
  const configured = s3Configured(config);
  return {
    configured,
    config,
    publicUrl(key) {
      return config.publicBaseUrl ? `${config.publicBaseUrl}/${encodePath(key)}` : "";
    },
    async putObject({ key, body, contentType = "application/octet-stream" }) {
      if (!configured) return { ok: false, status: 0, error: "S3 is not configured." };
      if (typeof fetchImpl !== "function") return { ok: false, status: 0, error: "fetch unavailable." };
      const signed = signedRequest({
        config,
        method: "PUT",
        key,
        body,
        contentType,
        fetchImpl,
      });
      const response = await fetchImpl(signed.url, signed.init);
      return {
        ok: response.ok,
        status: response.status,
        error: response.ok ? "" : `S3 upload failed (${response.status}).`,
      };
    },
    async getObject(key) {
      if (!configured) return { ok: false, status: 0, error: "S3 is not configured." };
      const signed = signedRequest({ config, method: "GET", key, fetchImpl });
      const response = await fetchImpl(signed.url, signed.init);
      return { ok: response.ok, status: response.status, response };
    },
    /** A missing object is already erased, so 404 counts as success. */
    async deleteObject(key) {
      if (!configured) return { ok: false, status: 0, error: "S3 is not configured." };
      if (typeof fetchImpl !== "function") return { ok: false, status: 0, error: "fetch unavailable." };
      const signed = signedRequest({ config, method: "DELETE", key, fetchImpl });
      const response = await fetchImpl(signed.url, signed.init);
      const ok = response.ok || response.status === 404;
      return {
        ok,
        status: response.status,
        error: ok ? "" : `S3 delete failed (${response.status}).`,
      };
    },
  };
}
