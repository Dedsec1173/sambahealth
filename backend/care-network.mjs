'use strict';

/**
 * The care network around a visit: laboratories, pharmacies, reminders.
 *
 *  - Laboratories: a directory of labs sorted by distance that do the exams the
 *    doctor ordered, sample-collection bookings, and the laboratory workspace
 *    (profile, queue, results that land in the wallet and close the order).
 *  - Pharmacies: "near me" search with stock per medicine, attached to refills.
 *  - Reminders: the patient's own reminders (medicine, lab, custom) and the
 *    reply to an appointment reminder (confirm / propose another time).
 *  - Nudges: proactive cards for the AI companion screen.
 *
 * Every patient action here is also an AI companion action (`companionActions`)
 * so the app and the assistant go through exactly the same rules.
 */
import {
  ACTIVE_LAB_BOOKING,
  decodeLabReport,
  examByCode,
  foldText,
  hoursLabel,
  isLabSlot,
  labSlotsFor,
  labTransition,
  localizeHoursText,
  matchExams,
  normalizeLabProfile,
  normalizeLabResult,
  pricedExams,
  publicExam,
  referenceLabProfile,
  resolveExamCodes,
  searchExams,
  LAB_EXAMS,
  LAB_UTC_OFFSET,
} from './lab-catalog.mjs';
import {
  STOCK_RANK,
  checkInteractions,
  findMedication,
  lookupMedication,
  normalizePharmacyProfile,
  stockFor,
} from './formulary.mjs';
import { resolveOrigin, sortByDistance } from './geo.mjs';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Read a date-time the way a patient (or the model) writes it. A value with
 * no offset is Douala wall-clock time, not UTC.
 */
export function parseLocalWhen(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(text)
    ? `${text}${LAB_UTC_OFFSET}`
    : text;
  const at = Date.parse(local);
  return Number.isFinite(at) ? new Date(at) : null;
}

/** Douala wall-clock "YYYY-MM-DD" and "HH:MM" of an instant. */
function douala(at) {
  const shifted = new Date(new Date(at).getTime() + 60 * 60_000);
  return {
    day: shifted.toISOString().slice(0, 10),
    time: shifted.toISOString().slice(11, 16),
  };
}

/** Next instant a reminder fires (Douala clock), or null when in the past. */
export function nextReminderAt({ time, repeat, date }, now = Date.now()) {
  if (!HHMM.test(String(time || ''))) return null;
  if (repeat === 'once') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return null;
    const at = Date.parse(`${date}T${time}:00${LAB_UTC_OFFSET}`);
    return Number.isFinite(at) && at > now ? new Date(at).toISOString() : null;
  }
  const today = douala(now).day;
  let at = Date.parse(`${today}T${time}:00${LAB_UTC_OFFSET}`);
  if (at <= now) at += DAY_MS;
  return new Date(at).toISOString();
}

/**
 * Validate a personal reminder.
 * @returns {{ok:true,value:object}|{ok:false,error:string}}
 */
export function normalizeReminderInput(body, now = Date.now()) {
  const raw = body && typeof body === 'object' ? body : {};
  const text = String(raw.text ?? raw.title ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
  if (text.length < 2) return { ok: false, error: 'Say what the reminder is for.' };
  const kind = ['medication', 'lab', 'appointment', 'custom'].includes(String(raw.kind))
    ? String(raw.kind)
    : 'custom';
  const time = String(raw.time || '').trim();
  if (!HHMM.test(time)) return { ok: false, error: 'Give the reminder time as HH:MM, for example 20:00.' };
  const repeat = String(raw.repeat || 'daily') === 'once' ? 'once' : 'daily';
  const date = repeat === 'once' ? String(raw.date || '').trim() : '';
  const nextAt = nextReminderAt({ time, repeat, date }, now);
  if (!nextAt) {
    return {
      ok: false,
      error: repeat === 'once' ? 'Pick a date and time in the future (YYYY-MM-DD).' : 'Invalid time.',
    };
  }
  return { ok: true, value: { kind, text, time, repeat, date, nextAt } };
}

export function createCareNetwork({
  getStore,
  persist,
  randomUUID,
  send,
  readBody,
  sendDownload,
  MAX_MEDIA_JSON_BYTES,
  requirePatientAuth,
  requireClinicianAuth,
  walletByToken,
  clinicianByToken,
  bearerToken,
  walletByPhone,
  normalizePhone,
  addLog,
  integrityHash,
  careFacilities,
  findClinicianById,
  clinicianDisplayNameLocal,
  listPublicClinicians,
  openSlotsFor,
  activeCareLink,
  activeNegotiation,
  isWithinAvailability,
  normalizeAvailability,
  ensureLabOrders,
  ensureRefills,
  ensureAppointments,
  ensureMessages,
  threadIdFor,
  postAvailabilityMessage,
  formatWhenLabel,
  syncWalletAppointment,
  publicMessage,
  canPatientMessageClinician,
  patientCareTeam,
  queueOutbox,
  ensurePushTokens,
  drainOutbox,
}) {
  const store = () => getStore();

  function ensureCollections() {
    const s = store();
    if (!Array.isArray(s.labBookings)) s.labBookings = [];
    if (!Array.isArray(s.labReports)) s.labReports = [];
    if (!Array.isArray(s.patientReminders)) s.patientReminders = [];
    if (!Array.isArray(s.patientNotifications)) s.patientNotifications = [];
  }

  const languageOf = (wallet) =>
    String(wallet?.patient?.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';

  function originFor(url, wallet) {
    return resolveOrigin({
      lat: url?.searchParams?.get('lat'),
      lng: url?.searchParams?.get('lng'),
      city: url?.searchParams?.get('city') || wallet?.patient?.city,
    });
  }

  /**
   * Record an in-app notification for the patient and push it to their
   * devices; best effort, never an SMS (cost). The in-app copy is what the app
   * shows in its notification list when push is not configured.
   */
  function notifyPatient(phone, title, text, kind, route = '', meta = {}) {
    const target = normalizePhone(phone) || phone;
    try {
      ensureCollections();
      const s = store();
      s.patientNotifications.unshift({
        id: randomUUID(),
        patientPhone: target,
        title,
        body: text,
        kind: kind || 'info',
        route: route || '',
        ...meta,
        createdAt: new Date().toISOString(),
        readAt: null,
      });
      const mine = s.patientNotifications.filter((item) => item.patientPhone === target);
      if (mine.length > 100) {
        const drop = new Set(mine.slice(100).map((item) => item.id));
        s.patientNotifications = s.patientNotifications.filter((item) => !drop.has(item.id));
      }
    } catch {
      // A notification failure must never fail the action that caused it.
    }
    try {
      const tokens = ensurePushTokens().filter(
        (item) => normalizePhone(item.patientPhone) === target && item.token,
      );
      for (const item of tokens) {
        queueOutbox({
          channel: 'push',
          to: item.token,
          subject: title,
          text,
          kind,
          walletPhone: phone,
          actor: 'Samba Health',
        });
      }
      if (tokens.length) void Promise.resolve(drainOutbox?.()).catch(() => {});
    } catch {
      // A notification failure must never fail the action that caused it.
    }
  }

  /**
   * Keep only the latest notification for one lab booking. The new status
   * replaces the previous one, so an old "Prélèvement demandé" or "Échantillon
   * reçu" never sits next to the result or the cancellation.
   */
  function replaceLabNotification(phone, bookingId, title, text, status, route = '/labs') {
    ensureCollections();
    const target = normalizePhone(phone) || phone;
    const oldIds = new Set(
      store()
        .patientNotifications.filter(
          (item) => item.patientPhone === target && item.labBookingId === bookingId,
        )
        .map((item) => item.id),
    );
    notifyPatient(phone, title, text, 'lab', route, { labBookingId: bookingId, status });
    if (oldIds.size) {
      store().patientNotifications = store().patientNotifications.filter(
        (item) => !oldIds.has(item.id),
      );
    }
  }

  /**
   * An in-app update in the patient's Messages, in the conversation with the
   * lab, pharmacy or doctor it concerns. Push alone is not enough: most
   * patients have no registered device, so the update must also be visible
   * in the app.
   */
  function postUpdateMessage(phone, clinicianId, text, meta = {}) {
    if (!phone || !clinicianId || !findClinicianById(clinicianId)) return;
    ensureMessages();
    store().messages.unshift({
      id: randomUUID(),
      threadId: threadIdFor(phone, clinicianId),
      clinicianId,
      patientPhone: phone,
      sender: 'clinician',
      body: text,
      kind: 'update',
      meta,
      createdAt: new Date().toISOString(),
      readAt: null,
    });
  }

  function listPatientNotifications(phone, limit = 50) {
    ensureCollections();
    const target = normalizePhone(phone) || phone;
    return store()
      .patientNotifications.filter((item) => item.patientPhone === target)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, Math.min(Math.max(Number(limit) || 50, 1), 100));
  }

  function markNotificationsRead(phone, id = '') {
    ensureCollections();
    const target = normalizePhone(phone) || phone;
    const nowIso = new Date().toISOString();
    let changed = false;
    for (const item of store().patientNotifications) {
      if (item.patientPhone !== target || item.readAt) continue;
      if (id && item.id !== id) continue;
      item.readAt = nowIso;
      changed = true;
    }
    if (changed) persist();
    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // Laboratory directory
  // -------------------------------------------------------------------------

  /** Accounts created before approvals existed count as approved. */
  function isApproved(clinician) {
    if (clinician?.closedAt) return false;
    return (clinician?.approval?.status || 'approved') === 'approved';
  }

  function labAccounts() {
    return Object.values(store().clinicians || {}).filter(
      (item) => item?.role === 'lab' && item.labProfile?.published && isApproved(item),
    );
  }

  function publicLabAccount(clinician, language = 'en') {
    const profile = clinician.labProfile || {};
    const codes = (profile.exams || []).map((item) => item.code);
    return {
      id: clinician.id,
      name: clinician.facility || clinician.fullName,
      source: 'samba',
      bookable: true,
      lat: profile.lat,
      lng: profile.lng,
      address: profile.address || '',
      city: profile.city || clinician.city || '',
      phone: profile.phone || clinician.phone || '',
      hours: profile.hours,
      hoursLabel: hoursLabel(profile.hours, language),
      homeCollection: Boolean(profile.homeCollection),
      exams: pricedExams(profile, codes),
      updatedAt: profile.updatedAt || null,
    };
  }

  function labReferenceFacility(id) {
    return (careFacilities || []).find(
      (item) => item.kind === 'lab' && item.id === String(id || ''),
    );
  }

  function publicReferenceLab(facility, language = 'en') {
    const profile = referenceLabProfile(facility);
    const codes = (profile?.exams || []).map((item) => item.code);
    return {
      id: facility.id,
      name: facility.name,
      source: 'reference',
      bookable: Boolean(profile),
      lat: profile?.lat ?? facility.lat ?? null,
      lng: profile?.lng ?? facility.lng ?? null,
      address: profile?.address || facility.address || '',
      city: profile?.city || facility.city || '',
      phone: profile?.phone || facility.phone || '',
      hours: profile?.hours || null,
      hoursLabel: profile ? hoursLabel(profile.hours, language) : facility.hours || '',
      homeCollection: false,
      exams: profile
        ? pricedExams(profile, codes)
        : (facility.exams || [])
            .map((code) => examByCode(code))
            .filter(Boolean)
            .map((exam) => ({
              code: exam.code,
              name: exam.name,
              nameFr: exam.nameFr,
              price: null,
              turnaroundHours: null,
              fasting: exam.fasting,
            })),
      updatedAt: profile?.updatedAt || null,
    };
  }

  function labDirectory(language) {
    const accounts = labAccounts().map((item) => publicLabAccount(item, language));
    const taken = new Set(accounts.map((item) => foldText(item.name)));
    const reference = (careFacilities || [])
      .filter((item) => item.kind === 'lab' && !taken.has(foldText(item.name)))
      .map((facility) => publicReferenceLab(facility, language));
    return [...accounts, ...reference];
  }

  /**
   * Labs for a set of exams, nearest first. Labs that do every requested exam
   * come before labs that do only some; labs that do none are left out.
   */
  function searchLabs({ exams, q, lat, lng, city, language = 'en', limit = 20 } = {}) {
    const codes = resolveExamCodes(exams || q || []);
    const origin = resolveOrigin({ lat, lng, city });
    const text = foldText(q);
    let labs = labDirectory(language).map((lab) => {
      const offered = new Set(lab.exams.map((item) => item.code));
      const covered = codes.filter((code) => offered.has(code));
      const priced = lab.exams.filter((item) => codes.includes(item.code));
      const total = priced.every((item) => item.price != null)
        ? priced.reduce((sum, item) => sum + item.price, 0)
        : null;
      return {
        ...lab,
        covers: covered,
        missing: codes.filter((code) => !offered.has(code)),
        totalPrice: codes.length && covered.length === codes.length ? total : null,
      };
    });
    if (codes.length) labs = labs.filter((lab) => lab.covers.length > 0);
    else if (text) {
      labs = labs.filter((lab) => foldText(`${lab.name} ${lab.city} ${lab.address}`).includes(text));
    }
    const sorted = sortByDistance(labs, origin).sort(
      (a, b) => a.missing.length - b.missing.length,
    );
    return {
      origin,
      exams: codes.map((code) => publicExam(examByCode(code))),
      labs: sorted.slice(0, Math.min(Math.max(Number(limit) || 20, 1), 50)),
    };
  }

  function labAccountById(id) {
    const clinician = findClinicianById(String(id || ''));
    return clinician?.role === 'lab' ? clinician : null;
  }

  /** A bookable lab: a Samba lab account or a listed reference lab. */
  function labTarget(id) {
    const lab = labAccountById(id);
    if (lab) {
      if (!lab.labProfile?.published || !isApproved(lab)) return null;
      return {
        id: lab.id,
        name: lab.facility || lab.fullName,
        profile: lab.labProfile,
        phone: lab.phone || '',
        reference: false,
        account: lab,
      };
    }
    const facility = labReferenceFacility(id);
    const profile = facility ? referenceLabProfile(facility) : null;
    if (!facility || !profile) return null;
    return {
      id: facility.id,
      name: facility.name,
      profile,
      phone: facility.phone || '',
      reference: true,
      facility,
    };
  }

  function takenLabSlots(labId) {
    ensureCollections();
    return store()
      .labBookings.filter((item) => item.labId === labId && ACTIVE_LAB_BOOKING.includes(item.status))
      .map((item) => item.when);
  }

  function labSlots(labId, day, now = Date.now()) {
    const lab = labTarget(labId);
    if (!lab) return null;
    return labSlotsFor(lab.profile, day, takenLabSlots(lab.id), now);
  }

  // -------------------------------------------------------------------------
  // Lab orders (as the patient sees them) and bookings
  // -------------------------------------------------------------------------

  function publicBooking(booking) {
    if (!booking) return null;
    return {
      id: booking.id,
      labId: booking.labId,
      labName: booking.labName,
      labAddress: booking.labAddress,
      labPhone: booking.labPhone,
      exams: booking.exams,
      totalPrice: booking.totalPrice,
      when: booking.when,
      status: booking.status,
      labOrderId: booking.labOrderId || null,
      prescriberName: booking.prescriberName || '',
      note: booking.note || '',
      resultRecordId: booking.resultRecordId || null,
      reportId: booking.reportId || null,
      sampleAt: booking.sampleAt || null,
      declineReason: booking.declineReason || '',
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
    };
  }

  function patientBookings(phone) {
    ensureCollections();
    return store()
      .labBookings.filter((item) => item.patientPhone === phone)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map(publicBooking);
  }

  function patientLabOrders(phone) {
    ensureLabOrders();
    ensureCollections();
    const bookings = store().labBookings.filter((item) => item.patientPhone === phone);
    return store()
      .labOrders.filter((item) => item.patientPhone === phone)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((order) => {
        const codes = Array.isArray(order.exams) && order.exams.length ? order.exams : matchExams(order.test);
        const booking =
          bookings.find((item) => item.labOrderId === order.id && ACTIVE_LAB_BOOKING.includes(item.status)) ||
          bookings.find((item) => item.labOrderId === order.id && item.status === 'completed') ||
          null;
        return {
          id: order.id,
          test: order.test,
          reason: order.reason || '',
          priority: order.priority || 'routine',
          status: order.status,
          clinicianName: order.clinicianName || '',
          facility: order.facility || '',
          createdAt: order.createdAt,
          exams: codes.map((code) => publicExam(examByCode(code))).filter(Boolean),
          booking: publicBooking(booking),
          resultRecordId: order.resultRecordId || null,
        };
      });
  }

  /**
   * Book a sample collection.
   * @returns {{ok:true,booking:object}|{ok:false,status:number,error:string}}
   */
  function createLabBooking(wallet, input = {}, now = Date.now()) {
    ensureCollections();
    ensureLabOrders();
    if (!wallet?.patient) return { ok: false, status: 404, error: 'No patient wallet yet. Register first.' };
    const phone = wallet.auth.phone;
    const lab = labTarget(input.labId);
    if (!lab) {
      const known = findClinicianById(String(input.labId || '')) || labReferenceFacility(input.labId);
      return known
        ? { ok: false, status: 409, error: `${known.name || known.facility || known.fullName} is not taking bookings right now.` }
        : { ok: false, status: 404, error: 'That laboratory was not found.' };
    }
    const labName = lab.name;
    const profile = lab.profile;

    let order = null;
    if (input.labOrderId) {
      order = store().labOrders.find((item) => item.id === String(input.labOrderId));
      if (!order || order.patientPhone !== phone) {
        return { ok: false, status: 404, error: 'That test order was not found in your wallet.' };
      }
      if (order.status !== 'pending') {
        return { ok: false, status: 409, error: 'That test order is already closed.' };
      }
      const already = store().labBookings.find(
        (item) => item.labOrderId === order.id && ACTIVE_LAB_BOOKING.includes(item.status),
      );
      if (already) {
        return { ok: false, status: 409, error: `This order is already booked at ${already.labName}.` };
      }
    }

    const requested = resolveExamCodes(
      input.exams && (!Array.isArray(input.exams) || input.exams.length)
        ? input.exams
        : order
          ? order.exams?.length ? order.exams : order.test
          : [],
    );
    if (!requested.length) return { ok: false, status: 400, error: 'Choose at least one exam.' };
    const exams = pricedExams(profile, requested);
    const notOffered = requested.filter((code) => !exams.some((item) => item.code === code));
    if (!exams.length || notOffered.length) {
      const names = notOffered.map((code) => examByCode(code)?.name || code).join(', ');
      return {
        ok: false,
        status: 409,
        error: `${labName} does not do: ${names}. Choose another laboratory for ${notOffered.length > 1 ? 'those exams' : 'that exam'}.`,
      };
    }

    const when = parseLocalWhen(input.when);
    if (!when) return { ok: false, status: 400, error: 'Choose a collection time.' };
    if (!isLabSlot(profile, when)) {
      return { ok: false, status: 400, error: 'Pick one of the laboratory\'s collection slots.' };
    }
    const duplicate = store().labBookings.find(
      (item) =>
        item.patientPhone === phone &&
        item.labId === lab.id &&
        item.when === when.toISOString() &&
        ACTIVE_LAB_BOOKING.includes(item.status),
    );
    if (duplicate) {
      return {
        ok: false,
        status: 409,
        error: 'You already have a lab visit at that laboratory and time.',
        booking: publicBooking(duplicate),
      };
    }
    const day = douala(when).day;
    const open = labSlotsFor(profile, day, takenLabSlots(lab.id), now);
    if (!open.includes(when.toISOString())) {
      return { ok: false, status: 409, error: 'That slot is full or has passed. Pick another time.' };
    }

    const status = lab.reference ? 'confirmed' : 'requested';
    const atIso = new Date(now).toISOString();
    const booking = {
      id: randomUUID(),
      patientPhone: phone,
      patientName: wallet.patient.fullName || 'Patient',
      patientSambaId: wallet.patient.sambaId || '',
      labId: lab.id,
      labName,
      labAddress: [profile.address, profile.city].filter(Boolean).join(', '),
      labPhone: profile.phone || lab.phone || '',
      exams,
      totalPrice: exams.reduce((sum, item) => sum + (item.price || 0), 0),
      when: when.toISOString(),
      status,
      labOrderId: order?.id || null,
      prescriberId: order?.clinicianId || null,
      prescriberName: order?.clinicianName || '',
      note: String(input.note || '').trim().slice(0, 240),
      createdBy: input.createdBy === 'companion' ? 'companion' : 'patient',
      createdAt: atIso,
      updatedAt: atIso,
      history: [
        { status: 'requested', at: atIso, by: 'patient' },
        ...(lab.reference ? [{ status: 'confirmed', at: atIso, by: 'system' }] : []),
      ],
    };
    store().labBookings.unshift(booking);
    if (order) order.bookingId = booking.id;
    addLog(
      wallet,
      wallet.patient.fullName,
      `Booked ${exams.map((item) => item.name).join(', ')} at ${booking.labName}`,
    );
    const fr = languageOf(wallet) === 'fr';
    const whenLabel = formatWhenLabel(booking.when, fr ? 'fr' : 'en');
    replaceLabNotification(
      phone,
      booking.id,
      fr ? (lab.reference ? 'Prélèvement confirmé' : 'Prélèvement demandé') : (lab.reference ? 'Lab visit confirmed' : 'Lab booking requested'),
      fr
        ? lab.reference
          ? `Votre prélèvement chez ${booking.labName} est confirmé pour le ${whenLabel}. Suivez-le dans Laboratoires.`
          : `${booking.labName} doit confirmer votre prélèvement du ${whenLabel}. Suivez-le dans Laboratoires.`
        : lab.reference
          ? `Your sample collection at ${booking.labName} is confirmed for ${whenLabel}. Follow it in Laboratories.`
          : `${booking.labName} must confirm your sample collection on ${whenLabel}. Follow it in Laboratories.`,
      status,
    );
    persist();
    return { ok: true, booking: publicBooking(booking) };
  }

  function cancelLabBooking(wallet, id) {
    ensureCollections();
    const booking = store().labBookings.find((item) => item.id === id);
    if (!booking || booking.patientPhone !== wallet.auth.phone) {
      return { ok: false, status: 404, error: 'Booking not found.' };
    }
    if (!['requested', 'confirmed'].includes(booking.status)) {
      return { ok: false, status: 409, error: 'This booking can no longer be cancelled.' };
    }
    booking.status = 'cancelled';
    booking.updatedAt = new Date().toISOString();
    booking.history.push({ status: 'cancelled', at: booking.updatedAt, by: 'patient' });
    const fr = languageOf(wallet) === 'fr';
    const examNames = booking.exams.map((item) => (fr ? item.nameFr || item.name : item.name)).join(', ');
    const whenLabel = formatWhenLabel(booking.when, fr ? 'fr' : 'en');
    replaceLabNotification(
      booking.patientPhone,
      booking.id,
      fr ? 'Prélèvement annulé' : 'Lab visit cancelled',
      fr
        ? `Votre prélèvement (${examNames}) chez ${booking.labName} du ${whenLabel} est annulé.`
        : `Your sample collection (${examNames}) at ${booking.labName} on ${whenLabel} was cancelled.`,
      'cancelled',
    );
    const updateText = fr
      ? `Votre prélèvement (${examNames}) du ${whenLabel} est annulé.`
      : `Your sample collection (${examNames}) on ${whenLabel} was cancelled.`;
    postUpdateMessage(booking.patientPhone, booking.labId, updateText, {
      labBookingId: booking.id,
      status: 'cancelled',
    });
    addLog(wallet, wallet.patient.fullName, `Cancelled lab booking at ${booking.labName}`);
    persist();
    return { ok: true, booking: publicBooking(booking) };
  }

  function sampleTakenAt(booking) {
    const received = (booking.history || []).find((item) => item.status === 'sample_received');
    if (received?.at) return received.at;
    const when = Date.parse(String(booking.when || ''));
    return Number.isFinite(when) && when <= Date.now() ? booking.when : null;
  }

  /** Laboratory side: confirm / decline / sample received / result. */
  async function labAction(clinician, bookingId, action, body = {}, uiLanguage = '') {
    ensureCollections();
    ensureLabOrders();
    const booking = store().labBookings.find((item) => item.id === bookingId);
    if (!booking || (booking.labId !== clinician.id && clinician.role !== 'admin')) {
      return { ok: false, status: 404, error: 'Booking not found in your queue.' };
    }
    const move = labTransition(booking, action);
    if (!move.ok) return move;
    const nowIso = new Date().toISOString();
    const wallet = walletByPhone(booking.patientPhone);
    const fr = languageOf(wallet) === 'fr';
    const whenLabel = formatWhenLabel(booking.when, fr ? 'fr' : 'en');
    const visitAt = Date.parse(String(booking.when || ''));
    if ((action === 'sample' || action === 'result') && Number.isFinite(visitAt) && Date.now() < visitAt) {
      // The error answers the laboratory user, so it follows the portal
      // language, not the patient's wallet language.
      const errorFr = uiLanguage ? uiLanguage === 'fr' : fr;
      const errorWhen = formatWhenLabel(booking.when, errorFr ? 'fr' : 'en');
      return {
        ok: false,
        status: 409,
        error: errorFr
          ? `Ce prélèvement est prévu le ${errorWhen}. Vous ne pouvez pas enregistrer l'échantillon ou les résultats avant cette heure.`
          : `This visit is booked for ${errorWhen}. You cannot record the sample or results before that time.`,
      };
    }

    if (action === 'result') {
      const parsed = normalizeLabResult(body);
      if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
      const pdf = decodeLabReport(body.attachment);
      if (!pdf.ok) return { ok: false, status: 400, error: pdf.error };
      if (!wallet?.patient) return { ok: false, status: 404, error: 'The patient wallet no longer exists.' };
      const { summary, values } = parsed.value;
      const valueSummary = values
        .map((item) => `${item.name} ${item.value}${item.unit ? ` ${item.unit}` : ''}`)
        .join(', ');
      // The list subtitle must always show the result value, not only the
      // lab's free-text note typed on top of it.
      const recordSummary = valueSummary && summary ? `${valueSummary} — ${summary}` : valueSummary || summary;
      const details = {};
      const flagLabel = { normal: 'Normal', low: 'Low', high: 'High', abnormal: 'Abnormal' };
      for (const item of values) {
        const flag = item.flag ? flagLabel[item.flag] || item.flag : '';
        details[item.name] = [item.value, item.unit].filter(Boolean).join(' ') +
          (item.range ? ` (ref ${item.range})` : '') +
          (flag ? ` [${flag}]` : '');
      }
      let reportId = null;
      if (pdf.file) {
        reportId = randomUUID();
        store().labReports.push({
          id: reportId,
          bookingId: booking.id,
          patientPhone: booking.patientPhone,
          labId: booking.labId,
          prescriberId: booking.prescriberId,
          name: pdf.file.name,
          mime: pdf.file.mime,
          bytes: pdf.file.bytes,
          data: pdf.file.data,
          createdAt: nowIso,
        });
        details.Report = fr
          ? `PDF joint (${pdf.file.name})`
          : `PDF attached (${pdf.file.name})`;
      }
      const title =
        booking.exams.map((item) => (fr ? item.nameFr || item.name : item.name)).join(', ') ||
        (fr ? 'Résultat de laboratoire' : 'Laboratory result');
      const sampleDate = booking.sampleAt || booking.when || nowIso;
      const record = {
        id: randomUUID(),
        kind: 'lab',
        title,
        subtitle: fr ? `Résultat de ${booking.labName}` : `Result from ${booking.labName}`,
        facility: booking.labName,
        actor: clinician.fullName || booking.labName,
        // The clinical date is the sample date; postedAt keeps the upload time.
        date: sampleDate,
        sampleAt: booking.sampleAt || booking.when || null,
        postedAt: nowIso,
        summary: recordSummary,
        hash: integrityHash({ summary, values, lab: booking.labId, booking: booking.id }),
        details,
        values,
        reportId,
        labBookingId: booking.id,
        labOrderId: booking.labOrderId || null,
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(record);
      booking.resultRecordId = record.id;
      booking.reportId = reportId;
      // Close the doctor's order so the prescriber sees the result arrive.
      if (booking.labOrderId) {
        const order = store().labOrders.find((item) => item.id === booking.labOrderId);
        if (order && order.status === 'pending') {
          order.status = 'completed';
          order.closedAt = nowIso;
          order.closedBy = clinician.id;
          order.resultRecordId = record.id;
          order.resultLab = booking.labName;
        }
      }
      addLog(wallet, record.actor, `Uploaded ${title}`);
      replaceLabNotification(
        booking.patientPhone,
        booking.id,
        fr ? 'Résultats disponibles' : 'Results ready',
        fr
          ? `Vos résultats de ${booking.labName} sont dans votre dossier Samba Health.`
          : `Your results from ${booking.labName} are in your Samba Health record.`,
        'completed',
        `/records/${record.id}`,
      );
    } else if (action === 'confirm') {
      replaceLabNotification(
        booking.patientPhone,
        booking.id,
        fr ? 'Prélèvement confirmé' : 'Lab visit confirmed',
        fr
          ? `${booking.labName} confirme votre prélèvement le ${whenLabel}.`
          : `${booking.labName} confirmed your sample collection on ${whenLabel}.`,
        'confirmed',
      );
    } else if (action === 'sample') {
      booking.sampleAt = nowIso;
      replaceLabNotification(
        booking.patientPhone,
        booking.id,
        fr ? 'Échantillon reçu' : 'Sample received',
        fr
          ? `${booking.labName} a reçu votre échantillon. Les résultats arrivent bientôt dans votre dossier.`
          : `${booking.labName} received your sample. The results will arrive in your record soon.`,
        'sample_received',
      );
    } else if (action === 'decline') {
      const reason = String(body.reason || '').trim().slice(0, 200);
      booking.declineReason = reason;
      replaceLabNotification(
        booking.patientPhone,
        booking.id,
        fr ? 'Prélèvement non confirmé' : 'Lab visit declined',
        fr
          ? `${booking.labName} ne peut pas vous recevoir${reason ? ` : ${reason}` : ''}. Choisissez un autre laboratoire dans Samba Health.`
          : `${booking.labName} cannot take this booking${reason ? `: ${reason}` : ''}. Choose another laboratory in Samba Health.`,
        'declined',
      );
    }
    booking.status = move.to;
    booking.updatedAt = nowIso;
    booking.history.push({ status: move.to, at: nowIso, by: clinician.id });
    const examNames = booking.exams.map((item) => (fr ? item.nameFr || item.name : item.name)).join(', ');
    const updateText = {
      confirm: fr
        ? `Votre prélèvement (${examNames}) est confirmé pour le ${whenLabel}.`
        : `Your sample collection (${examNames}) is confirmed for ${whenLabel}.`,
      decline: fr
        ? `Nous ne pouvons pas vous recevoir pour ${examNames}${booking.declineReason ? ` : ${booking.declineReason}` : ''}. Choisissez un autre laboratoire dans Samba Health.`
        : `We cannot take your booking for ${examNames}${booking.declineReason ? `: ${booking.declineReason}` : ''}. Please choose another laboratory in Samba Health.`,
      sample: fr
        ? `Nous avons bien reçu votre prélèvement (${examNames}). Vous serez prévenu dès que les résultats sont prêts.`
        : `We received your sample (${examNames}). You will be told as soon as the results are ready.`,
      result: fr
        ? `Vos résultats (${examNames}) sont prêts. Ouvrez Résultats d'examens dans votre dossier.`
        : `Your results (${examNames}) are ready. Open Test results in your record.`,
    }[action];
    if (updateText) {
      postUpdateMessage(booking.patientPhone, booking.labId, updateText, {
        labBookingId: booking.id,
        status: move.to,
        ...(booking.resultRecordId ? { recordId: booking.resultRecordId } : {}),
      });
    }
    if (wallet && action !== 'result') {
      addLog(wallet, clinician.fullName || booking.labName, `Lab booking ${move.to.replace('_', ' ')}`);
    }
    persist();
    return { ok: true, booking: { ...publicBooking(booking), patientName: booking.patientName, patientSambaId: booking.patientSambaId } };
  }

  // -------------------------------------------------------------------------
  // Pharmacies
  // -------------------------------------------------------------------------

  function pharmacyAccounts() {
    return Object.values(store().clinicians || {}).filter(
      (item) =>
        item?.role === 'pharmacist' && item.pharmacyProfile?.published && isApproved(item),
    );
  }

  function pharmacyDirectory(language = 'en') {
    const accounts = pharmacyAccounts().map((clinician) => {
      const profile = clinician.pharmacyProfile;
      return {
        id: clinician.id,
        name: clinician.facility || clinician.fullName,
        source: 'samba',
        lat: profile.lat,
        lng: profile.lng,
        address: profile.address || '',
        city: profile.city || clinician.city || '',
        phone: profile.phone || clinician.phone || '',
        hoursLabel: localizeHoursText(profile.hours || '', language),
        onDuty: Boolean(profile.onDuty),
        delivery: Boolean(profile.delivery),
        stockUpdatedAt: profile.stockUpdatedAt || null,
        profile,
      };
    });
    const taken = new Set(accounts.map((item) => foldText(item.name)));
    const reference = (careFacilities || [])
      .filter((item) => item.kind === 'pharmacy' && !taken.has(foldText(item.name)))
      .map((item) => ({
        id: item.id,
        name: item.name,
        source: 'reference',
        lat: item.lat ?? null,
        lng: item.lng ?? null,
        address: item.address || '',
        city: item.city || '',
        phone: item.phone || '',
        hoursLabel: localizeHoursText(item.hours || '', language),
        onDuty: /24/.test(String(item.hours || '')),
        delivery: item.delivery === true,
        stockUpdatedAt: null,
        profile: Array.isArray(item.stock) && item.stock.length ? { stock: item.stock } : null,
      }));
    return [...accounts, ...reference];
  }

  /**
   * Pharmacies near the patient with the stock status of one medicine.
   * Nearest first; a pharmacy that reports it out of stock goes last.
   */
  function searchPharmacies({ medication, lat, lng, city, language = 'en', limit = 15 } = {}) {
    const origin = resolveOrigin({ lat, lng, city });
    const name = String(medication || '').trim();
    const list = pharmacyDirectory(language).map(({ profile, ...pharmacy }) => {
      const stock = name && profile ? stockFor(profile, name) : { status: 'unknown', price: null, matched: null };
      return { ...pharmacy, availability: stock.status, price: stock.price, matchedStockName: stock.matched };
    });
    const sorted = sortByDistance(list, origin).sort(
      (a, b) => (a.availability === 'out' ? 1 : 0) - (b.availability === 'out' ? 1 : 0),
    );
    return {
      origin,
      medication: name ? lookupMedication(name) : null,
      pharmacies: sorted.slice(0, Math.min(Math.max(Number(limit) || 15, 1), 50)),
      availabilityRank: STOCK_RANK,
    };
  }

  function pharmacyForRefill(id) {
    if (!id) return null;
    const pharmacy = pharmacyDirectory().find((item) => item.id === String(id));
    if (!pharmacy) return null;
    return {
      id: pharmacy.id,
      name: pharmacy.name,
      address: [pharmacy.address, pharmacy.city].filter(Boolean).join(', '),
      phone: pharmacy.phone,
      source: pharmacy.source,
    };
  }

  function findRefillRecord(wallet, input = {}) {
    const records = (wallet.records || []).filter((item) => item.kind === 'prescription');
    let record = input.recordId ? records.find((item) => item.id === String(input.recordId)) : null;
    if (!record && input.medication) {
      const wanted = foldText(input.medication);
      const med = findMedication(input.medication);
      record =
        records.find((item) => foldText(item.title).includes(wanted) || wanted.includes(foldText(item.title))) ||
        (med ? records.find((item) => findMedication(item.title)?.id === med.id) : null) ||
        null;
    }
    return record || null;
  }

  /**
   * The doctor who wrote the prescription, so the refill goes to the right
   * conversation. Match the name shown on the record first (the patient sees
   * "prescribed by X"), then the stored clinician id, then the care team.
   */
  function prescriberForRecord(wallet, record) {
    const clean = (value) =>
      foldText(String(value || ''))
        .replace(/^(dr|doctor|docteur)\.?\s+/, '')
        .trim();
    const actorName = clean(record.actor || record.details?.Clinician || '');
    const doctors = Object.values(store().clinicians || {}).filter(
      (item) => item?.role === 'doctor' && !item.closedAt,
    );
    const byName = actorName
      ? doctors.find((item) => clean(item.fullName) === actorName) ||
        doctors.find((item) => {
          const full = clean(item.fullName);
          return full && (full.includes(actorName) || actorName.includes(full));
        })
      : null;
    if (byName) return byName;
    const storedId = String(record.details?.ClinicianId || record.clinicianId || '');
    const stored = storedId ? findClinicianById(storedId) : null;
    if (stored && !stored.closedAt && ['doctor', 'admin'].includes(stored.role)) return stored;
    const team = patientCareTeam(wallet.auth.phone) || [];
    const teamDoctor = team.find((item) => item.role === 'doctor') || team.find((item) => findClinicianById(item.id));
    if (teamDoctor?.id) return findClinicianById(teamDoctor.id) || teamDoctor;
    return (
      Object.values(store().clinicians || {}).find(
        (item) => item?.role === 'doctor' && !item.closedAt && isApproved(item),
      ) || null
    );
  }

  /**
   * Create a refill request, optionally attached to a pharmacy.
   * `medication` (free text) is accepted when no `recordId` is given, so the
   * assistant can say "refill my Amlor" and still reach the right record.
   */
  function createRefill(wallet, input = {}) {
    if (!wallet?.patient) return { ok: false, status: 404, error: 'No patient wallet yet. Register first.' };
    ensureRefills();
    const record = findRefillRecord(wallet, input);
    if (!record) {
      return {
        ok: false,
        status: 404,
        error: input.medication
          ? `${input.medication} is not one of the prescriptions in your wallet, so it cannot be refilled here. Ask your doctor to prescribe it.`
          : 'Choose a medication from your wallet to refill.',
      };
    }
    if (String(record.details?.Status || '').toLowerCase() === 'stopped') {
      return {
        ok: false,
        status: 409,
        error: `${record.title} has been stopped by your doctor and cannot be refilled. Contact your care team if you think this is a mistake.`,
      };
    }
    const s = store();
    const pending = s.refillRequests.find(
      (item) => item.patientPhone === wallet.auth.phone && item.recordId === record.id && item.status === 'pending',
    );
    if (pending) return { ok: false, status: 409, error: 'A refill request for this medicine is already pending.' };
    let pharmacy = null;
    if (input.pharmacyId) {
      pharmacy = pharmacyForRefill(input.pharmacyId);
      if (!pharmacy) return { ok: false, status: 404, error: 'That pharmacy was not found.' };
    }
    const prescriber = prescriberForRecord(wallet, record);
    const request = {
      id: randomUUID(),
      patientPhone: wallet.auth.phone,
      patientName: wallet.patient.fullName,
      patientSambaId: wallet.patient.sambaId,
      recordId: record.id,
      medication: record.title,
      dose: record.subtitle || record.details?.Dose || '',
      facility: record.facility || '',
      prescribedBy: record.actor || prescriber?.fullName || '',
      note: String(input.note || '').trim().slice(0, 240),
      pharmacyId: pharmacy?.id || null,
      pharmacyName: pharmacy?.name || '',
      pharmacyAddress: pharmacy?.address || '',
      pharmacyPhone: pharmacy?.phone || '',
      delivery: input.delivery === true,
      status: 'pending',
      requestedAt: new Date().toISOString(),
      decidedAt: null,
      decidedBy: null,
    };
    s.refillRequests.unshift(request);
    const fr = languageOf(wallet) === 'fr';
    const where = pharmacy
      ? fr
        ? ` à ${pharmacy.name}${request.delivery ? ' (livraison demandée)' : ''}`
        : ` to ${pharmacy.name}${request.delivery ? ' (delivery requested)' : ''}`
      : '';
    const prescriberId = prescriber?.id || '';
    const refillMeta = { refillId: request.id, status: 'pending' };
    if (prescriberId) {
      postUpdateMessage(
        wallet.auth.phone,
        prescriberId,
        fr
          ? `Demande de renouvellement envoyée pour ${record.title}${where}.`
          : `Refill request sent for ${record.title}${where}.`,
        refillMeta,
      );
    }
    if (pharmacy?.source === 'samba' && pharmacy.id !== prescriberId) {
      postUpdateMessage(
        wallet.auth.phone,
        pharmacy.id,
        fr
          ? `Votre demande de renouvellement pour ${record.title} est arrivée à la pharmacie${request.delivery ? ' (livraison demandée)' : ''}. Nous vous prévenons dès qu'elle est prête.`
          : `Your refill request for ${record.title} reached the pharmacy${request.delivery ? ' (delivery requested)' : ''}. We will tell you when it is ready.`,
        refillMeta,
      );
    }
    request.prescriberId = prescriberId || null;
    addLog(
      wallet,
      wallet.patient.fullName,
      `Requested refill for ${record.title}${pharmacy ? ` at ${pharmacy.name}` : ''}`,
    );
    notifyPatient(
      wallet.auth.phone,
      fr ? 'Demande de renouvellement envoyée' : 'Refill request sent',
      fr
        ? `Votre demande pour ${record.title}${pharmacy ? ` chez ${pharmacy.name}` : ''} attend une réponse. Vous pouvez la retirer dans Médicaments.`
        : `Your request for ${record.title}${pharmacy ? ` at ${pharmacy.name}` : ''} is waiting for an answer. You can withdraw it in Medications.`,
      'refill',
      '/medications',
      { refillId: request.id },
    );
    persist();
    return { ok: true, refillRequest: request };
  }

  /** The patient withdraws a refill request nobody has decided yet. */
  function cancelRefill(wallet, id) {
    ensureRefills();
    const request = store().refillRequests.find((item) => item.id === String(id || ''));
    if (!request || request.patientPhone !== wallet?.auth?.phone) {
      return { ok: false, status: 404, error: 'Refill request not found.' };
    }
    if (request.status !== 'pending') {
      return { ok: false, status: 409, error: 'This refill request was already handled and can no longer be withdrawn.' };
    }
    const nowIso = new Date().toISOString();
    request.status = 'cancelled';
    request.cancelledAt = nowIso;
    request.cancelledBy = 'patient';
    request.decidedAt = nowIso;
    request.decidedBy = 'patient';
    addLog(wallet, wallet.patient?.fullName || 'Patient', `Withdrew refill request for ${request.medication}`);
    const fr = languageOf(wallet) === 'fr';
    // Replace the old "request sent" notice instead of stacking a second one,
    // so the notification list never asks about a refill that was withdrawn.
    ensureCollections();
    const target = normalizePhone(wallet.auth.phone) || wallet.auth.phone;
    const old = store().patientNotifications.filter(
      (item) => item.patientPhone === target && item.refillId === request.id,
    );
    for (const item of old) {
      item.title = fr ? 'Demande de renouvellement retirée' : 'Refill request withdrawn';
      item.body = fr
        ? `Votre demande pour ${request.medication} a été retirée.`
        : `Your request for ${request.medication} was withdrawn.`;
      item.status = 'cancelled';
      item.createdAt = nowIso;
      item.readAt = item.readAt || nowIso;
    }
    if (!old.length) {
      notifyPatient(
        wallet.auth.phone,
        fr ? 'Demande de renouvellement retirée' : 'Refill request withdrawn',
        fr
          ? `Votre demande pour ${request.medication} a été retirée.`
          : `Your request for ${request.medication} was withdrawn.`,
        'refill',
        '/medications',
        { refillId: request.id, status: 'cancelled' },
      );
    }
    for (const message of store().messages || []) {
      if (message.meta?.refillId === request.id) {
        message.meta = { ...message.meta, status: 'cancelled' };
      }
    }
    persist();
    return { ok: true, refillRequest: request };
  }

  // -------------------------------------------------------------------------
  // Doctor visits and messages (used by the assistant)
  // -------------------------------------------------------------------------

  /** Same rules as POST /v1/appointments: opens an availability chat. */
  function bookDoctorVisit(wallet, input = {}) {
    if (!wallet?.patient) return { ok: false, status: 404, error: 'No patient wallet yet. Register first.' };
    const clinicianId = String(input.clinicianId || '').trim();
    const reason = String(input.reason || 'Consultation').trim().slice(0, 200) || 'Consultation';
    const when = parseLocalWhen(input.when);
    if (!clinicianId) return { ok: false, status: 400, error: 'Select a doctor to book.' };
    if (!when) return { ok: false, status: 400, error: 'Choose a preferred appointment date and time.' };
    if (when.getTime() < Date.now() - 5 * 60 * 1000) {
      return { ok: false, status: 400, error: 'Pick a time in the future.' };
    }
    const clinician = findClinicianById(clinicianId);
    if (!clinician || clinician.role !== 'doctor') {
      return { ok: false, status: 404, error: 'That doctor profile was not found.' };
    }
    ensureAppointments();
    const phone = wallet.auth.phone;
    const existing = activeNegotiation(phone, clinician.id);
    if (existing) {
      return {
        ok: false,
        status: 409,
        error: 'You already have an open availability chat with this doctor. Continue negotiating there.',
        threadId: existing.threadId || threadIdFor(phone, clinician.id),
        appointmentId: existing.id,
      };
    }
    const displayName = clinicianDisplayNameLocal(clinician);
    const insideHours = isWithinAvailability(normalizeAvailability(clinician.availability), when);
    const threadId = threadIdFor(phone, clinician.id);
    const appointment = {
      id: randomUUID(),
      patientPhone: phone,
      patientName: wallet.patient.fullName,
      patientSambaId: wallet.patient.sambaId || '',
      clinicianId: clinician.id,
      clinician: displayName,
      facility: clinician.facility || 'Clinic',
      specialty: clinician.specialty || '',
      city: clinician.city || '',
      when: when.toISOString(),
      reason,
      status: 'negotiating',
      bookedAt: new Date().toISOString(),
      decidedAt: null,
      threadId,
    };
    store().appointments.unshift(appointment);
    syncWalletAppointment(phone);
    const fr = languageOf(wallet) === 'fr';
    const whenLabel = formatWhenLabel(appointment.when, fr ? 'fr' : 'en');
    const outsideNote = insideHours
      ? ''
      : fr
        ? " Cette heure est en dehors des heures de consultation du médecin ; convenez d'un autre créneau dans la discussion."
        : " This preferred time sits outside the doctor's published clinic hours, so please agree on another slot in chat.";
    const message = postAvailabilityMessage({
      patientPhone: phone,
      clinicianId: clinician.id,
      sender: 'patient',
      appointmentId: appointment.id,
      action: 'propose',
      when: appointment.when,
      body: fr
        ? `Je souhaite réserver une visite le ${whenLabel}. Motif : ${reason}.${outsideNote} Pouvons-nous convenir d'un horaire qui vous convient ?`
        : `I would like to book a visit for ${whenLabel}. Reason: ${reason}.${outsideNote} Can we agree on a time that works for you?`,
    });
    addLog(wallet, wallet.patient.fullName, `Opened availability chat with ${displayName}`);
    persist();
    return { ok: true, appointment, threadId, message: publicMessage(message), insideHours };
  }

  /**
   * The patient's answer to an appointment reminder.
   * confirm    -> the patient confirms attendance (visit stays approved)
   * reschedule -> the visit goes back to negotiation at the proposed time
   */
  function respondToAppointment(wallet, appointmentId, input = {}) {
    ensureAppointments();
    ensureMessages();
    const appointment = store().appointments.find((item) => item.id === appointmentId);
    if (!appointment || appointment.patientPhone !== wallet?.auth?.phone) {
      return { ok: false, status: 404, error: 'Appointment not found.' };
    }
    if (appointment.status !== 'approved') {
      // The visit was cancelled or moved after this reminder was sent: hide the
      // stale Confirm / Propose buttons on every reminder for it.
      let changed = false;
      for (const message of store().messages || []) {
        if (message.kind === 'reminder' && message.meta?.appointmentId === appointment.id) {
          if (Array.isArray(message.meta.actions) && message.meta.actions.length) {
            message.meta = { ...message.meta, actions: [], cancelled: true, staleAt: new Date().toISOString() };
            changed = true;
          }
        }
      }
      if (changed) persist();
      return {
        ok: false,
        status: 409,
        error: 'This visit is no longer confirmed, so this reminder is inactive. Open Messages to see the latest status.',
      };
    }
    const action = String(input.action || '').toLowerCase();
    const markReminders = (response) => {
      for (const message of store().messages) {
        if (message.kind === 'reminder' && message.meta?.appointmentId === appointment.id) {
          message.meta = {
            ...message.meta,
            response,
            actions: [],
            respondedAt: new Date().toISOString(),
          };
        }
      }
    };
    if (action === 'confirm') {
      appointment.patientConfirmedAt = new Date().toISOString();
      markReminders('confirmed');
      const fr = languageOf(wallet) === 'fr';
      const whenLabel = formatWhenLabel(appointment.when, fr ? 'fr' : 'en');
      for (const item of store().patientNotifications || []) {
        if (item.appointmentId !== appointment.id) continue;
        item.title = fr ? 'Présence confirmée' : 'Attendance confirmed';
        item.body = fr
          ? `Vous avez confirmé votre présence au rendez-vous avec ${appointment.clinician} le ${whenLabel}.`
          : `You confirmed you will come to your visit with ${appointment.clinician} on ${whenLabel}.`;
        item.createdAt = appointment.patientConfirmedAt;
        item.readAt = item.readAt || appointment.patientConfirmedAt;
      }
      const message = postAvailabilityMessage({
        patientPhone: appointment.patientPhone,
        clinicianId: appointment.clinicianId,
        sender: 'patient',
        appointmentId: appointment.id,
        action: 'attend',
        when: appointment.when,
        body: fr ? `Je confirme ma présence le ${whenLabel}.` : `I confirm I will come on ${whenLabel}.`,
      });
      addLog(wallet, wallet.patient.fullName, `Confirmed attendance for ${appointment.when}`);
      persist();
      return { ok: true, appointment, message: publicMessage(message) };
    }
    if (action === 'reschedule') {
      const when = parseLocalWhen(input.when);
      if (!when || when.getTime() < Date.now() + 5 * 60 * 1000) {
        return { ok: false, status: 400, error: 'Suggest a new time in the future.' };
      }
      const previous = appointment.when;
      appointment.status = 'negotiating';
      appointment.when = when.toISOString();
      appointment.patientConfirmedAt = null;
      markReminders('reschedule');
      const note = String(input.note || '').trim().slice(0, 200);
      const fr = languageOf(wallet) === 'fr';
      const previousLabel = formatWhenLabel(previous, fr ? 'fr' : 'en');
      const nextLabel = formatWhenLabel(appointment.when, fr ? 'fr' : 'en');
      const message = postAvailabilityMessage({
        patientPhone: appointment.patientPhone,
        clinicianId: appointment.clinicianId,
        sender: 'patient',
        appointmentId: appointment.id,
        action: 'propose',
        when: appointment.when,
        body: fr
          ? `Je ne peux plus venir le ${previousLabel}. Pouvons-nous déplacer la visite au ${nextLabel} ?${note ? ` ${note}` : ''}`
          : `I can no longer come on ${previousLabel}. Could we move the visit to ${nextLabel}?${note ? ` ${note}` : ''}`,
      });
      syncWalletAppointment(appointment.patientPhone);
      addLog(wallet, wallet.patient.fullName, `Asked to move visit to ${appointment.when}`);
      persist();
      return { ok: true, appointment, message: publicMessage(message) };
    }
    return { ok: false, status: 400, error: 'Action must be confirm or reschedule.' };
  }

  /** Send a message to one of the patient's doctors (assistant escalation). */
  function messageDoctor(wallet, input = {}) {
    const phone = wallet?.auth?.phone;
    const text = String(input.text || '').trim().slice(0, 2000);
    if (!phone || text.length < 2) return { ok: false, status: 400, error: 'Write the message first.' };
    let clinicianId = String(input.clinicianId || '').trim();
    if (!clinicianId) {
      const team = (patientCareTeam(phone) || []).filter((item) => item.role === 'doctor');
      clinicianId = team[0]?.id || wallet.appointment?.clinicianId || '';
    }
    if (!clinicianId || !canPatientMessageClinician(phone, clinicianId)) {
      return {
        ok: false,
        status: 403,
        error: 'There is no doctor you can message yet. Book a visit or share your record with a doctor first.',
      };
    }
    ensureMessages();
    const message = {
      id: randomUUID(),
      threadId: threadIdFor(phone, clinicianId),
      clinicianId,
      patientPhone: phone,
      sender: 'patient',
      body: text,
      kind: 'chat',
      meta: input.viaCompanion ? { via: 'companion' } : null,
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    store().messages.unshift(message);
    persist();
    const clinician = findClinicianById(clinicianId);
    return {
      ok: true,
      threadId: message.threadId,
      doctor: clinician ? clinicianDisplayNameLocal(clinician) : '',
      message: publicMessage(message),
    };
  }

  // -------------------------------------------------------------------------
  // Personal reminders
  // -------------------------------------------------------------------------

  function publicReminder(item) {
    return {
      id: item.id,
      kind: item.kind,
      text: item.text,
      time: item.time,
      repeat: item.repeat,
      date: item.date || '',
      nextAt: item.nextAt,
      active: item.active,
      createdBy: item.createdBy,
      createdAt: item.createdAt,
      lastSentAt: item.lastSentAt || null,
    };
  }

  function listReminders(phone) {
    ensureCollections();
    return store()
      .patientReminders.filter((item) => item.patientPhone === phone && item.active)
      .sort((a, b) => String(a.nextAt).localeCompare(String(b.nextAt)))
      .map(publicReminder);
  }

  function createReminder(wallet, input = {}, createdBy = 'patient') {
    ensureCollections();
    const parsed = normalizeReminderInput(input);
    if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
    const phone = wallet.auth.phone;
    const mine = store().patientReminders.filter((item) => item.patientPhone === phone && item.active);
    if (mine.length >= 30) {
      return { ok: false, status: 409, error: 'You already have 30 reminders. Delete one first.' };
    }
    const duplicate = mine.find(
      (item) => foldText(item.text) === foldText(parsed.value.text) && item.time === parsed.value.time,
    );
    if (duplicate) return { ok: true, reminder: publicReminder(duplicate), duplicate: true };
    const reminder = {
      id: randomUUID(),
      patientPhone: phone,
      ...parsed.value,
      active: true,
      createdBy: createdBy === 'companion' ? 'companion' : 'patient',
      createdAt: new Date().toISOString(),
      lastSentAt: null,
    };
    store().patientReminders.push(reminder);
    addLog(wallet, wallet.patient?.fullName || 'Patient', `Set a reminder: ${reminder.text} at ${reminder.time}`);
    persist();
    return { ok: true, reminder: publicReminder(reminder) };
  }

  function deleteReminder(wallet, id) {
    ensureCollections();
    const reminder = store().patientReminders.find((item) => item.id === id);
    if (!reminder || reminder.patientPhone !== wallet.auth.phone || !reminder.active) {
      return { ok: false, status: 404, error: 'Reminder not found.' };
    }
    reminder.active = false;
    reminder.deletedAt = new Date().toISOString();
    persist();
    return { ok: true };
  }

  /** Deliver due personal reminders by push; daily ones roll to tomorrow. */
  async function runPersonalReminderSweep(now = Date.now()) {
    ensureCollections();
    const report = { due: 0, queued: 0 };
    let changed = false;
    for (const reminder of store().patientReminders) {
      if (!reminder.active || Date.parse(reminder.nextAt) > now) continue;
      report.due += 1;
      const wallet = walletByPhone(reminder.patientPhone);
      const fr = languageOf(wallet) === 'fr';
      const tokens = ensurePushTokens().filter(
        (item) => normalizePhone(item.patientPhone) === reminder.patientPhone && item.token,
      );
      for (const item of tokens) {
        queueOutbox({
          channel: 'push',
          to: item.token,
          subject: fr ? 'Rappel Samba Health' : 'Samba Health reminder',
          text: reminder.text,
          kind: 'reminder',
          walletPhone: reminder.patientPhone,
          actor: 'Samba Health',
        });
        report.queued += 1;
      }
      // A one-off reminder with no app installed falls back to one SMS.
      if (!tokens.length && reminder.repeat === 'once') {
        queueOutbox({
          channel: 'sms',
          to: reminder.patientPhone,
          text: `${fr ? 'Rappel Samba Health' : 'Samba Health reminder'}: ${reminder.text}`,
          kind: 'reminder',
          walletPhone: reminder.patientPhone,
          actor: 'Samba Health',
        });
        report.queued += 1;
      }
      try {
        ensureCollections();
        store().patientNotifications.unshift({
          id: randomUUID(),
          patientPhone: reminder.patientPhone,
          title: fr ? 'Rappel Samba Health' : 'Samba Health reminder',
          body: reminder.text,
          kind: reminder.kind || 'custom',
          route: '/reminders',
          createdAt: new Date(now).toISOString(),
          readAt: null,
        });
      } catch {
        // The notification feed is best effort; the reminder is still marked sent.
      }
      reminder.lastSentAt = new Date(now).toISOString();
      if (reminder.repeat === 'daily') {
        let next = Date.parse(reminder.nextAt);
        while (next <= now) next += DAY_MS;
        reminder.nextAt = new Date(next).toISOString();
      } else {
        reminder.active = false;
      }
      changed = true;
    }
    if (changed) {
      persist();
      if (report.queued) await Promise.resolve(drainOutbox?.()).catch(() => {});
    }
    return report;
  }

  // -------------------------------------------------------------------------
  // Proactive nudges (companion screen)
  // -------------------------------------------------------------------------

  function nudgesFor(wallet, now = Date.now()) {
    const phone = wallet?.auth?.phone;
    if (!phone || !wallet.patient) return [];
    const fr = languageOf(wallet) === 'fr';
    const nudges = [];
    ensureAppointments();

    const upcoming = store()
      .appointments.filter(
        (item) =>
          item.patientPhone === phone &&
          item.status === 'approved' &&
          Date.parse(item.when) > now &&
          Date.parse(item.when) - now <= 14 * DAY_MS,
      )
      .sort((a, b) => String(a.when).localeCompare(String(b.when)))[0];
    if (upcoming) {
      nudges.push({
        id: `visit-${upcoming.id}`,
        kind: 'appointment',
        title: fr ? 'Visite à venir' : 'Upcoming visit',
        body: fr
          ? `${upcoming.clinician} le ${formatWhenLabel(upcoming.when, 'fr')}.${upcoming.patientConfirmedAt ? ' Présence confirmée.' : ' Confirmez votre présence.'}`
          : `${upcoming.clinician} on ${formatWhenLabel(upcoming.when, 'en')}.${upcoming.patientConfirmedAt ? ' Attendance confirmed.' : ' Please confirm you will come.'}`,
        route: `/messages/${encodeURIComponent(upcoming.threadId || threadIdFor(phone, upcoming.clinicianId))}`,
        prompt: fr ? 'Quand est mon prochain rendez-vous ?' : 'When is my next appointment?',
      });
    }

    for (const order of patientLabOrders(phone)) {
      if (order.status !== 'pending') continue;
      const names = order.exams.length
        ? order.exams.map((exam) => (fr ? exam.nameFr : exam.name)).join(', ')
        : order.test;
      if (!order.booking) {
        nudges.push({
          id: `order-${order.id}`,
          kind: 'lab_order',
          title: fr ? 'Examen à faire' : 'Test to do',
          body: fr
            ? `${order.clinicianName || 'Votre médecin'} a demandé : ${names}. Avez-vous fait votre examen ?`
            : `${order.clinicianName || 'Your doctor'} ordered: ${names}. Have you done your test yet?`,
          route: `/labs?order=${encodeURIComponent(order.id)}`,
          prompt: fr
            ? `Trouve un laboratoire près de moi pour : ${names}`
            : `Find a laboratory near me for: ${names}`,
        });
      }
      if (nudges.length >= 3) break;
    }

    ensureCollections();
    const fresh = store()
      .labBookings.filter(
        (item) =>
          item.patientPhone === phone &&
          item.status === 'completed' &&
          item.resultRecordId &&
          now - Date.parse(item.updatedAt) <= 7 * DAY_MS,
      )
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    if (fresh) {
      nudges.push({
        id: `result-${fresh.id}`,
        kind: 'lab_result',
        title: fr ? 'Résultats disponibles' : 'Results ready',
        body: fr ? `Vos résultats de ${fresh.labName} sont arrivés.` : `Your results from ${fresh.labName} have arrived.`,
        route: `/records/${encodeURIComponent(fresh.resultRecordId)}`,
        prompt: fr ? 'Explique-moi mes derniers résultats' : 'Explain my latest results',
      });
    }

    const reminders = listReminders(phone);
    const med = (wallet.records || []).find(
      (item) =>
        item.kind === 'prescription' &&
        !reminders.some((reminder) => reminder.kind === 'medication' && foldText(reminder.text).includes(foldText(item.title).split(' ')[0])),
    );
    if (med && nudges.length < 4) {
      nudges.push({
        id: `med-${med.id}`,
        kind: 'medication',
        title: fr ? 'Rappel de médicament' : 'Medicine reminder',
        body: fr
          ? `Voulez-vous un rappel quotidien pour ${med.title} ?`
          : `Would you like a daily reminder for ${med.title}?`,
        route: '/reminders',
        prompt: fr
          ? `Rappelle-moi de prendre ${med.title} tous les jours à 20:00`
          : `Remind me to take ${med.title} every day at 20:00`,
      });
    }
    return nudges.slice(0, 4);
  }

  // -------------------------------------------------------------------------
  // AI companion actions — same rules as the app, scoped to one wallet
  // -------------------------------------------------------------------------

  function companionActions(wallet, { lat, lng } = {}) {
    const near = { lat, lng, city: wallet?.patient?.city };
    const language = languageOf(wallet);
    const lang = language === 'fr' ? 'fr' : 'en';
    const fail = (result) => ({ ok: false, error: result.error });
    return {
      get_my_lab_orders: async () => ({
        labOrders: patientLabOrders(wallet.auth.phone),
        labBookings: patientBookings(wallet.auth.phone).slice(0, 10),
      }),
      get_my_reminders: async () => ({ reminders: listReminders(wallet.auth.phone) }),
      lookup_medication: async ({ name }) => {
        const result = lookupMedication(name);
        if (result?.inCatalog === false) {
          const fr = language === 'fr';
          return {
            ...result,
            suggest: [
              {
                type: 'message',
                label: fr ? 'Écrire à mon médecin' : 'Message my doctor',
                prompt: fr
                  ? `Envoie un message à mon médecin pour lui demander s'il peut prescrire ${name} ou un équivalent du catalogue.`
                  : `Send my doctor a message asking whether ${name} or a catalog equivalent can be prescribed.`,
              },
              {
                type: 'refill',
                label: fr ? `Pharmacies pour ${name}` : `Pharmacies for ${name}`,
                prompt: fr ? `Trouve des pharmacies près de moi qui ont ${name}` : `Find pharmacies near me that have ${name}`,
              },
            ],
          };
        }
        return result;
      },
      check_interactions: async ({ medications }) => {
        const own = (wallet.records || [])
          .filter((item) => item.kind === 'prescription')
          .map((item) => item.title);
        const extra = Array.isArray(medications) ? medications.map(String) : [];
        return checkInteractions([...own, ...extra]);
      },
      search_labs: async ({ exams, city }) => {
        const result = searchLabs({ exams, ...near, city: city || near.city, language, limit: 5 });
        return {
          ok: true,
          origin: result.origin?.source || 'none',
          exams: result.exams,
          labs: result.labs.map((lab) => ({
            id: lab.id,
            name: lab.name,
            bookable: lab.bookable,
            distanceKm: lab.distanceKm,
            address: [lab.address, lab.city].filter(Boolean).join(', '),
            phone: lab.phone,
            hours: lab.hoursLabel,
            covers: lab.covers,
            missing: lab.missing,
            totalPriceFcfa: lab.totalPrice,
          })),
          suggest: result.labs
            .filter((lab) => lab.bookable && lab.missing.length === 0)
            .slice(0, 2)
            .map((lab) => ({
              type: 'lab_booking',
              label: language === 'fr' ? `Réserver chez ${lab.name}` : `Book at ${lab.name}`,
              prompt:
                language === 'fr'
                  ? `Réserve mes examens (${result.exams.map((e) => e.code).join(', ')}) chez ${lab.name} (id ${lab.id}) au prochain créneau libre.`
                  : `Book my tests (${result.exams.map((e) => e.code).join(', ')}) at ${lab.name} (id ${lab.id}) at the next free slot.`,
            })),
        };
      },
      get_lab_slots: async ({ lab_id, date }) => {
        const slots = labSlots(lab_id, date);
        if (!slots) return { ok: false, error: 'That laboratory does not take bookings on Samba Health.' };
        return { labId: lab_id, date, slots: slots.slice(0, 12).map((iso) => ({ iso, local: douala(iso).time })) };
      },
      book_lab_visit: async ({ lab_id, exams, when, lab_order_id, note }) => {
        const result = createLabBooking(wallet, {
          labId: lab_id,
          exams,
          when,
          labOrderId: lab_order_id,
          note,
          createdBy: 'companion',
        });
        if (!result.ok) return fail(result);
        return {
          ok: true,
          booking: result.booking,
          action: {
            type: 'lab_booking',
            label: `${result.booking.labName} · ${formatWhenLabel(result.booking.when, lang)}`,
            route: '/labs',
          },
        };
      },
      search_pharmacies: async ({ medication, city }) => {
        const result = searchPharmacies({ medication, ...near, city: city || near.city, language, limit: 5 });
        return {
          ok: true,
          origin: result.origin?.source || 'none',
          medication: result.medication,
          pharmacies: result.pharmacies.map((item) => ({
            id: item.id,
            name: item.name,
            distanceKm: item.distanceKm,
            address: [item.address, item.city].filter(Boolean).join(', '),
            phone: item.phone,
            hours: item.hoursLabel,
            availability: item.availability,
            priceFcfa: item.price,
            onSamba: item.source === 'samba',
          })),
          suggest: (() => {
            const wanted = findMedication(medication);
            const firstWord = foldText(medication).split(' ')[0];
            const own = (wallet.records || []).find(
              (record) =>
                record.kind === 'prescription' &&
                ((firstWord && foldText(record.title).includes(firstWord)) ||
                  (wanted && findMedication(record.title)?.id === wanted.id)),
            );
            const picks = result.pharmacies.filter((item) => item.source === 'samba' && item.availability !== 'out').slice(0, 2);
            if (!own || !picks.length) {
              return [{
                type: 'refill',
                label: language === 'fr' ? 'Voir les pharmacies' : 'See pharmacies',
                route: `/pharmacy-picker?medication=${encodeURIComponent(String(medication || own?.title || ''))}`,
              }];
            }
            return picks.map((item) => ({
              type: 'refill',
              label: language === 'fr' ? `Renouveler chez ${item.name}` : `Refill at ${item.name}`,
              prompt:
                language === 'fr'
                  ? `Envoie ma demande de renouvellement de ${own.title} à ${item.name} (id ${item.id}).`
                  : `Send my ${own.title} refill request to ${item.name} (id ${item.id}).`,
            }));
          })(),
        };
      },
      request_refill: async ({ medication, pharmacy_id, note }) => {
        const record = findRefillRecord(wallet, { medication });
        if (!record) {
          return fail(createRefill(wallet, { medication, pharmacyId: pharmacy_id, note }));
        }
        if (!pharmacy_id) {
          return {
            ok: false,
            error:
              language === 'fr'
                ? `Choisissez d'abord une pharmacie pour ${record.title}. Appelez search_pharmacies, montrez les options au patient et attendez qu'il en choisisse une avant d'envoyer la demande.`
                : `Choose a pharmacy for ${record.title} first. Call search_pharmacies, show the options to the patient and wait for them to pick one before sending the request.`,
          };
        }
        const result = createRefill(wallet, { recordId: record.id, medication, pharmacyId: pharmacy_id, note });
        if (!result.ok) return fail(result);
        const request = result.refillRequest;
        return {
          ok: true,
          refillRequest: {
            id: request.id,
            medication: request.medication,
            pharmacy: request.pharmacyName,
            status: request.status,
          },
          action: {
            type: 'refill',
            label: `${request.medication}${request.pharmacyName ? ` · ${request.pharmacyName}` : ''}`,
            route: '/medications',
          },
        };
      },
      set_reminder: async ({ text, time, repeat, date, kind }) => {
        const result = createReminder(wallet, { text, time, repeat, date, kind }, 'companion');
        if (!result.ok) return fail(result);
        return {
          ok: true,
          reminder: result.reminder,
          action: {
            type: 'reminder',
            label: `${result.reminder.text} · ${result.reminder.time}${result.reminder.repeat === 'daily' ? (language === 'fr' ? ' (chaque jour)' : ' (daily)') : ''}`,
            route: '/reminders',
          },
        };
      },
      find_doctors: async ({ query }) => ({
        ok: true,
        doctors: (listPublicClinicians(String(query || ''), 'doctor') || []).slice(0, 5).map((item) => ({
          id: item.id,
          name: [item.title, item.fullName].filter(Boolean).join(' '),
          specialty: item.specialty,
          facility: item.facility,
          city: item.city,
        })),
        action: {
          type: 'doctor',
          label: language === 'fr' ? 'Trouver un médecin' : 'Find a doctor',
          route: '/find-care',
        },
      }),
      get_doctor_slots: async ({ doctor_id, date }) => {
        const clinician = findClinicianById(String(doctor_id || ''));
        if (!clinician || clinician.role !== 'doctor') return { ok: false, error: 'Doctor not found.' };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { ok: false, error: 'Use date YYYY-MM-DD.' };
        const slots = (openSlotsFor(clinician, date) || []).slice(0, 12).map((slot) => ({
          ...slot,
          local: slot.label || douala(slot.when).time,
          date: String(slot.when || '').slice(0, 10),
        }));
        return { ok: true, doctorId: clinician.id, date, slots };
      },
      book_doctor_visit: async ({ doctor_id, when, reason }) => {
        const result = bookDoctorVisit(wallet, { clinicianId: doctor_id, when, reason });
        if (!result.ok) return fail(result);
        return {
          ok: true,
          appointment: {
            id: result.appointment.id,
            doctor: result.appointment.clinician,
            when: result.appointment.when,
            whenLabel: formatWhenLabel(result.appointment.when, lang),
            localTime: douala(result.appointment.when).time,
            localDate: douala(result.appointment.when).day,
            status: result.appointment.status,
          },
          note: 'This is a REQUEST, not a confirmed appointment. The doctor confirms the time in Messages.',
          action: {
            type: 'appointment',
            label: `${result.appointment.clinician} · ${formatWhenLabel(result.appointment.when, lang)}`,
            route: `/messages/${encodeURIComponent(result.threadId)}`,
          },
        };
      },
      confirm_appointment: async ({ appointment_id }) => {
        ensureAppointments();
        const id =
          appointment_id ||
          store()
            .appointments.filter((item) => item.patientPhone === wallet.auth.phone && item.status === 'approved' && Date.parse(item.when) > Date.now())
            .sort((a, b) => String(a.when).localeCompare(String(b.when)))[0]?.id;
        if (!id) return { ok: false, error: 'There is no confirmed upcoming visit to confirm.' };
        const result = respondToAppointment(wallet, id, { action: 'confirm' });
        if (!result.ok) return fail(result);
        return {
          ok: true,
          appointment: { id, when: result.appointment.when, doctor: result.appointment.clinician },
          action: {
            type: 'attendance',
            label: `${result.appointment.clinician} · ${formatWhenLabel(result.appointment.when, lang)}`,
            route: `/messages/${encodeURIComponent(result.appointment.threadId || threadIdFor(wallet.auth.phone, result.appointment.clinicianId))}`,
          },
        };
      },
      message_my_doctor: async ({ text, doctor_id }) => {
        const result = messageDoctor(wallet, { text, clinicianId: doctor_id, viaCompanion: true });
        if (!result.ok) return fail(result);
        return {
          ok: true,
          sentTo: result.doctor,
          action: {
            type: 'message',
            label: result.doctor,
            route: `/messages/${encodeURIComponent(result.threadId)}`,
          },
        };
      },
    };
  }

  /** Extra record context for the assistant (orders, bookings, reminders). */
  function companionContextExtras(wallet) {
    const phone = wallet?.auth?.phone;
    if (!phone) return {};
    return {
      labOrders: patientLabOrders(phone)
        .slice(0, 6)
        .map((order) => ({
          id: order.id,
          test: order.test,
          exams: order.exams.map((exam) => exam.code),
          status: order.status,
          orderedBy: order.clinicianName,
          booking: order.booking ? { lab: order.booking.labName, when: order.booking.when, status: order.booking.status } : null,
        })),
      reminders: listReminders(phone)
        .slice(0, 10)
        .map((item) => ({ text: item.text, time: item.time, repeat: item.repeat })),
    };
  }

  // -------------------------------------------------------------------------
  // HTTP
  // -------------------------------------------------------------------------

  function optionalWallet(req) {
    try {
      return walletByToken(bearerToken(req)) || null;
    } catch {
      return null;
    }
  }

  function reply(res, result, okStatus = 200, okBody) {
    if (!result.ok) {
      const { ok, status, ...rest } = result;
      send(res, status || 400, rest);
      return;
    }
    send(res, okStatus, okBody ?? result);
  }

  async function route(req, res, { path, method, url }) {
    // ----- Exams and laboratories (public, patient-aware) -----
    if (method === 'GET' && path === '/v1/labs/exams') {
      send(res, 200, { exams: searchExams(url.searchParams.get('q') || '') });
      return true;
    }

    if (method === 'GET' && path === '/v1/labs/directory') {
      const wallet = optionalWallet(req);
      const examsParam = url.searchParams.get('exams') || url.searchParams.get('exam') || '';
      const result = searchLabs({
        exams: examsParam ? examsParam.split(',') : [],
        q: url.searchParams.get('q') || '',
        lat: url.searchParams.get('lat'),
        lng: url.searchParams.get('lng'),
        city: url.searchParams.get('city') || wallet?.patient?.city,
        language: url.searchParams.get('lang') === 'fr' || languageOf(wallet) === 'fr' ? 'fr' : 'en',
        limit: url.searchParams.get('limit'),
      });
      send(res, 200, result);
      return true;
    }

    const labDetail = path.match(/^\/v1\/labs\/directory\/([^/]+)(\/slots)?$/);
    if (method === 'GET' && labDetail) {
      const id = decodeURIComponent(labDetail[1]);
      if (labDetail[2]) {
        const day = String(url.searchParams.get('date') || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          send(res, 400, { error: 'Provide date as YYYY-MM-DD.' });
          return true;
        }
        const slots = labSlots(id, day);
        if (!slots) {
          send(res, 404, { error: 'That laboratory does not take bookings on Samba Health.' });
          return true;
        }
        send(res, 200, { labId: id, date: day, slots });
        return true;
      }
      const wallet = optionalWallet(req);
      const lab = labDirectory(languageOf(wallet)).find((item) => item.id === id);
      if (!lab) {
        send(res, 404, { error: 'Laboratory not found.' });
        return true;
      }
      const [withDistance] = sortByDistance([lab], originFor(url, wallet));
      send(res, 200, { lab: withDistance });
      return true;
    }

    // ----- Patient notifications (in-app feed for lab, refill, reminders) -----
    if (path === '/v1/patient/notifications' || path === '/v1/patient/notifications/read') {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (method === 'GET' && path === '/v1/patient/notifications') {
        const notifications = listPatientNotifications(wallet.auth.phone);
        send(res, 200, {
          notifications,
          unread: notifications.filter((item) => !item.readAt).length,
        });
        return true;
      }
      if (method === 'POST' && path === '/v1/patient/notifications/read') {
        const body = await readBody(req);
        reply(res, markNotificationsRead(wallet.auth.phone, String(body.id || '')));
        return true;
      }
    }

    // ----- Patient: orders, bookings, reports -----
    if (method === 'GET' && path === '/v1/patient/lab-orders') {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      send(res, 200, { labOrders: patientLabOrders(wallet.auth.phone) });
      return true;
    }

    if (path === '/v1/lab-bookings') {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (method === 'GET') {
        send(res, 200, { bookings: patientBookings(wallet.auth.phone) });
        return true;
      }
      if (method === 'POST') {
        const body = await readBody(req);
        const result = createLabBooking(wallet, body);
        reply(res, result, 201);
        return true;
      }
    }

    const bookingCancel = path.match(/^\/v1\/lab-bookings\/([^/]+)\/cancel$/);
    if (method === 'POST' && bookingCancel) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      reply(res, cancelLabBooking(wallet, decodeURIComponent(bookingCancel[1])));
      return true;
    }

    const reportMatch = path.match(/^\/v1\/lab-reports\/([^/]+)$/);
    if (method === 'GET' && reportMatch) {
      ensureCollections();
      const report = store().labReports.find((item) => item.id === decodeURIComponent(reportMatch[1]));
      const token = bearerToken(req);
      const wallet = token ? walletByToken(token) : null;
      const clinician = !wallet && token ? clinicianByToken(token) : null;
      if (!wallet && !clinician) {
        send(res, 401, { error: 'Sign in required.' });
        return true;
      }
      const allowed =
        report &&
        ((wallet && wallet.auth.phone === report.patientPhone) ||
          (clinician &&
            (clinician.id === report.labId ||
              clinician.role === 'admin' ||
              (clinician.role === 'doctor' && activeCareLink(clinician.id, report.patientPhone)))));
      if (!allowed) {
        send(res, 404, { error: 'Report not found.' });
        return true;
      }
      const owner = walletByPhone(report.patientPhone);
      if (owner && clinician) addLog(owner, clinician.fullName || 'Clinician', 'Downloaded a lab report');
      sendDownload(res, 200, Buffer.from(report.data, 'base64'), report.mime, report.name.replace(/"/g, ''));
      return true;
    }

    // ----- Pharmacies and the medicine reference -----
    if (method === 'GET' && path === '/v1/pharmacies') {
      const wallet = optionalWallet(req);
      send(
        res,
        200,
        searchPharmacies({
          medication: url.searchParams.get('medication') || '',
          lat: url.searchParams.get('lat'),
          lng: url.searchParams.get('lng'),
          city: url.searchParams.get('city') || wallet?.patient?.city,
          language: url.searchParams.get('lang') === 'fr' || languageOf(wallet) === 'fr' ? 'fr' : 'en',
          limit: url.searchParams.get('limit'),
        }),
      );
      return true;
    }

    if (method === 'GET' && path === '/v1/medications/lookup') {
      send(res, 200, lookupMedication(url.searchParams.get('q') || ''));
      return true;
    }

    // ----- Personal reminders -----
    if (path === '/v1/reminders') {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (method === 'GET') {
        send(res, 200, { reminders: listReminders(wallet.auth.phone) });
        return true;
      }
      if (method === 'POST') {
        const body = await readBody(req);
        const result = createReminder(wallet, body, 'patient');
        reply(res, result, result.duplicate ? 200 : 201);
        return true;
      }
    }

    const refillCancel = path.match(/^\/v1\/refills\/([^/]+)\/cancel$/);
    if (method === 'POST' && refillCancel) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      reply(res, cancelRefill(wallet, decodeURIComponent(refillCancel[1])));
      return true;
    }

    const reminderDelete = path.match(/^\/v1\/reminders\/([^/]+)$/);
    if (method === 'DELETE' && reminderDelete) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      reply(res, deleteReminder(wallet, decodeURIComponent(reminderDelete[1])));
      return true;
    }

    // ----- Answer to an appointment reminder -----
    const respondMatch = path.match(/^\/v1\/appointments\/([^/]+)\/respond$/);
    if (method === 'POST' && respondMatch) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const result = respondToAppointment(wallet, decodeURIComponent(respondMatch[1]), body);
      if (!result.ok) {
        reply(res, result);
        return true;
      }
      send(res, 200, {
        appointment: result.appointment,
        message: result.message,
        threadId: result.appointment.threadId || threadIdFor(result.appointment.patientPhone, result.appointment.clinicianId),
      });
      return true;
    }

    if (method === 'GET' && path === '/v1/companion/nudges') {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      send(res, 200, { nudges: nudgesFor(wallet) });
      return true;
    }

    // ----- Laboratory workspace -----
    if (path.startsWith('/v1/lab-workspace/')) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== 'lab' && clinician.role !== 'admin') {
        send(res, 403, { error: 'Only laboratory accounts use the laboratory workspace.' });
        return true;
      }
      if (path === '/v1/lab-workspace/profile') {
        if (method === 'GET') {
          const current = clinician.labProfile || normalizeLabProfile({ city: clinician.city, phone: clinician.phone }).profile;
          send(res, 200, {
            profile: current,
            name: clinician.facility || clinician.fullName,
            catalog: LAB_EXAMS.map(publicExam),
            approval: { status: clinician.approval?.status || 'approved' },
          });
          return true;
        }
        if (method === 'PUT') {
          const body = await readBody(req);
          if (body?.published === true && !isApproved(clinician)) {
            send(res, 403, { error: 'Your account is waiting for approval by Samba Health. You can prepare your profile now; it becomes visible to patients once your license is checked.', code: 'APPROVAL_PENDING' });
            return true;
          }
          const parsed = normalizeLabProfile(body, clinician.labProfile || { city: clinician.city, phone: clinician.phone });
          if (!parsed.ok) {
            send(res, 400, { error: parsed.error });
            return true;
          }
          clinician.labProfile = parsed.profile;
          persist();
          send(res, 200, { profile: parsed.profile });
          return true;
        }
      }
      if (method === 'GET' && path === '/v1/lab-workspace/bookings') {
        ensureCollections();
        const status = String(url.searchParams.get('status') || '').toLowerCase();
        const items = store()
          .labBookings.filter((item) => item.labId === clinician.id || clinician.role === 'admin')
          .filter((item) => (status === 'active' ? ACTIVE_LAB_BOOKING.includes(item.status) : status ? item.status === status : true))
          .sort((a, b) => String(a.when).localeCompare(String(b.when)))
          .map((item) => ({ ...publicBooking(item), patientName: item.patientName, patientSambaId: item.patientSambaId }));
        send(res, 200, { bookings: items });
        return true;
      }
      const action = path.match(/^\/v1\/lab-workspace\/bookings\/([^/]+)\/(confirm|decline|sample|result)$/);
      if (method === 'POST' && action) {
        const body = await readBody(req, action[2] === 'result' ? MAX_MEDIA_JSON_BYTES : undefined);
        const rawLang = String(url.searchParams.get('lang') || '').toLowerCase();
        const uiLanguage = rawLang === 'fr' || rawLang === 'en' ? rawLang : '';
        reply(res, await labAction(clinician, decodeURIComponent(action[1]), action[2], body, uiLanguage));
        return true;
      }
      send(res, 404, { error: 'Not found.' });
      return true;
    }

    // ----- Pharmacy profile and stock -----
    if (path === '/v1/pharmacist/profile') {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== 'pharmacist' && clinician.role !== 'admin') {
        send(res, 403, { error: 'Only pharmacy accounts manage a pharmacy profile.' });
        return true;
      }
      if (method === 'GET') {
        const current = clinician.pharmacyProfile || normalizePharmacyProfile({ city: clinician.city, phone: clinician.phone }).profile;
        send(res, 200, {
          profile: current,
          name: clinician.facility || clinician.fullName,
          approval: { status: clinician.approval?.status || 'approved' },
        });
        return true;
      }
      if (method === 'PUT') {
        const body = await readBody(req);
        if (body?.published === true && !isApproved(clinician)) {
          send(res, 403, { error: 'Your account is waiting for approval by Samba Health. You can prepare your profile now; it becomes visible to patients once your license is checked.', code: 'APPROVAL_PENDING' });
          return true;
        }
        const parsed = normalizePharmacyProfile(body, clinician.pharmacyProfile || { city: clinician.city, phone: clinician.phone });
        if (!parsed.ok) {
          send(res, 400, { error: parsed.error });
          return true;
        }
        clinician.pharmacyProfile = parsed.profile;
        persist();
        send(res, 200, { profile: parsed.profile });
        return true;
      }
    }

    return false;
  }

  /**
   * The lab side of a doctor's orders: where and when the sample is taken,
   * and the booking status, so the prescriber can follow it.
   */
  function withLabProgress(orders) {
    ensureCollections();
    const bookings = store().labBookings;
    return orders.map((order) => {
      const related = bookings.filter((item) => item.labOrderId === order.id);
      const booking =
        related.find((item) => ACTIVE_LAB_BOOKING.includes(item.status)) ||
        related.find((item) => item.status === 'completed') ||
        related[0] ||
        null;
      return {
        ...order,
        labBooking: booking
          ? {
              id: booking.id,
              labName: booking.labName,
              when: booking.when,
              status: booking.status,
              reportId: booking.reportId || null,
            }
          : null,
      };
    });
  }

  return {
    bookDoctorVisit,
    cancelRefill,
    postUpdateMessage,
    companionActions,
    companionContextExtras,
    createLabBooking,
    createRefill,
    createReminder,
    labAction,
    notifyPatient,
    listPatientNotifications,
    markNotificationsRead,
    nudgesFor,
    patientLabOrders,
    pharmacyForRefill,
    respondToAppointment,
    route,
    runPersonalReminderSweep,
    searchLabs,
    searchPharmacies,
    withLabProgress,
  };
}
