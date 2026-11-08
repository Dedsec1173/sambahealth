export const SESSION_TOUCH_MS = 5 * 60 * 1000;
export const SESSION_TOUCH_PERSIST_MS = 60 * 60 * 1000;

/**
 * Coarse session activity touch (L-12).
 *
 * `lastUsedAt` stays fresh in memory without turning every read into a write.
 * Persisting it at most once per session per hour means a restart can lose up to
 * an hour of activity precision, which is the documented trade-off; before this
 * the value was never persisted after login at all.
 *
 * Returns true when the caller's persistence hook ran.
 */
export function touchSession(session, now = Date.now(), persist = () => {}) {
  if (!session) return false;
  const lastUsed = new Date(session.lastUsedAt || session.createdAt || 0).getTime();
  if (now - lastUsed <= SESSION_TOUCH_MS) return false;
  session.lastUsedAt = new Date(now).toISOString();

  const persisted = new Date(
    session.lastUsedPersistedAt || session.createdAt || 0,
  ).getTime();
  if (now - persisted <= SESSION_TOUCH_PERSIST_MS) return false;

  session.lastUsedPersistedAt = session.lastUsedAt;
  persist();
  return true;
}
