/**
 * Username lookup index (Phase 2 / P1-01).
 *
 * The patient sign-in path used to scan every wallet to resolve a username.
 * This module owns the in-memory index so the server and the benchmark exercise
 * exactly the same structure.
 */

/** Same normalisation the server applies before comparing usernames. */
export function usernameKey(value) {
  return String(value || "").trim().toLowerCase();
}

/**
 * A Map from normalised username to the wallet's map key.
 * Rebuilds are O(n); lookups are O(1).
 */
export function createUsernameIndex() {
  const map = new Map();
  return {
    clear() {
      map.clear();
    },
    /** Add or replace one entry. Empty usernames are ignored. */
    set(username, walletKey) {
      const key = usernameKey(username);
      if (!key) return;
      map.set(key, walletKey);
    },
    /** Returns the wallet map key, or null when the username is unknown. */
    get(username) {
      const key = usernameKey(username);
      if (!key) return null;
      return map.get(key) ?? null;
    },
    /** Rebuild the whole index from `store.wallets`. */
    rebuild(wallets) {
      map.clear();
      for (const [walletKey, wallet] of Object.entries(wallets || {})) {
        const key = usernameKey(wallet?.patient?.username);
        if (key) map.set(key, walletKey);
      }
    },
    get size() {
      return map.size;
    },
  };
}
