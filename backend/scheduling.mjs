'use strict';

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

  function formatWhenLabel(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso || '');
    return date.toLocaleString('en-GB', {
      timeZone: 'Africa/Douala',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function syncWalletAppointment(patientPhone) {
    const wallet = walletByPhone(patientPhone);
    if (!wallet) return;
    ensureAppointments();
    const upcoming = getStore()
      .appointments.filter(
        (item) =>
          item.patientPhone === patientPhone &&
          ['negotiating', 'approved'].includes(item.status) &&
          new Date(item.when).getTime() >= Date.now() - 60 * 60 * 1000,
      )
      .sort((a, b) => String(a.when).localeCompare(String(b.when)));
    const preferred =
      upcoming.find((item) => item.status === 'approved') ||
      upcoming.find((item) => item.status === 'negotiating') ||
      null;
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
    openSlotsFor,
    syncWalletAppointment,
  };
}
