'use strict';

import { demoClinicalRecords } from './demo-records.mjs';
import { repairLabResultSummaries } from './lab-catalog.mjs';
import { sortLabOrders } from './lab-orders.mjs';

/**
 * Patient record projection, exports, deletion and retention (P1-14).
 * The wallet document remains the source of truth; this module shapes it for
 * the app, removes PHI across collections, and keeps the audit archive.
 */
export function createPatientRecords({
  getStore,
  persist,
  persistCritical,
  normalizePhone,
  normalizePatientRecord,
  emptyAppointment,
  nextAppointmentFor,
  ensureRefills,
  ensureVerification,
  patientChannels,
  patientCareTeam,
  billingSummaryFor,
  ensureBilling,
  publicBillingAccount,
  buildPatientExport,
  publicMessage,
  grantIsLive,
  notifyProviderStatus,
  REQUIRE_VERIFIED,
  ensureAuditChain,
  ensureAuditArchive,
  ensureLegalHolds,
  legalHoldFor,
  patientRefFor,
  deletionDecision,
  retentionDue,
  legalHoldIsActive,
  erasePatientMedia,
  ensureMediaErasures,
  queueMediaErasure,
  removePushTokensForPhone,
  reindexSessions,
  reindexConsentsForWallet,
  reindexUsernames,
  invalidateCareLinkIndex,
  appendAuditEvent,
  RETENTION_INACTIVE_DAYS,
}) {
  /**
   * Reminders the patient should see: every confirmed upcoming visit plus
   * their active personal reminders. This is the single source for the Home
   * counter and the Reminders page, so the two can never disagree. Old
   * prescriptions and past results are not reminders and are left out.
   */
  function buildReminders(wallet) {
    const reminders = [];
    const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
    const s = getStore();
    const now = Date.now();
    const appointments = (Array.isArray(s.appointments) ? s.appointments : [])
      .filter(
        (item) =>
          item &&
          (normalizePhone(item.patientPhone) === phone || item.patientPhone === phone),
      )
      .filter((item) => ['approved', 'confirmed'].includes(String(item.status || '').toLowerCase()))
      .filter((item) => {
        const when = Date.parse(String(item.when || ''));
        return Number.isFinite(when) && when > now;
      })
      .sort((a, b) => String(a.when).localeCompare(String(b.when)));
    for (const item of appointments) {
      reminders.push({
        id: `rem-appt-${item.id}`,
        kind: 'appointment',
        title: 'Upcoming visit',
        body: `${item.clinician || item.clinicianName || 'Doctor'} · ${item.reason || 'Visit'}`,
        when: item.when,
        route: item.threadId
          ? `/messages/${encodeURIComponent(item.threadId)}`
          : '/visits',
      });
    }
    // Fall back to the wallet snapshot for legacy data with no appointments list.
    // A declined request is visible in the wallet, but it is not an upcoming visit.
    const fallbackStatus = String(wallet.appointment?.status || "").toLowerCase();
    if (
      !appointments.length &&
      !unscheduledAppointment(wallet, wallet.appointment) &&
      fallbackStatus !== "declined" &&
      fallbackStatus !== "cancelled"
    ) {
      const appointment = wallet.appointment;
      reminders.push({
        id: `rem-appt-${appointment.id}`,
        kind: 'appointment',
        title: 'Upcoming visit',
        body: `${appointment.clinician} · ${appointment.reason}`,
        when: appointment.when,
        route: '/visits',
      });
    }
    const personal = (getStore().patientReminders || [])
      .filter((item) => item.patientPhone === phone && item.active)
      .sort((a, b) => String(a.nextAt).localeCompare(String(b.nextAt)));
    for (const item of personal) {
      reminders.push({
        id: `rem-personal-${item.id}`,
        kind: item.kind || 'custom',
        title: 'Reminder',
        body: item.text,
        when: item.nextAt,
        route: '/reminders',
      });
    }
    return reminders.slice(0, 20);
  }

  function ensureWalletClinicalRecords(wallet) {
    if (!wallet?.patient) return false;
    if (!Array.isArray(wallet.records)) wallet.records = [];
    const phone = wallet.auth?.phone || normalizePhone(wallet.patient.phone);
    const isDemo =
      phone === '677124408' ||
      String(wallet.patient.sambaId || '') === 'SH-CM-2026-004821' ||
      String(wallet.patient.username || '').toLowerCase() === 'amina';
    if (!isDemo) return false;
    const hasRx = wallet.records.some((item) => item.kind === 'prescription');
    if (hasRx && wallet.records.length > 0) return false;
    const seeded = demoClinicalRecords();
    const existingIds = new Set(wallet.records.map((item) => item.id));
    for (const item of seeded) {
      if (!existingIds.has(item.id)) {
        wallet.records.push(item);
      }
    }
    wallet.records.sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')),
    );
    return true;
  }

  function unscheduledAppointment(wallet, appointment) {
    const status = String(appointment?.status || '').toLowerCase();
    const whenMs = appointment?.when ? Date.parse(appointment.when) : NaN;
    const past = Number.isFinite(whenMs) && whenMs < Date.now();
    // A future declined request stays in the wallet so Home and Visits can show
    // the refusal and the reason. Cancelled, past and placeholder slots stay empty.
    return (
      !appointment ||
      appointment.id === 'none' ||
      status === 'cancelled' ||
      status === 'none' ||
      past ||
      String(appointment.reason || '').toLowerCase().includes('no appointment')
    );
  }

  function walletSummaryPayload(wallet) {
    if (ensureWalletClinicalRecords(wallet)) persist();
    const store = getStore();
    const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
    const appointment =
      (phone ? nextAppointmentFor(phone) : null) || wallet.appointment || emptyAppointment();
    const unscheduled = unscheduledAppointment(wallet, appointment);
    ensureRefills();
    const verification = ensureVerification(wallet);
    const billing = phone ? billingSummaryFor(phone) : null;
    const grants = (wallet.consents || []).filter((item) => grantIsLive(item));
    return {
      summary: true,
      patient: wallet.patient,
      verification,
      appointment: unscheduled
        ? {
            ...emptyAppointment(),
            // Stable between reads so the ETag only changes when the wallet does.
            when: wallet.patient?.createdAt || new Date(0).toISOString(),
            id: 'none',
            status: 'none',
          }
        : appointment,
      reminders: buildReminders(wallet),
      counts: {
        records: (wallet.records || []).length,
        activeConsents: grants.length,
        logs: (wallet.logs || []).length,
        refillRequests: store.refillRequests.filter(
          (item) => item.patientPhone === phone,
        ).length,
        careTeam: phone ? patientCareTeam(phone).length : 0,
      },
      billing: billing
        ? {
            currency: billing.currency,
            totalBalance: billing.totalBalance,
            overdueBalance: billing.overdueBalance,
            openAccounts: billing.openAccounts,
          }
        : { currency: 'XAF', totalBalance: 0, overdueBalance: 0, openAccounts: 0 },
    };
  }

  function certificationStamp(clinician, value) {
    return {
      clinicianId: clinician.id,
      clinicianName: clinician.fullName,
      facility: clinician.facility || '',
      certifiedAt: new Date().toISOString(),
      value: String(value),
    };
  }

  /** Drop a stamp when the patient changes the value away from what a doctor verified. */
  function syncCertificationValue(patient, field, currentValue) {
    const stamp = patient.certifications?.[field];
    if (!stamp) return;
    if (String(stamp.value || '') !== String(currentValue || '')) {
      delete patient.certifications[field];
    }
  }

  function walletPayload(wallet) {
    if (ensureWalletClinicalRecords(wallet)) {
      persist();
    }
    // Results saved before the value-first subtitle fix keep the old note-only
    // text until the record is read again. Repair it from the saved values.
    if (repairLabResultSummaries(wallet)) {
      persist();
    }
    if (wallet.patient) {
      wallet.patient = normalizePatientRecord(wallet.patient);
    }
    const store = getStore();
    const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
    const appointment =
      (phone ? nextAppointmentFor(phone) : null) || wallet.appointment || emptyAppointment();
    const unscheduled = unscheduledAppointment(wallet, appointment);
    ensureRefills();
    const refills = store.refillRequests
      .filter((item) => item.patientPhone === phone)
      .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
    // Report D2: a test a clinician ordered must be visible in the patient's
    // own wallet, not only in the provider queue. Pending orders sort first.
    const labOrders = sortLabOrders(
      (store.labOrders || []).filter(
        (item) => normalizePhone(item.patientPhone) === phone,
      ),
    ).map((item) => ({
      id: item.id,
      test: item.test || "",
      reason: item.reason || "",
      priority: item.priority || "routine",
      status: item.status || "pending",
      clinicianName: item.clinicianName || "Clinician",
      facility: item.facility || "",
      createdAt: item.createdAt || "",
      closedAt: item.closedAt || null,
    }));
    const verification = ensureVerification(wallet);
    const providers = notifyProviderStatus();
    return {
      patient: wallet.patient,
      verification: {
        ...verification,
        canVerifyEmail:
          Boolean(providers.email || providers.sms) &&
          !verification.email.verified &&
          Boolean(patientChannels(wallet).email),
        canVerifyPhone: Boolean(providers.email || providers.sms) && !verification.phone.verified,
        required: REQUIRE_VERIFIED,
      },
      appointment: unscheduled
        ? {
            ...emptyAppointment(),
            // Stable between reads so the ETag only changes when the wallet does.
            when: wallet.patient?.createdAt || new Date(0).toISOString(),
            id: 'none',
            status: 'none',
          }
        : appointment,
      appointments: unscheduled ? [] : [appointment],
      records: wallet.records || [],
      consents: wallet.consents || [],
      logs: wallet.logs || [],
      reminders: buildReminders(wallet),
      careTeam: phone ? patientCareTeam(phone) : [],
      refillRequests: refills,
      labOrders,
      billing: phone
        ? (() => {
            const summary = billingSummaryFor(phone);
            return {
              currency: summary.currency,
              totalBalance: summary.totalBalance,
              overdueBalance: summary.overdueBalance,
              openAccounts: summary.openAccounts,
              paperless: Boolean(summary.preferences?.paperless),
            };
          })()
        : null,
      ecosystem: {
        style: 'samba-care-hubs',
        modules: [
          'home',
          'visits',
          'medications',
          'results',
          'messages',
          'careTeam',
          'findCare',
          'billing',
          'consent',
          'companion',
        ],
      },
    };
  }

  /** Billing rows for the export; unlike billingSummaryFor this never seeds data. */
  function billingForExport(phone) {
    const store = getStore();
    ensureBilling();
    const accounts = store.billing.accounts
      .filter((item) => normalizePhone(item.patientPhone) === phone)
      .map(publicBillingAccount);
    const payments = store.billing.payments
      .filter((item) => normalizePhone(item.patientPhone) === phone)
      .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
    return {
      currency: 'XAF',
      accounts,
      payments,
      preferences: store.billing.preferences[phone] || null,
    };
  }

  /** Every collection that belongs to the signed-in patient, without credentials. */
  function patientExportPayload(wallet) {
    const store = getStore();
    const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
    ensureAuditChain(wallet);
    const messages = (store.messages || [])
      .filter((item) => normalizePhone(item.patientPhone) === phone)
      .map(publicMessage);
    const appointments = (store.appointments || []).filter(
      (item) => normalizePhone(item.patientPhone) === phone,
    );
    const refillRequests = (store.refillRequests || []).filter(
      (item) => normalizePhone(item.patientPhone) === phone,
    );
    const labOrders = (store.labOrders || []).filter(
      (item) => normalizePhone(item.patientPhone) === phone,
    );
    const referrals = (store.referrals || []).filter(
      (item) => normalizePhone(item.patientPhone) === phone,
    );
    const thread = store.companionThreads?.[phone];
    const companion = thread
      ? { updatedAt: thread.updatedAt || '', messages: thread.messages || [] }
      : null;
    return buildPatientExport({
      wallet,
      careTeam: phone ? patientCareTeam(phone) : [],
      messages,
      appointments,
      refillRequests,
      labOrders,
      referrals,
      billing: phone ? billingForExport(phone) : null,
      companion,
    });
  }

  /**
   * Remove one patient's PHI from every collection. The audit chain is archived
   * first and contains only non-clinical categories, so access history survives
   * while the clinical record does not.
   */
  async function deletePatientWallet(
    phone,
    { actor = 'Patient', reason = 'Patient request', at = new Date().toISOString() } = {},
  ) {
    const store = getStore();
    const wallet = store.wallets?.[phone];
    const hold = legalHoldFor(phone);
    const decision = deletionDecision(wallet, { hold });
    if (!decision.allowed) {
      return { deleted: false, reason: decision.reason, hold: decision.hold || null };
    }

    const media = await erasePatientMedia(wallet);
    if (!media.erased && media.key) {
      const queued = queueMediaErasure(ensureMediaErasures(), {
        key: media.key,
        walletRef: patientRefFor(phone),
        error: media.error,
      });
      media.queued = true;
      media.recordId = queued.id;
    }

    ensureAuditChain(wallet);
    appendAuditEvent(wallet.audit, { actor, action: 'Account deleted' });
    const patientRef = patientRefFor(phone);
    const archive = ensureAuditArchive();
    const existing = archive[patientRef];
    const chains = Array.isArray(existing?.chains) ? existing.chains : [];
    chains.push({
      at,
      reason: String(reason || 'Patient request'),
      chain: wallet.audit.map((event) => ({ ...event })),
    });
    archive[patientRef] = { patientRef, chains };

    // Clinical and communication records. Sender/thread identifiers are removed
    // with the content rather than left as orphaned links.
    store.messages = (store.messages || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.appointments = (store.appointments || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.refillRequests = (store.refillRequests || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.labOrders = (store.labOrders || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.referrals = (store.referrals || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.careLinks = (store.careLinks || []).filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.outbox = (store.outbox || []).filter(
      (item) => normalizePhone(item.walletPhone || item.patientPhone) !== phone,
    );
    if (store.companionThreads && typeof store.companionThreads === 'object') {
      delete store.companionThreads[phone];
    }

    ensureBilling();
    store.billing.accounts = store.billing.accounts.filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    store.billing.payments = store.billing.payments.filter(
      (item) => normalizePhone(item.patientPhone) !== phone,
    );
    delete store.billing.preferences[phone];

    // Live credentials, OTPs and replay records must die with the account.
    store.sessions = (store.sessions || []).filter(
      (session) => !(session.audience === 'patient' && session.accountId === phone),
    );
    reindexSessions();
    for (const key of Object.keys(store.otps || {})) {
      if (String(key).includes(phone)) delete store.otps[key];
    }
    for (const [key, record] of Object.entries(store.idempotency || {})) {
      try {
        if (JSON.stringify(record).includes(phone)) delete store.idempotency[key];
      } catch {
        // A malformed record cannot be linked to the account; leave it for TTL.
      }
    }

    delete store.wallets[phone];
    delete ensureLegalHolds()[phone];
    const pushTokensRemoved = removePushTokensForPhone(phone);
    reindexConsentsForWallet(null, phone);
    reindexUsernames();
    invalidateCareLinkIndex();
    persistCritical();
    return {
      deleted: true,
      patientRef,
      at,
      auditEvents: wallet.audit.length,
      media,
      pushTokensRemoved,
    };
  }

  async function runRetentionSweep({
    now = Date.now(),
    inactiveDays = RETENTION_INACTIVE_DAYS,
    actor = 'Retention policy',
  } = {}) {
    const store = getStore();
    const report = {
      checked: 0,
      deleted: 0,
      skippedLegalHold: 0,
      skippedNoActivity: 0,
      deletedRefs: [],
    };
    for (const [phone, wallet] of Object.entries(store.wallets || {})) {
      if (!wallet?.patient) continue;
      report.checked += 1;
      if (legalHoldIsActive(legalHoldFor(phone), now)) {
        report.skippedLegalHold += 1;
        continue;
      }
      if (!retentionDue(wallet, { now, inactiveDays })) {
        report.skippedNoActivity += 1;
        continue;
      }
      const result = await deletePatientWallet(phone, {
        actor,
        reason: `Inactive for ${inactiveDays} days`,
        at: new Date(now).toISOString(),
      });
      if (result.deleted) {
        report.deleted += 1;
        report.deletedRefs.push(result.patientRef);
      } else if (result.reason === 'legal-hold') {
        report.skippedLegalHold += 1;
      } else {
        report.skippedNoActivity += 1;
      }
    }
    return report;
  }

  function ledgerFor(wallet) {
    return {
      network: 'samba-health',
      note: 'Clinical data stays off-chain. Only integrity hashes are recorded.',
      entries: (wallet.records || []).map((item) => ({
        id: item.id,
        kind: item.kind,
        date: item.date,
        actor: item.actor,
        hash: item.hash,
      })),
    };
  }

  return {
    buildReminders,
    certificationStamp,
    deletePatientWallet,
    demoClinicalRecords,
    ensureWalletClinicalRecords,
    ledgerFor,
    patientExportPayload,
    runRetentionSweep,
    syncCertificationValue,
    walletPayload,
    walletSummaryPayload,
  };
}
