/**
 * Push delivery adapter (Phase 4 / P1-10).
 *
 * The backend does not embed FCM/APNs credentials. It posts to a small push
 * gateway that owns the provider credentials, so the transport stays
 * replaceable. Without `PUSH_GATEWAY_URL` the sender reports a configuration
 * error and the outbox retries/dead-letters the row like any other failure.
 */

export function createPushSender({
  gatewayUrl = "",
  authToken = "",
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
} = {}) {
  const configured = Boolean(gatewayUrl);

  async function sendPush({ token, title, body, data = {} } = {}) {
    if (!configured) {
      return { ok: false, provider: "", error: "PUSH_GATEWAY_URL is not configured." };
    }
    if (!token) return { ok: false, provider: "gateway", error: "No push token." };
    if (typeof fetchImpl !== "function") {
      return { ok: false, provider: "gateway", error: "fetch is unavailable." };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(gatewayUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ token, title, body, data }),
        signal: controller.signal,
      });
      if (!response.ok) {
        return { ok: false, provider: "gateway", error: `Push gateway failed (${response.status}).` };
      }
      return { ok: true, provider: "gateway", error: "" };
    } catch (error) {
      const reason =
        error?.name === "AbortError"
          ? "Push gateway timed out."
          : error?.message || "Push gateway unreachable.";
      return { ok: false, provider: "gateway", error: reason };
    } finally {
      clearTimeout(timer);
    }
  }

  return { configured, sendPush };
}
