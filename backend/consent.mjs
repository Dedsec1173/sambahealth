'use strict';

/**
 * Consent share-code index and FHIR grant authorization (P1-14).
 * The index is rebuilt from wallets and repaired on a stale lookup; FHIR reads
 * still pass through the same consent scope rules as the app.
 */
export function createConsent({
  getStore,
  consentIndex,
  walletByToken,
  bearerToken,
  send,
  addLog,
  persist,
  fhirAllowedKinds,
  fhirBundle,
  fhirFromRecord,
}) {
  function reindexConsents() {
    consentIndex.clear();
    for (const wallet of Object.values(getStore().wallets || {})) {
      for (const grant of wallet?.consents || []) {
        const code = String(grant?.shareCode || '')
          .toUpperCase()
          .replace(/\s+/g, '');
        if (!code) continue;
        if (!consentIndex.has(code)) consentIndex.set(code, []);
        consentIndex.get(code).push({ wallet, grant });
      }
    }
  }

  function indexConsent(wallet, grant) {
    const code = String(grant?.shareCode || '')
      .toUpperCase()
      .replace(/\s+/g, '');
    if (!code) return;
    if (!consentIndex.has(code)) consentIndex.set(code, []);
    const entries = consentIndex.get(code);
    if (!entries.some((entry) => entry.grant === grant)) entries.push({ wallet, grant });
  }

  function reindexConsentsForWallet(wallet, phoneKey) {
    for (const [code, entries] of consentIndex) {
      const kept = entries.filter(
        (entry) =>
          entry.wallet !== wallet &&
          String(entry.wallet?.auth?.phone || '') !== String(phoneKey || ''),
      );
      if (kept.length) consentIndex.set(code, kept);
      else consentIndex.delete(code);
    }
    for (const grant of wallet?.consents || []) indexConsent(wallet, grant);
  }

  function isGrantActive(grant) {
    return grant.status === 'active' && new Date(grant.expiresAt).getTime() > Date.now();
  }

  function findGrantByCode(code) {
    const normalized = String(code || '')
      .toUpperCase()
      .replace(/\s+/g, '');
    const entries = consentIndex.get(normalized) || [];
    return entries.find((entry) => isGrantActive(entry.grant)) || null;
  }

  function findGrant(code, role) {
    // Indexed path first. The fallback scan repairs a stale index (for example
    // after a direct store edit) and keeps the old behaviour safe.
    const indexed = consentIndex.get(
      String(code || '')
        .toUpperCase()
        .replace(/\s+/g, ''),
    ) || [];
    for (const entry of indexed) {
      if (entry.grant.role === role && isGrantActive(entry.grant)) return entry;
    }
    for (const wallet of Object.values(getStore().wallets || {})) {
      const grant = (wallet.consents || []).find(
        (item) =>
          item.shareCode === code &&
          item.role === role &&
          isGrantActive(item),
      );
      if (grant) {
        indexConsent(wallet, grant);
        return { wallet, grant };
      }
    }
    return null;
  }

  function fhirAccess(req, res) {
    const wallet = walletByToken(bearerToken(req));
    if (wallet) return { wallet, grant: null };
    const auth = String(req.headers.authorization || '');
    const shareCodeHeader = auth.startsWith('ShareCode ')
      ? auth.slice('ShareCode '.length).trim()
      : '';
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const code = String(
      shareCodeHeader || url.searchParams.get('code') || url.searchParams.get('shareCode') || '',
    )
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    if (!code) {
      send(res, 401, {
        error:
          'Sign in required, or provide a share code via Authorization: ShareCode <code> header.',
      });
      return null;
    }
    const found = findGrantByCode(code);
    if (!found) {
      send(res, 403, {
        error: 'That share code is invalid or no longer active.',
        code: 'CONSENT_INACTIVE',
      });
      return null;
    }
    if (new Date(found.grant.expiresAt).getTime() < Date.now()) {
      send(res, 403, {
        error: 'That consent has expired. Ask the patient to renew access.',
        code: 'CONSENT_EXPIRED',
      });
      return null;
    }
    return { wallet: found.wallet, grant: found.grant };
  }

  function sendFhirCollection(res, access, kind, resourceType) {
    const allowed = fhirAllowedKinds(access.grant);
    if (!allowed.has(kind)) {
      send(res, 403, {
        error: `This consent does not include ${resourceType} resources.`,
        code: 'CONSENT_SCOPE',
      });
      return;
    }
    const records = (access.wallet.records || []).filter((item) => item.kind === kind);
    if (access.grant) {
      addLog(
        access.wallet,
        access.grant.providerName,
        `FHIR export ${resourceType} (${records.length})`,
      );
      persist();
    }
    send(
      res,
      200,
      fhirBundle(records.map((item) => fhirFromRecord(access.wallet, item))),
    );
  }

  return {
    findGrant,
    findGrantByCode,
    indexConsent,
    reindexConsents,
    reindexConsentsForWallet,
    fhirAccess,
    sendFhirCollection,
  };
}
