'use strict';

import { createHash } from 'node:crypto';

/**
 * Patient audit chains, legal holds and the deleted-account audit archive
 * (P1-14). Clinical free text never enters the chain; it carries categories
 * only, so access history can survive account deletion.
 */
export function createAudit({
  getStore,
  randomUUID,
  backfillAuditChain,
  appendAuditEvent,
}) {
  function integrityHash(payload) {
    const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return `0x${digest.slice(0, 4)}…${digest.slice(-4)}`;
  }

  function ensureAuditChain(wallet) {
    if (!Array.isArray(wallet.audit)) {
      wallet.audit = backfillAuditChain(wallet.logs, {
        patientName: wallet.patient?.fullName,
      });
    }
    return wallet.audit;
  }

  function addLog(wallet, actor, action) {
    if (!Array.isArray(wallet.logs)) wallet.logs = [];
    ensureAuditChain(wallet);
    // The chain survives deletion, so it must not carry the patient's name.
    const auditActor = actor && actor === wallet.patient?.fullName ? 'Patient' : actor;
    const event = appendAuditEvent(wallet.audit, { actor: auditActor, action });
    wallet.logs.unshift({
      id: randomUUID(),
      actor,
      action,
      at: event.at,
      pending: false,
      auditId: event.id,
      auditHash: event.hash,
    });
  }

  function ensureLegalHolds() {
    const store = getStore();
    if (
      !store.legalHolds ||
      typeof store.legalHolds !== 'object' ||
      Array.isArray(store.legalHolds)
    ) {
      store.legalHolds = {};
    }
    return store.legalHolds;
  }

  function legalHoldFor(phone) {
    return ensureLegalHolds()[phone] || null;
  }

  function ensureAuditArchive() {
    const store = getStore();
    if (
      !store.auditArchive ||
      typeof store.auditArchive !== 'object' ||
      Array.isArray(store.auditArchive)
    ) {
      store.auditArchive = {};
    }
    return store.auditArchive;
  }

  return {
    addLog,
    ensureAuditArchive,
    ensureAuditChain,
    ensureLegalHolds,
    integrityHash,
    legalHoldFor,
  };
}
