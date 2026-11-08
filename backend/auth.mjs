/**
 * Credential and session primitives (Phase 1 / P0-01, P0-03).
 *
 * PINs are hashed with scrypt and a per-user random salt:
 *   scrypt$1$<N>$<r>$<p>$<salt base64url>$<key base64url>
 *
 * The old format was `sha256(pepper:pin)` — 64 hex characters. It is still
 * accepted once, and `verifyPin()` reports `needsRehash` so the caller can
 * upgrade the stored hash on a successful sign-in.
 *
 * Session tokens are 32 random bytes (base64url). Only their SHA-256 hash is
 * persisted, so a database leak does not hand an attacker live sessions.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

export const PIN_HASH_VERSION = 1;
export const SCRYPT_N = 16384;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SCRYPT_KEY_BYTES = 32;
export const SCRYPT_SALT_BYTES = 16;
export const SESSION_TOKEN_BYTES = 32;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const LEGACY_HASH_RE = /^[a-f0-9]{64}$/i;

function pepperString(pepper) {
  return String(pepper ?? "");
}

/** The old, unsalted format. Kept only to verify and upgrade existing accounts. */
export function legacyHashPin(pin, pepper) {
  return createHash("sha256")
    .update(`${pepperString(pepper)}:${String(pin)}`)
    .digest("hex");
}

export function isLegacyPinHash(value) {
  return LEGACY_HASH_RE.test(String(value ?? ""));
}

function encodeScrypt(salt, key) {
  return [
    "scrypt",
    String(PIN_HASH_VERSION),
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export function hashPinSync(pin, pepper) {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const key = scryptSync(
    `${pepperString(pepper)}:${String(pin)}`,
    salt,
    SCRYPT_KEY_BYTES,
    { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
  );
  return encodeScrypt(salt, key);
}

export async function hashPin(pin, pepper) {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const key = await scryptAsync(
    `${pepperString(pepper)}:${String(pin)}`,
    salt,
    SCRYPT_KEY_BYTES,
    { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
  );
  return encodeScrypt(salt, key);
}

function parseScrypt(stored) {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt") return null;
  const version = Number(parts[1]);
  const N = Number(parts[2]);
  const r = Number(parts[3]);
  const p = Number(parts[4]);
  if (!Number.isInteger(version) || version !== PIN_HASH_VERSION) return null;
  if (![N, r, p].every((value) => Number.isInteger(value) && value > 0)) return null;
  // Refuse an absurd cost from a corrupted document rather than blocking on it.
  if (N > 1 << 20 || r > 32 || p > 16) return null;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[5], "base64url");
    expected = Buffer.from(parts[6], "base64url");
  } catch {
    return null;
  }
  if (salt.length < 8 || expected.length < 16) return null;
  return { version, N, r, p, salt, expected };
}

/**
 * Verify a PIN against either format. Never throws on malformed stored data.
 * `needsRehash` is true when a valid legacy hash (or older scrypt parameters)
 * should be replaced after this successful sign-in.
 */
export async function verifyPin(pin, stored, pepper) {
  const value = String(stored ?? "");
  if (!value) return { ok: false, needsRehash: false, legacy: false };

  if (isLegacyPinHash(value)) {
    const expected = Buffer.from(value, "hex");
    const actual = Buffer.from(legacyHashPin(pin, pepper), "hex");
    const ok =
      expected.length === actual.length && timingSafeEqual(expected, actual);
    return { ok, needsRehash: ok, legacy: true };
  }

  const parsed = parseScrypt(value);
  if (!parsed) return { ok: false, needsRehash: false, legacy: false };

  let actual;
  try {
    actual = await scryptAsync(
      `${pepperString(pepper)}:${String(pin)}`,
      parsed.salt,
      parsed.expected.length,
      {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: SCRYPT_MAXMEM,
      },
    );
  } catch {
    return { ok: false, needsRehash: false, legacy: false };
  }

  const ok =
    actual.length === parsed.expected.length &&
    timingSafeEqual(actual, parsed.expected);
  const needsRehash =
    ok &&
    (parsed.N !== SCRYPT_N ||
      parsed.r !== SCRYPT_R ||
      parsed.p !== SCRYPT_P ||
      parsed.version !== PIN_HASH_VERSION);
  return { ok, needsRehash, legacy: false };
}

/** Session tokens: 256 bits of entropy, URL-safe. */
export function newSessionToken() {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

/** What we persist for a session token. Never store the token itself. */
export function hashSessionToken(token) {
  return createHash("sha256").update(String(token ?? "")).digest("hex");
}

/** Short, non-reversible fingerprint for security logs. */
export function tokenFingerprint(token) {
  return hashSessionToken(token).slice(0, 12);
}

/**
 * OTP codes are short-lived and rate-limited, so they use a fast keyed hash
 * (HMAC) rather than scrypt. The pepper is the same server secret.
 */
export function hashOtpCode(code, pepper) {
  return createHmac("sha256", pepperString(pepper))
    .update(String(code ?? "").trim())
    .digest("hex");
}

