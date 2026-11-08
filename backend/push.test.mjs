import test from "node:test";
import assert from "node:assert/strict";
import { createPushSender } from "./push.mjs";

test("push is reported unconfigured instead of pretending to deliver", async () => {
  const sender = createPushSender();
  assert.equal(sender.configured, false);
  const result = await sender.sendPush({ token: "device-1", title: "t", body: "b" });
  assert.equal(result.ok, false);
  assert.match(result.error, /PUSH_GATEWAY_URL/);
});

test("sendPush posts the token, title and data with the gateway bearer", async () => {
  const calls = [];
  const sender = createPushSender({
    gatewayUrl: "https://push.example.test/send",
    authToken: "gateway-secret",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 202 };
    },
  });
  const result = await sender.sendPush({
    token: "device-abc",
    title: "Visit reminder",
    body: "Hello Amina",
    data: { appointmentId: "appt-1" },
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, "https://push.example.test/send");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer gateway-secret");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    token: "device-abc",
    title: "Visit reminder",
    body: "Hello Amina",
    data: { appointmentId: "appt-1" },
  });
});

test("a rejected gateway response becomes a retryable error", async () => {
  const sender = createPushSender({
    gatewayUrl: "https://push.example.test/send",
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  const result = await sender.sendPush({ token: "device-abc", title: "t", body: "b" });
  assert.equal(result.ok, false);
  assert.match(result.error, /503/);

  const offline = createPushSender({
    gatewayUrl: "https://push.example.test/send",
    fetchImpl: async () => {
      throw new Error("connect ECONNREFUSED");
    },
  });
  const failed = await offline.sendPush({ token: "device-abc", title: "t", body: "b" });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /ECONNREFUSED/);
});
