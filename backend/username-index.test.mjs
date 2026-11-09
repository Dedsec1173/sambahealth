import test from "node:test";
import assert from "node:assert/strict";

import { createUsernameIndex, usernameKey } from "./username-index.mjs";

test("usernames normalise case and surrounding whitespace", () => {
  assert.equal(usernameKey("  Amina.F "), "amina.f");
  assert.equal(usernameKey(null), "");
});

test("the index rebuilds from wallets and resolves case-insensitively", () => {
  const index = createUsernameIndex();
  index.rebuild({
    "+237677000001": { patient: { username: "Amina" } },
    "+237677000002": { patient: { username: "bruno" } },
  });

  assert.equal(index.size, 2);
  assert.equal(index.get("AMINA"), "+237677000001");
  assert.equal(index.get("  bruno  "), "+237677000002");
  assert.equal(index.get("unknown"), null);
  assert.equal(index.get(""), null);
});

test("a rebuild drops removed wallets instead of keeping stale entries", () => {
  const index = createUsernameIndex();
  index.rebuild({ a: { patient: { username: "one" } } });
  index.rebuild({ b: { patient: { username: "two" } } });

  assert.equal(index.get("one"), null);
  assert.equal(index.get("two"), "b");
});

test("a changed username replaces the previous entry", () => {
  const index = createUsernameIndex();
  index.set("amina", "wallet-1");
  index.set("Amina", "wallet-2");

  assert.equal(index.get("amina"), "wallet-2");
  assert.equal(index.size, 1);
});

test("clear empties the index", () => {
  const index = createUsernameIndex();
  index.set("amina", "wallet-1");
  index.clear();

  assert.equal(index.size, 0);
  assert.equal(index.get("amina"), null);
});
