import test from "node:test";
import assert from "node:assert/strict";

import {
  decodeCursor,
  encodeCursor,
  paginateItems,
  parsePageRequest,
} from "./pagination.mjs";

test("cursor round-trips and invalid cursors return null", () => {
  assert.deepEqual(decodeCursor(encodeCursor({ id: "abc" })), { id: "abc" });
  assert.equal(decodeCursor("not-a-cursor"), null);
  assert.equal(decodeCursor(""), null);
});

test("pages stop before the cursor id and expose the next cursor", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const first = paginateItems(rows, { limit: 1 });
  assert.deepEqual(first.items, [{ id: "a" }]);
  assert.equal(first.nextCursor, encodeCursor({ id: "a" }));
  const second = paginateItems(rows, { limit: 1, cursor: first.nextCursor });
  assert.deepEqual(second.items, [{ id: "b" }]);
  const third = paginateItems(rows, { limit: 1, cursor: second.nextCursor });
  assert.deepEqual(third.items, [{ id: "c" }]);
  assert.equal(third.nextCursor, null);
});

test("an inserted row before the cursor does not duplicate a page", () => {
  const first = paginateItems([{ id: "a" }, { id: "b" }], { limit: 1 });
  const changed = [{ id: "new" }, { id: "a" }, { id: "b" }];
  const second = paginateItems(changed, { limit: 1, cursor: first.nextCursor });
  assert.deepEqual(second.items, [{ id: "b" }]);
});

test("limits are capped and malformed limits use the default", () => {
  assert.equal(paginateItems([], { limit: 10000 }).limit, 200);
  assert.equal(paginateItems([], { limit: "nope" }).limit, 50);
  assert.equal(paginateItems([], { limit: 0 }).limit, 50);
});

test("parsePageRequest only paginates when the caller asks", () => {
  assert.equal(parsePageRequest(new URL("http://x/v1/refills")).requested, false);
  assert.equal(parsePageRequest(new URL("http://x/v1/refills?limit=2")).requested, true);
  assert.equal(parsePageRequest(new URL("http://x/v1/refills?cursor=abc")).requested, true);
});
