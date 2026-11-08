import test from "node:test";
import assert from "node:assert/strict";

import { createS3Client, loadS3Config, s3Configured } from "./s3-media.mjs";

const config = {
  bucket: "samba-media",
  region: "auto",
  endpoint: "https://account.r2.cloudflarestorage.com",
  accessKeyId: "AKID",
  secretAccessKey: "SECRET",
  publicBaseUrl: "https://cdn.example.test",
  forcePathStyle: true,
};

test("S3 is inert until every credential is present", () => {
  assert.equal(s3Configured(loadS3Config({})), false);
  assert.equal(s3Configured({ bucket: "b", region: "r" }), false);
  assert.equal(s3Configured(config), true);
});

test("putObject signs a path-style request and sends the body", async () => {
  let captured;
  const client = createS3Client({
    config,
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200 };
    },
  });
  const result = await client.putObject({
    key: "avatars/patient/677.webp",
    body: Buffer.from("image"),
    contentType: "image/webp",
  });
  assert.equal(result.ok, true);
  assert.equal(
    captured.url,
    "https://account.r2.cloudflarestorage.com/samba-media/avatars/patient/677.webp",
  );
  assert.equal(captured.init.method, "PUT");
  assert.match(captured.init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID\//);
  assert.equal(captured.init.headers["content-type"], "image/webp");
  assert.equal(captured.init.headers["x-amz-content-sha256"].length, 64);
});

test("publicUrl is only produced when a CDN base is configured", () => {
  const client = createS3Client({ config });
  assert.equal(
    client.publicUrl("avatars/patient/677.webp"),
    "https://cdn.example.test/avatars/patient/677.webp",
  );
  assert.equal(
    createS3Client({ config: { ...config, publicBaseUrl: "" } }).publicUrl("x"),
    "",
  );
});

test("deleteObject signs a DELETE and treats a missing object as erased", async () => {
  const calls = [];
  const client = createS3Client({
    config,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1 ? { ok: true, status: 204 } : { ok: false, status: 404 };
    },
  });

  const first = await client.deleteObject("avatars/patient/677.webp");
  assert.equal(first.ok, true);
  assert.equal(calls[0].url, "https://account.r2.cloudflarestorage.com/samba-media/avatars/patient/677.webp");
  assert.equal(calls[0].init.method, "DELETE");
  assert.match(calls[0].init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID\//);

  const missing = await client.deleteObject("avatars/patient/677.webp");
  assert.equal(missing.ok, true, "a missing object is already erased");

  const unconfigured = await createS3Client({ config: { ...config, bucket: "" } }).deleteObject("x");
  assert.equal(unconfigured.ok, false);
  assert.match(unconfigured.error, /not configured/);
});

test("getObject returns the provider response and never throws on a miss", async () => {
  const client = createS3Client({
    config,
    fetchImpl: async () => ({ ok: false, status: 404 }),
  });
  const result = await client.getObject("missing.webp");
  assert.equal(result.ok, false);
  assert.equal(result.status, 404);
});
