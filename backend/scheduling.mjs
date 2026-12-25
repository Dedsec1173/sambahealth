'use strict';

import { clinicDayKey } from './availability.mjs';

/**
 * Appointment slots and the patient's clinical work queues (P1-14).
 * Reads and mutates the shared in-memory collections; callers persist.
 */
export function createScheduling({
  getStore,
  walletByPhone,
  threadIdFor,
  listOpenSlots,
  normalizeAvailability,
}) {
  function emptyAppointment() {
    return {
      id: 'none',
      facility: 'Not scheduled',
      clinician: 'Your clinician',
      when: new Date().toISOString(),
      reason: 'No appointment scheduled',
      status: 'none',
      clinicianId: '',
    };
  }

  function ensureAppointments() {
    const store = getStore();
    if (!Array.isArray(store.appointments)) store.appointments = [];
  }

  function ensureRefills() {
    const store = getStore();
    if (!Array.isArray(store.refillRequests)) store.refillRequests = [];
  }

  function ensureLabOrders() {
    const store = getStore();
    if (!Array.isArray(store.labOrders)) store.labOrders = [];
  }

  function ensureReferrals() {
    const store = getStore();
    if (!Array.isArray(store.referrals)) store.referrals = [];
  }

  /**
   * Open booking slots for a clinician on one clinic day (WS-4).
   * Collects the appointments that already occupy a slot, then hands the
   * wall-clock maths to `availability.mjs`.
   */
  function openSlotsFor(clinician, dayYmd) {
    // A closed account takes no new visits.
    if (clinician?.closedAt) return [];
    ensureAppointments();
    const takenWhens = getStore()
      .appointments.filter(
        (item) =>
          item.clinicianId === clinician.id &&
          ['negotiating', 'approved', 'pending'].includes(item.status),
      )
      .map((item) => item.when);
    return listOpenSlots({
      availability: normalizeAvailability(clinician.availability),
      dayYmd,
      takenWhens,
    });
  }

  function formatWhenLabel(iso, language = 'en') {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso || '');
    return date.toLocaleString(String(language || 'en').toLowerCase().startsWith('fr') ? 'fr-FR' : 'en-GB', {
      timeZone: 'Africa/Douala',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  /**
   * The appointment shown as the patient's "next appointment".
   * Derived from the appointments collection so a stale wallet snapshot can
   * never hide a confirmed visit. Visits earlier today still count.
   */
  function nextAppointmentFor(patientPhone, now = Date.now()) {
    ensureAppointments();
    const todayKey = clinicDayKey(now);
    const upcoming = getStore()
      .appointments.filter(
        (item) =>
          item.patientPhone === patientPhone &&
          ['negotiating', 'approved', 'declined'].includes(item.status) &&
          clinicDayKey(item.when) >= todayKey,
      )
      .sort((a, b) => String(a.when).localeCompare(String(b.when)));
    const newestDeclined = upcoming
      .filter((item) => item.status === 'declined')
      .sort((a, b) =>
        String(b.decidedAt || b.bookedAt || b.when).localeCompare(
          String(a.decidedAt || a.bookedAt || a.when),
        ),
      )[0];
    return (
      upcoming.find((item) => item.status === 'approved') ||
      upcoming.find((item) => item.status === 'negotiating') ||
      newestDeclined ||
      null
    );
  }

  function syncWalletAppointment(patientPhone) {
    const wallet = walletByPhone(patientPhone);
    if (!wallet) return;
    const preferred = nextAppointmentFor(patientPhone);
    if (!preferred) {
      wallet.appointment = emptyAppointment();
      return;
    }
    wallet.appointment = {
      id: preferred.id,
      clinicianId: preferred.clinicianId,
      clinician: preferred.clinician,
      facility: preferred.facility,
      specialty: preferred.specialty || '',
      city: preferred.city || '',
      when: preferred.when,
      reason: preferred.reason,
      status: preferred.status,
      bookedAt: preferred.bookedAt,
      decidedAt: preferred.decidedAt || null,
      proposalNote: preferred.proposalNote || '',
      proposedBy: preferred.proposedBy || '',
      declineReason: preferred.declineReason || '',
      threadId: preferred.threadId || threadIdFor(patientPhone, preferred.clinicianId),
    };
  }

  return {
    emptyAppointment,
    ensureAppointments,
    ensureLabOrders,
    ensureReferrals,
    ensureRefills,
    formatWhenLabel,
    nextAppointmentFor,
    openSlotsFor,
    syncWalletAppointment,
  };
}
