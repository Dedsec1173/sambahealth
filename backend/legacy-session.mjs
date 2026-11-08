/** Prefix keeps legacy-derived ids from ever colliding with a random UUID. */
const LEGACY_ID_PREFIX = "legacy_";

/**
 * Session id derived from the token hash (L-17).
 *
 * Two instances booting at the same time against the same store both try to
 * adopt the same plaintext token. A random id would make them upsert two
 * documents with the same `tokenHash`, which the unique index rejects. A
 * deterministic id makes both writes target the same document, so adoption is
 * idempotent at the database level.
 */
export function legacySessionId(tokenHash) {
  const hash = String(tokenHash || "");
  if (!hash) throw new Error("legacySessionId requires a token hash");
  return `${LEGACY_ID_PREFIX}${hash.slice(0, 32)}`;
}

export function buildLegacySession({ tokenHash, audience, accountId, now = Date.now(), ttlMs }) {
  const createdAt = new Date(now).toISOString();
  return {
    id: legacySessionId(tokenHash),
    audience,
    accountId,
    tokenHash,
    createdAt,
    expiresAt: new Date(now + ttlMs).toISOString(),
    lastUsedAt: createdAt,
    revokedAt: null,
  };
}
