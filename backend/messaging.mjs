'use strict';

/**
 * Care relationships, care-team rosters and clinician/patient threads (P1-14).
 * The module owns its indexes and reads the shared store through the bound
 * getter; it never writes storage directly.
 */
export function createMessaging({
  getStore,
  persist,
  randomUUID,
  threadIdFor,
  walletByPhone,
  findClinicianById,
  clinicianPublic,
  careLinkIsLive,
}) {
  let careLinkIndex = null;

  function clinicianDisplayName(clinician) {
    const rawName = String(clinician?.fullName || '').trim();
    const title = String(clinician?.title || '').trim();
    if (title && !rawName.toLowerCase().startsWith(title.toLowerCase())) {
      return `${title} ${rawName}`.trim();
    }
    return rawName || title || 'Doctor';
  }

  function ensureMessages() {
    const store = getStore();
    if (!Array.isArray(store.messages)) store.messages = [];
  }

  function messagesForThread(threadId) {
    ensureMessages();
    return getStore()
      .messages.filter((item) => item.threadId === threadId)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  function invalidateCareLinkIndex() {
    careLinkIndex = null;
  }

  function linksForClinician(clinicianId) {
    if (!careLinkIndex) {
      careLinkIndex = new Map();
      for (const link of getStore().careLinks || []) {
        if (!careLinkIndex.has(link.clinicianId)) careLinkIndex.set(link.clinicianId, []);
        careLinkIndex.get(link.clinicianId).push(link);
      }
    }
    return careLinkIndex.get(clinicianId) || [];
  }

  function liveCareLinksForClinician(clinicianId) {
    return linksForClinician(clinicianId).filter((item) =>
      careLinkIsLive(item, walletByPhone(item.patientPhone)),
    );
  }

  function activeCareLink(clinicianId, patientPhone) {
    return liveCareLinksForClinician(clinicianId).find(
      (item) => item.patientPhone === patientPhone,
    );
  }

  /**
   * A relationship that was opened with consent and has not been ended. Messaging
   * survives an expired grant on purpose: the reminder that tells the patient to
   * renew is the one message that must still get through after access lapses.
   */
  function careRelationshipExists(clinicianId, patientPhone) {
    return linksForClinician(clinicianId).some(
      (item) => item.patientPhone === patientPhone && item.status !== 'ended',
    );
  }

  function patientCareTeam(patientPhone) {
    const store = getStore();
    const links = (store.careLinks || []).filter(
      (item) => item.patientPhone === patientPhone && item.status === 'active',
    );
    const byId = new Map();
    for (const link of links) {
      const clinician = findClinicianById(link.clinicianId);
      if (!clinician) continue;
      byId.set(clinician.id, {
        ...clinicianPublic(clinician),
        relationship: link.relationship,
        linkedAt: link.linkedAt,
        source: 'careLink',
      });
    }
    const wallet = walletByPhone(patientPhone);
    if (wallet?.appointment?.clinicianId) {
      const clinician = findClinicianById(wallet.appointment.clinicianId);
      if (clinician && !byId.has(clinician.id)) {
        byId.set(clinician.id, {
          ...clinicianPublic(clinician),
          relationship: 'scheduled',
          linkedAt: wallet.appointment.bookedAt || null,
          source: 'appointment',
        });
      }
    }
    for (const grant of wallet?.consents || []) {
      if (grant.status !== 'active') continue;
      if (String(grant.role || '').toLowerCase() !== 'doctor') continue;
      const match = Object.values(store.clinicians || {}).find(
        (item) =>
          item.role === 'doctor' &&
          String(item.fullName || '').toLowerCase() ===
            String(grant.providerName || '').toLowerCase(),
      );
      if (match && !byId.has(match.id)) {
        byId.set(match.id, {
          ...clinicianPublic(match),
          relationship: 'consent',
          linkedAt: grant.grantedAt || null,
          source: 'consent',
        });
      }
    }
    // Doctors the patient already talks to in the Inbox belong on the care
    // team too, even when no consent or active appointment links them yet.
    for (const message of store.messages || []) {
      if (message.patientPhone !== patientPhone) continue;
      const clinician = findClinicianById(message.clinicianId);
      if (!clinician || clinician.role !== 'doctor' || byId.has(clinician.id)) continue;
      byId.set(clinician.id, {
        ...clinicianPublic(clinician),
        relationship: '',
        linkedAt: message.createdAt || null,
        source: 'messages',
      });
    }
    for (const appointment of store.appointments || []) {
      if (appointment.patientPhone !== patientPhone) continue;
      if (!['negotiating', 'approved'].includes(appointment.status)) continue;
      const clinician = findClinicianById(appointment.clinicianId);
      if (!clinician || clinician.role !== 'doctor' || byId.has(clinician.id)) continue;
      byId.set(clinician.id, {
        ...clinicianPublic(clinician),
        relationship: 'scheduled',
        linkedAt: appointment.bookedAt || null,
        source: 'appointment',
      });
    }
    return [...byId.values()].sort((a, b) =>
      String(a.fullName).localeCompare(String(b.fullName)),
    );
  }

  function buildThreadSummary(patientPhone, clinicianId, viewer) {
    const clinician = findClinicianById(clinicianId);
    if (!clinician) return null;
    const wallet = walletByPhone(patientPhone);
    const threadId = threadIdFor(patientPhone, clinicianId);
    const items = messagesForThread(threadId);
    const last = items[items.length - 1] || null;
    const unread = items.filter((item) => {
      if (item.readAt) return false;
      if (viewer === 'patient') return item.sender === 'clinician';
      return item.sender === 'patient';
    }).length;
    return {
      id: threadId,
      clinicianId,
      patientPhone,
      patientName: wallet?.patient?.fullName || `Patient ${patientPhone}`,
      patientSambaId: wallet?.patient?.sambaId || '',
      clinicianName: clinicianDisplayName(clinician),
      clinicianPhotoUrl: clinician.photoUrl || '',
      clinicianSpecialty: clinician.specialty || '',
      clinicianFacility: clinician.facility || '',
      patientPhotoUrl: wallet?.patient?.photoUrl || '',
      lastMessage: last
        ? {
            id: last.id,
            sender: last.sender,
            body: last.body,
            createdAt: last.createdAt,
          }
        : null,
      updatedAt: last?.createdAt || null,
      unreadCount: unread,
      messageCount: items.length,
    };
  }

  function activeNegotiation(patientPhone, clinicianId) {
    const appointments = Array.isArray(getStore().appointments)
      ? getStore().appointments
      : [];
    const now = Date.now();
    return (
      appointments.find(
        (item) =>
          item.patientPhone === patientPhone &&
          item.clinicianId === clinicianId &&
          item.status === 'negotiating' &&
          (Date.parse(String(item.when || '')) > now || !Number.isFinite(Date.parse(String(item.when || '')))),
      ) || null
    );
  }

  function canClinicianMessagePatient(clinicianId, patientPhone) {
    return Boolean(
      activeCareLink(clinicianId, patientPhone) ||
        messagesForThread(threadIdFor(patientPhone, clinicianId)).length > 0 ||
        walletByPhone(patientPhone)?.appointment?.clinicianId === clinicianId ||
        activeNegotiation(patientPhone, clinicianId),
    );
  }

  function canPatientMessageClinician(patientPhone, clinicianId) {
    const clinician = findClinicianById(clinicianId);
    if (!clinician || clinician.role !== 'doctor') return false;
    if (activeCareLink(clinicianId, patientPhone)) return true;
    const wallet = walletByPhone(patientPhone);
    if (wallet?.appointment?.clinicianId === clinicianId) return true;
    if (activeNegotiation(patientPhone, clinicianId)) return true;
    ensureMessages();
    return getStore().messages.some(
      (item) => item.patientPhone === patientPhone && item.clinicianId === clinicianId,
    );
  }

  function parseThreadParticipants(threadId) {
    if (!String(threadId || '').startsWith('th-')) return null;
    const rest = threadId.slice(3);
    const clinicianMatch = Object.values(getStore().clinicians || {}).find((item) =>
      rest.endsWith(`-${item.id}`),
    );
    if (!clinicianMatch) return null;
    const patientPhone = rest.slice(0, rest.length - clinicianMatch.id.length - 1);
    if (!patientPhone) return null;
    return { patientPhone, clinicianId: clinicianMatch.id, clinician: clinicianMatch };
  }

  function postAvailabilityMessage({
    patientPhone,
    clinicianId,
    sender,
    body,
    appointmentId,
    action,
    when,
  }) {
    ensureMessages();
    const message = {
      id: randomUUID(),
      threadId: threadIdFor(patientPhone, clinicianId),
      clinicianId,
      patientPhone,
      sender,
      body,
      kind: 'availability',
      meta: {
        appointmentId,
        action,
        when: when || null,
      },
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    getStore().messages.unshift(message);
    return message;
  }

  function listThreadsForPatient(patientPhone) {
    ensureMessages();
    const store = getStore();
    const ids = new Set(
      store.messages
        .filter((item) => item.patientPhone === patientPhone)
        .map((item) => item.clinicianId),
    );
    const wallet = walletByPhone(patientPhone);
    if (wallet?.appointment?.clinicianId) ids.add(wallet.appointment.clinicianId);
    for (const link of store.careLinks || []) {
      if (link.patientPhone === patientPhone && link.status === 'active') {
        ids.add(link.clinicianId);
      }
    }
    return [...ids]
      .map((clinicianId) => buildThreadSummary(patientPhone, clinicianId, 'patient'))
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  function listThreadsForClinician(clinicianId) {
    ensureMessages();
    const store = getStore();
    const appointments = Array.isArray(store.appointments) ? store.appointments : [];
    const phones = new Set(
      store.messages
        .filter((item) => item.clinicianId === clinicianId)
        .map((item) => item.patientPhone),
    );
    for (const link of linksForClinician(clinicianId)) {
      if (link.status === 'active') phones.add(link.patientPhone);
    }
    for (const item of appointments) {
      if (
        item.clinicianId === clinicianId &&
        ['negotiating', 'approved'].includes(item.status)
      ) {
        phones.add(item.patientPhone);
      }
    }
    return [...phones]
      .map((phone) => buildThreadSummary(phone, clinicianId, 'clinician'))
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  function markThreadRead(threadId, viewer) {
    ensureMessages();
    let changed = false;
    for (const item of getStore().messages) {
      if (item.threadId !== threadId || item.readAt) continue;
      if (viewer === 'patient' && item.sender === 'clinician') {
        item.readAt = new Date().toISOString();
        changed = true;
      }
      if (viewer === 'clinician' && item.sender === 'patient') {
        item.readAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) persist();
  }

  return {
    activeCareLink,
    activeNegotiation,
    buildThreadSummary,
    canClinicianMessagePatient,
    canPatientMessageClinician,
    careRelationshipExists,
    clinicianDisplayName,
    ensureMessages,
    invalidateCareLinkIndex,
    linksForClinician,
    listThreadsForClinician,
    listThreadsForPatient,
    liveCareLinksForClinician,
    markThreadRead,
    messagesForThread,
    parseThreadParticipants,
    patientCareTeam,
    postAvailabilityMessage,
  };
}
