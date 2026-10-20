/**
 * Lab-order rules for the doctor workspace.
 *
 * The laboratory role posts a *result* with a patient share code (`POST /v1/labs`).
 * This module covers the other half of the loop: the doctor *ordering* a test
 * from the panel, and closing that order once it is done or abandoned.
 *
 * Pure functions only — persistence lives in `server.mjs` (same split as
 * `availability.mjs` / `otp-guards.mjs`).
 */

export const LAB_PRIORITIES = ["routine", "urgent"];
export const LAB_ORDER_STATUSES = ["pending", "completed", "cancelled"];

export const LAB_ORDER_LIMITS = {
  test: 80,
  testMin: 2,
  reason: 240,
};

function text(value, max) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
}

/**
 * Validate a new lab order.
 * @returns {{ok: true, value: {test: string, reason: string, priority: string}}
 *   | {ok: false, status: number, error: string}}
 */
export function normalizeLabOrder(body) {
  const raw = body && typeof body === "object" ? body : {};
  const test = text(raw.test ?? raw.title, LAB_ORDER_LIMITS.test);
  const reason = text(raw.reason, LAB_ORDER_LIMITS.reason);
  const priority = text(raw.priority, 16).toLowerCase() || "routine";

  if (test.length < LAB_ORDER_LIMITS.testMin) {
    return { ok: false, status: 400, error: "Name the test you are ordering." };
  }
  if (String(raw.reason ?? "").trim().length > LAB_ORDER_LIMITS.reason) {
    return { ok: false, status: 400, error: `Reason must be under ${LAB_ORDER_LIMITS.reason} characters.` };
  }
  if (!LAB_PRIORITIES.includes(priority)) {
    return { ok: false, status: 400, error: "Priority must be routine or urgent." };
  }
  return { ok: true, value: { test, reason, priority } };
}

/**
 * The status a doctor may close an order to. Only terminal states are allowed,
 * so a closed order can never be re-opened by a typo.
 * @returns {"completed" | "cancelled" | null}
 */
export function closeStatus(value) {
  const wanted = String(value ?? "").trim().toLowerCase();
  if (wanted === "completed" || wanted === "cancelled") return wanted;
  return null;
}

/** Orders left to do: used for the "open orders" counter and the UI filter. */
export function isOpenOrder(order) {
  return Boolean(order) && order.status === "pending";
}

/** Newest first, pending on top, then by creation time. */
export function sortLabOrders(list) {
  const rank = (order) => (isOpenOrder(order) ? 0 : 1);
  return (Array.isArray(list) ? list.filter(Boolean) : []).sort(
    (a, b) =>
      rank(a) - rank(b) ||
      String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  );
}
