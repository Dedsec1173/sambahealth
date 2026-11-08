import test from "node:test";
import assert from "node:assert/strict";
import {
  hashOtpCode,
  hashPin,
  hashPinSync,
  hashSessionToken,
  isLegacyPinHash,
  legacyHashPin,
  newSessionToken,
  verifyPin,
} from "./auth.mjs";

const PEPPER = "test-pepper-that-is-at-least-32-characters-long";

test("a new PIN hash is salted scrypt, never the legacy SHA-256 format", () => {
  const stored = hashPinSync("123456", PEPPER);
  assert.match(stored, /^scrypt\$1\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(isLegacyPinHash(stored), false);
  assert.notEqual(stored, legacyHashPin("123456", PEPPER));
});

test("the same PIN hashes differently every time", () => {
  assert.notEqual(hashPinSync("123456", PEPPER), hashPinSync("123456", PEPPER));
});

test("scrypt verification accepts the right PIN and rejects the wrong one", async () => {
  const stored = await hashPin("654321", PEPPER);
  assert.deepEqual(await verifyPin("654321", stored, PEPPER), {
    ok: true,
    needsRehash: false,
    legacy: false,
  });
  assert.equal((await verifyPin("654322", stored, PEPPER)).ok, false);
});

test("a different pepper cannot open the same PIN", async () => {
  const stored = await hashPin("654321", PEPPER);
  assert.equal((await verifyPin("654321", `${PEPPER}-other`, PEPPER)).ok, false);
});

test("legacy SHA-256 hashes still verify once and ask for a rehash", async () => {
  const stored = legacyHashPin("123456", PEPPER);
  assert.equal(isLegacyPinHash(stored), true);
  const result = await verifyPin("123456", stored, PEPPER);
  assert.equal(result.ok, true);
  assert.equal(result.legacy, true);
  assert.equal(result.needsRehash, true);
});

test("malformed or missing stored hashes fail closed without throwing", async () => {
  for (const stored of ["", null, "not-a-hash", "scrypt$1$bad", "a".repeat(64) + "x"]) {
    const result = await verifyPin("123456", stored, PEPPER);
    assert.equal(result.ok, false);
  }
});

test("session tokens have 256 bits of entropy and only their hash is comparable", () => {
  const token = newSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, newSessionToken());
  assert.match(hashSessionToken(token), /^[a-f0-9]{64}$/);
  assert.equal(hashSessionToken(token), hashSessionToken(token));
  assert.notEqual(hashSessionToken(token), hashSessionToken(newSessionToken()));
});

test("OTP code hashes are keyed, deterministic and case-trimmed", () => {
  assert.equal(hashOtpCode(" 123456 ", PEPPER), hashOtpCode("123456", PEPPER));
  assert.notEqual(hashOtpCode("123456", PEPPER), hashOtpCode("123456", `${PEPPER}-x`));
});
