/**
 * Unit tests for the lab-order rules (`lab-orders.mjs`).
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  LAB_ORDER_LIMITS,
  closeStatus,
  isOpenOrder,
  normalizeLabOrder,
  sortLabOrders,
} from "./lab-orders.mjs";

test("normalizeLabOrder trims the test name and defaults to routine priority", () => {
  const result = normalizeLabOrder({ test: "  Renal   panel ", reason: " Monitor creatinine " });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    test: "Renal panel",
    reason: "Monitor creatinine",
    priority: "routine",
  });
});

test("normalizeLabOrder accepts the `title` alias used by the lab upload form", () => {
  const result = normalizeLabOrder({ title: "Full blood count" });
  assert.equal(result.ok, true);
  assert.equal(result.value.test, "Full blood count");
});

test("normalizeLabOrder rejects a missing test and an unknown priority", () => {
  assert.equal(normalizeLabOrder({}).status, 400);
  assert.equal(normalizeLabOrder({ test: " " }).status, 400);
  assert.equal(normalizeLabOrder({ test: "HbA1c", priority: "whenever" }).status, 400);
});

test("normalizeLabOrder enforces the reason limit", () => {
  const reason = "x".repeat(LAB_ORDER_LIMITS.reason + 1);
  const result = normalizeLabOrder({ test: "HbA1c", reason });
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
});

test("normalizeLabOrder tolerates a missing or non-object body", () => {
  for (const body of [undefined, null, [], "text"]) {
    assert.equal(normalizeLabOrder(body).ok, false);
  }
});

test("closeStatus only accepts terminal states", () => {
  assert.equal(closeStatus("completed"), "completed");
  assert.equal(closeStatus(" Cancelled "), "cancelled");
  assert.equal(closeStatus("pending"), null);
  assert.equal(closeStatus("delete"), null);
  assert.equal(closeStatus(undefined), null);
});

test("sortLabOrders puts pending first, then newest", () => {
  const orders = [
    { id: "old-done", status: "completed", createdAt: "2026-10-01" },
    { id: "new-open", status: "pending", createdAt: "2026-10-02" },
    { id: "older-open", status: "pending", createdAt: "2026-09-30" },
    { id: "new-done", status: "completed", createdAt: "2026-10-05" },
  ];
  assert.deepEqual(
    sortLabOrders(orders).map((item) => item.id),
    ["new-open", "older-open", "new-done", "old-done"],
  );
  assert.deepEqual(sortLabOrders(null), []);
});

test("isOpenOrder is true only for a pending order", () => {
  assert.equal(isOpenOrder({ status: "pending" }), true);
  assert.equal(isOpenOrder({ status: "completed" }), false);
  assert.equal(isOpenOrder(null), false);
});
