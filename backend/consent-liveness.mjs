/**
 * Consent liveness for care relationships.
 *
 * The cahier des charges (§7) is explicit: *no access without active, scoped,
 * time-limited consent*. A care link is only the doctor's side of the
 * relationship — the patient's grant is the source of truth, and it can be
 * revoked or expire while the link still says "active".
 *
 * These helpers are pure so the rule can be unit-tested without booting the
 * server (same split as `availability.mjs` / `referrals.mjs`).
 */

/** Normalise a share code for comparison: upper case, no whitespace. */
export function normalizeShareCode(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function normalizeName(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** Days left before a grant expires — negative when already expired. */
export function daysLeft(grant, now = Date.now()) {
  const expires = new Date(grant?.expiresAt ?? "").getTime();
  if (!Number.isFinite(expires)) return null;
  return Math.ceil((expires - now) / 86400000);
}

/**
 * A grant is live only when the patient has not revoked it and its expiry is
 * still in the future. A grant with no usable `expiresAt` is treated as live,
 * matching how the store has always read legacy rows.
 */
export function grantIsLive(grant, now = Date.now()) {
  if (!grant) return false;
  if (String(grant.status ?? "active").trim().toLowerCase() !== "active") return false;
  const expires = new Date(grant.expiresAt ?? "").getTime();
  if (!Number.isFinite(expires)) return true;
  return expires > now;
}

/**
 * Find the patient grant behind a care link.
 *
 * Match by share code first (a renewal keeps the same grant and code). Fall
 * back to the clinician's name for links created before the code was stored,
 * so existing pilot relationships keep working, and to a Doctor-scoped grant
 * so a regenerated code does not silently lock a doctor out mid-visit.
 */
export function grantForCareLink(link, wallet) {
  if (!link || !wallet) return null;
  const consents = Array.isArray(wallet.consents) ? wallet.consents.filter(Boolean) : [];
  const code = normalizeShareCode(link.shareCode);
  if (code) {
    const byCode = consents.find((grant) => normalizeShareCode(grant.shareCode) === code);
    if (byCode) return byCode;
  }
  const name = normalizeName(link.clinicianName);
  if (name) {
    const byName = consents.find(
      (grant) =>
        normalizeName(grant.providerName) === name &&
        String(grant.role ?? "").toLowerCase().includes("doctor"),
    );
    if (byName) return byName;
  }
  return null;
}

/**
 * The single question every provider read must ask: may this link read the
 * patient's record *right now*?
 */
export function careLinkIsLive(link, wallet, now = Date.now()) {
  if (!link || String(link.status ?? "").toLowerCase() !== "active") return false;
  return grantIsLive(grantForCareLink(link, wallet), now);
}
