'use strict';

/**
 * Persisted AI-companion threads and per-patient daily quota (P1-14 / WS-3).
 * The model call itself stays in ai.mjs; this module owns only the record of
 * what the patient and assistant said, and the record slice they may use.
 */
/**
 * Remap action routes saved by older builds. "See pharmacies" used to open
 * Medications; it now opens the pharmacy picker.
 */
export function normalizeCompanionActions(actions) {
  return (Array.isArray(actions) ? actions : []).map((action) => {
    if (!action || typeof action !== "object") return action;
    const label = String(action.label || "").trim().toLowerCase();
    if (
      action.route === "/medications" &&
      (label === "see pharmacies" || label === "voir les pharmacies")
    ) {
      return { ...action, route: "/pharmacy-picker" };
    }
    return action;
  });
}

export function createCompanion({
  getStore,
  AI_CONFIG,
  normalizePhone,
  ensureRefills,
  buildRecordContext,
}) {
  function ensureCompanionThreads() {
    const store = getStore();
    if (!store.companionThreads || typeof store.companionThreads !== 'object') {
      store.companionThreads = {};
    }
  }

  /** Get (or lazily create) the persisted thread for a signed-in wallet. */
  function companionThreadFor(wallet) {
    ensureCompanionThreads();
    const store = getStore();
    const phone = wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone);
    if (!phone) return null;
    let thread = store.companionThreads[phone];
    if (!thread || typeof thread !== 'object') {
      thread = {
        patientPhone: phone,
        updatedAt: new Date().toISOString(),
        messages: [],
        usage: { day: '', count: 0, costUsd: 0 },
      };
      store.companionThreads[phone] = thread;
    }
    if (!Array.isArray(thread.messages)) thread.messages = [];
    if (!thread.usage || typeof thread.usage !== 'object') {
      thread.usage = { day: '', count: 0, costUsd: 0 };
    }
    if (!Number.isFinite(Number(thread.usage.costUsd))) thread.usage.costUsd = 0;
    return thread;
  }

  function companionDayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  /** Rolling per-patient daily allowance; resets when the UTC day changes. */
  function companionQuota(thread) {
    const day = companionDayKey();
    if (thread.usage.day !== day) {
      thread.usage.day = day;
      thread.usage.count = 0;
      thread.usage.costUsd = 0;
    }
    const costUsd = Number(thread.usage.costUsd || 0);
    const costLimitUsd = Number(AI_CONFIG.dailyCostLimitUsd || 0);
    return {
      day,
      limit: AI_CONFIG.dailyMessageLimit,
      remaining: Math.max(0, AI_CONFIG.dailyMessageLimit - thread.usage.count),
      costUsd,
      costLimitUsd,
      costRemainingUsd: Math.max(0, costLimitUsd - costUsd),
    };
  }

  function threadHistoryTurns(thread) {
    return thread.messages.map((turn) => ({ role: turn.role, content: turn.text }));
  }

  function appendCompanionTurn(thread, role, text, extra = {}) {
    thread.messages.push({
      role,
      text: String(text || ''),
      at: new Date().toISOString(),
      ...extra,
    });
    if (thread.messages.length > AI_CONFIG.threadMaxTurns) {
      thread.messages = thread.messages.slice(-AI_CONFIG.threadMaxTurns);
    }
    thread.updatedAt = new Date().toISOString();
  }

  /** Assemble the record context the model is allowed to read (patient's own data only). */
  function companionRecordContext(wallet) {
    const store = getStore();
    const phone = wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone);
    ensureRefills();
    const refills = phone
      ? store.refillRequests
          .filter((item) => item.patientPhone === phone)
          .sort((a, b) =>
            String(b.requestedAt || "").localeCompare(String(a.requestedAt || "")),
          )
      : [];
    const appointment = wallet?.appointment;
    const scheduled =
      appointment &&
      appointment.id !== 'none' &&
      !['none', 'declined'].includes(String(appointment.status || '').toLowerCase()) &&
      !String(appointment.reason || '').toLowerCase().includes('no appointment');
    return buildRecordContext(wallet, {
      refills,
      nextAppointment: scheduled ? appointment : null,
    });
  }

  return {
    appendCompanionTurn,
    companionQuota,
    companionRecordContext,
    companionThreadFor,
    threadHistoryTurns,
  };
}
