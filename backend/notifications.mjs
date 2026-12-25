'use strict';

/**
 * Outbox delivery and the two reminder sweeps (P1-14).
 * Live sends never block a request: rows are queued and drained with a lease,
 * while log mode keeps the synchronous development behaviour.
 */
export function createNotifications({
  getStore,
  persistCritical,
  persistAtomicNow,
  randomUUID,
  threadIdFor,
  ensureMessages,
  clinicianDisplayName,
  patientChannels,
  normalizePhone,
  maskDestination,
  walletByPhone,
  findClinicianById,
  ensureAppointments,
  addLog,
  newOutboxRecord,
  processOutbox,
  sendSmsLive,
  sendEmailLive,
  PUSH_SENDER,
  NOTIFY_MODE,
  buildRenewalReminder,
  shouldAutoRemind,
  describeDelivery,
  grantForCareLink,
  appointmentReminderDue,
  dueReminderStage,
  appointmentReminderMarker,
  appointmentReminderTemplate,
  normalizeNotificationPrefs,
  effectiveReminderLeads,
  quietDeferralMs,
}) {
  function ensureOutbox() {
    const store = getStore();
    if (!Array.isArray(store.outbox)) store.outbox = [];
    return store.outbox;
  }

  function ensurePushTokens() {
    const store = getStore();
    if (!Array.isArray(store.pushTokens)) store.pushTokens = [];
    return store.pushTokens;
  }

  function removePushTokensForPhone(phone) {
    const store = getStore();
    const normalized = normalizePhone(phone);
    const before = ensurePushTokens().length;
    store.pushTokens = ensurePushTokens().filter(
      (item) => normalizePhone(item.patientPhone) !== normalized,
    );
    return before - store.pushTokens.length;
  }

  /**
   * Queue a reminder before touching the network. The request returns as soon as
   * the row is durable in memory; the worker below retries with backoff and marks
   * permanently failed rows `dead` for operator inspection.
   */
  function queueOutbox({ channel, to, subject, text, kind, walletPhone, actor, notBefore }) {
    const record = newOutboxRecord({
      channel,
      to,
      subject,
      text,
      kind,
      walletPhone,
      actor,
      notBefore,
    });
    ensureOutbox().push(record);
    return record;
  }

  let outboxDraining = false;

  async function drainOutbox() {
    if (outboxDraining) return { skipped: true };
    outboxDraining = true;
    try {
      return await drainOutboxBatch();
    } finally {
      outboxDraining = false;
    }
  }

  async function drainOutboxBatch() {
    const records = ensureOutbox();
    const result = await processOutbox({
      records,
      // Flush the claim to Mongo before the gateway call. A crash leaves a
      // `sending` row with a lease, not a pending row another worker can send
      // immediately behind our back.
      beforeBatch: () => persistAtomicNow(),
      send: async (record) => {
        if (record.channel === 'sms') {
          return sendSmsLive({ to: record.to, message: record.text });
        }
        if (record.channel === 'email') {
          return sendEmailLive({
            to: record.to,
            subject: record.subject,
            text: record.text,
          });
        }
        if (record.channel === 'push') {
          return PUSH_SENDER.sendPush({
            token: record.to,
            title: record.subject,
            body: record.text,
            data: { kind: record.kind },
          });
        }
        return { ok: false, error: `Unknown outbox channel: ${record.channel}` };
      },
      log: (line) => process.stderr.write(`${line}\n`),
    });
    if (result.attempted && !result.skipped) persistCritical();
    return result;
  }

  /**
   * One reminder, three destinations: the in-app thread, SMS, and email when the
   * wallet has one. Shared by the doctor's button and the unattended sweep so the
   * copy, the audit line and the delivery receipt can never drift apart.
   *
   * The delivery never throws (`notify.mjs` contract); callers persist.
   */
  async function deliverRenewalReminder({ clinician, link, wallet, grant, auto = false }) {
    const reminder = buildRenewalReminder({
      patientName: wallet.patient.fullName || '',
      doctorName: clinicianDisplayName(clinician),
      expiresAt: grant?.expiresAt || '',
      language: wallet.patient.language,
    });
    const channels = patientChannels(wallet);
    const phone = normalizePhone(link.patientPhone) || channels.phone;

    // The in-app copy is the same text, so the two never disagree.
    ensureMessages();
    const message = {
      id: randomUUID(),
      threadId: threadIdFor(link.patientPhone, clinician.id),
      clinicianId: clinician.id,
      patientPhone: link.patientPhone,
      sender: 'clinician',
      body: reminder.sms,
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    getStore().messages.push(message);

    // Live mode writes durable rows and returns without waiting on a gateway.
    // Log mode keeps the old synchronous shape so local tests see `provider: log`.
    const tasks = [];
    if (NOTIFY_MODE === 'live') {
      if (phone) {
        queueOutbox({
          channel: 'sms',
          to: phone,
          text: reminder.sms,
          kind: 'renewal',
          walletPhone: link.patientPhone,
          actor: clinicianDisplayName(clinician),
        });
        tasks.push({
          channel: 'sms',
          provider: 'queued',
          maskedDest: maskDestination('phone', phone),
          ok: true,
          queued: true,
        });
      }
      if (channels.email) {
        queueOutbox({
          channel: 'email',
          to: channels.email,
          subject: reminder.subject,
          text: reminder.text,
          kind: 'renewal',
          walletPhone: link.patientPhone,
          actor: clinicianDisplayName(clinician),
        });
        tasks.push({
          channel: 'email',
          provider: 'queued',
          maskedDest: maskDestination('email', channels.email),
          ok: true,
          queued: true,
        });
      }
    } else {
      if (phone) {
        tasks.push(
          sendSmsLive({ to: phone, message: reminder.sms }).then((result) => ({
            channel: 'sms',
            provider: result.provider,
            maskedDest: maskDestination('phone', phone),
            ok: result.ok,
            error: result.error,
          })),
        );
      }
      if (channels.email) {
        tasks.push(
          sendEmailLive({
            to: channels.email,
            subject: reminder.subject,
            text: reminder.text,
          }).then((result) => ({
            channel: 'email',
            provider: result.provider,
            maskedDest: maskDestination('email', channels.email),
            ok: result.ok,
            error: result.error,
          })),
        );
      }
    }
    const attempts = await Promise.all(tasks);

    link.lastReminderAt = new Date().toISOString();
    if (auto) {
      // Remember which expiry was chased, so one grant window is never texted twice.
      link.autoReminderFor = String(grant?.expiresAt || '');
      link.autoReminderAt = link.lastReminderAt;
    }
    // Log mode reports ok without sending anything, so it must not be written
    // into the audit trail as a delivery.
    const reached = attempts
      .filter((item) => item.ok && item.provider !== 'log' && !item.queued)
      .map((item) => item.channel);
    const queued = attempts.filter((item) => item.queued).map((item) => item.channel);
    const delivery = [
      reached.length ? `app, ${reached.join(', ')}` : 'app only',
      queued.length ? `queued: ${queued.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ');
    addLog(
      wallet,
      clinicianDisplayName(clinician),
      `${auto ? 'Automatic renewal' : 'Renewal'} reminder sent (${delivery})`,
    );
    return {
      message,
      attempts,
      remindedAt: link.lastReminderAt,
      language: reminder.language,
    };
  }

  /**
   * The unattended half: chase every live grant that is about to expire, at most
   * once per expiry window, without a doctor clicking anything. Started by a
   * timer at boot and callable on demand through the admin route, so an operator
   * can nudge patients without waiting for the interval.
   */
  let reminderSweepRunning = false;

  async function runReminderSweep(now = Date.now()) {
    // A slow sweep must not overlap the next timer tick: the same link would be
    // read before its `autoReminderFor` marker is written and texted twice.
    if (reminderSweepRunning) {
      return { checked: 0, skipped: 0, sent: [], busy: true };
    }
    reminderSweepRunning = true;
    try {
      const store = getStore();
      const links = Array.isArray(store.careLinks) ? [...store.careLinks] : [];
      const sent = [];
      let skipped = 0;
      for (const link of links) {
        if (String(link.status || '').toLowerCase() !== 'active') {
          skipped++;
          continue;
        }
        const wallet = walletByPhone(link.patientPhone);
        const grant = wallet?.patient ? grantForCareLink(link, wallet) : null;
        if (
          !shouldAutoRemind({
            grant,
            lastAutoReminderFor: link.autoReminderFor,
            lastReminderAt: link.lastReminderAt,
            now,
          })
        ) {
          skipped++;
          continue;
        }
        const clinician = findClinicianById(link.clinicianId);
        if (!clinician) {
          skipped++;
          continue;
        }
        try {
          const result = await deliverRenewalReminder({
            clinician,
            link,
            wallet,
            grant,
            auto: true,
          });
          sent.push({
            linkId: link.id,
            patientPhone: link.patientPhone,
            language: result.language,
            channels: describeDelivery(result.attempts).map((item) => item.channel),
            remindedAt: result.remindedAt,
          });
        } catch (error) {
          skipped++;
          process.stderr.write(
            `[reminders] could not remind patient ${link.patientPhone}: ${error?.message || error}\n`,
          );
        }
      }
      if (sent.length) await persistAtomicNow();
      return { checked: links.length, skipped, sent, busy: false };
    } finally {
      reminderSweepRunning = false;
    }
  }

  /**
   * Phase 4 / P1-10: one reminder per approved visit, about 24 h ahead. Quiet
   * hours defer the outbox row instead of dropping it, and a visit with a
   * registered device is sent over push; without one it falls back to SMS.
   */
  let appointmentSweepRunning = false;

  async function runAppointmentReminderSweep(now = Date.now()) {
    if (appointmentSweepRunning) {
      return { checked: 0, queued: 0, skipped: 0, busy: true };
    }
    appointmentSweepRunning = true;
    try {
      ensureAppointments();
      const store = getStore();
      const report = { checked: 0, queued: 0, skipped: 0 };
      let changed = false;
      for (const appointment of store.appointments) {
        if (appointment?.status !== 'approved') continue;
        const phone = normalizePhone(appointment.patientPhone);
        const wallet = walletByPhone(phone);
        const prefs = normalizeNotificationPrefs(wallet?.patient?.notificationPrefs);
        // Stages the patient or the doctor switched off are never due (14
        // days, 7 days, the day before and two hours before by default).
        const doctor = findClinicianById(appointment.clinicianId);
        const leads = effectiveReminderLeads(prefs.reminderLeads, doctor?.reminderLeads);
        const stage = dueReminderStage(appointment, now, leads);
        if (!stage) continue;
        report.checked += 1;
        if (!wallet?.patient) {
          report.skipped += 1;
          continue;
        }
        const marker = appointmentReminderMarker(appointment, stage);
        const markSent = () => {
          appointment.remindersSent = [
            ...(Array.isArray(appointment.remindersSent) ? appointment.remindersSent : []),
            marker,
          ].slice(-12);
          changed = true;
        };
        if (!prefs.appointmentReminders) {
          markSent();
          report.skipped += 1;
          continue;
        }
        const sendAt = quietDeferralMs(now, prefs);
        const template = appointmentReminderTemplate({
          language: wallet.patient.language,
          patientName: wallet.patient.fullName,
          clinicianName: appointment.clinician,
          facility: appointment.facility,
          when: appointment.when,
          timeZone: prefs.timeZone,
          stage,
          confirmed: Boolean(appointment.patientConfirmedAt),
          now,
        });

        // The in-app reminder always lands in the Messages thread with the
        // doctor. Once the patient already confirmed (for example by accepting
        // a proposed time), it is informational and has no Confirm button.
        ensureMessages();
        store.messages.unshift({
          id: randomUUID(),
          threadId: appointment.threadId || threadIdFor(phone, appointment.clinicianId),
          clinicianId: appointment.clinicianId,
          patientPhone: phone,
          sender: 'clinician',
          body: template.message,
          kind: 'reminder',
          meta: {
            appointmentId: appointment.id,
            stage,
            when: appointment.when,
            confirmed: Boolean(appointment.patientConfirmedAt),
            actions: appointment.patientConfirmedAt ? [] : ['confirm', 'reschedule'],
          },
          createdAt: new Date(now).toISOString(),
          readAt: null,
        });
        report.messages = (report.messages || 0) + 1;

        // The in-app notification list (bell icon) mirrors the reminder even
        // when push is not configured on this server.
        if (!Array.isArray(store.patientNotifications)) store.patientNotifications = [];
        store.patientNotifications.unshift({
          id: randomUUID(),
          patientPhone: phone,
          title: template.title,
          body: template.message,
          kind: 'appointment',
          appointmentId: appointment.id,
          stage,
          route: `/messages/${encodeURIComponent(
            appointment.threadId || threadIdFor(phone, appointment.clinicianId),
          )}`,
          createdAt: new Date(now).toISOString(),
          readAt: null,
        });

        // A push notification too, unless quiet hours would push it past the
        // visit. SMS only stands in for push on the day-before reminder, so a
        // patient without the app is not charged four texts per visit.
        const tokens = ensurePushTokens().filter(
          (item) => normalizePhone(item.patientPhone) === phone && item.token,
        );
        const visitAt = Date.parse(String(appointment.when || ''));
        if (sendAt < visitAt) {
          if (tokens.length) {
            for (const item of tokens) {
              queueOutbox({
                channel: 'push',
                to: item.token,
                subject: template.title,
                text: template.body,
                kind: 'appointment',
                walletPhone: phone,
                actor: 'Samba Health',
                notBefore: sendAt,
              });
              report.queued += 1;
            }
          } else if (stage === '1d') {
            queueOutbox({
              channel: 'sms',
              to: phone,
              text: template.sms,
              kind: 'appointment',
              walletPhone: phone,
              actor: 'Samba Health',
              notBefore: sendAt,
            });
            report.queued += 1;
          }
        }
        markSent();
        appointment.reminderFor = marker;
        appointment.reminderAt = new Date(now).toISOString();
        appointment.reminderSendAt = new Date(sendAt).toISOString();
      }
      if (changed) {
        await persistAtomicNow();
        await drainOutbox();
      }
      return report;
    } finally {
      appointmentSweepRunning = false;
    }
  }

  return {
    deliverRenewalReminder,
    drainOutbox,
    ensureOutbox,
    ensurePushTokens,
    queueOutbox,
    removePushTokensForPhone,
    runAppointmentReminderSweep,
    runReminderSweep,
  };
}
