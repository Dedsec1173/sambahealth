/**
 * HTTP route table extracted from server.mjs (P1-14).
 *
 * Every dependency is explicit: this module owns routing only, while the
 * server keeps process lifecycle, middleware and store bootstrap. A branch
 * that has already written a response returns; the caller checks headersSent
 * before sending the 404 fallback.
 */
import { normalizeCompanionActions } from "./companion.mjs";
import { resolveOrigin, sortByDistance } from "./geo.mjs";
import { sharedSignupThrottle } from "./shared-signup-throttle.mjs";
import { decodeLabReport, matchExams, normalizeLabResult } from "./lab-catalog.mjs";
import { parseLocalWhen } from "./care-network.mjs";
import { confirmedVisitsOnDay } from "./availability.mjs";
import { clinicianApprovalStatus, isTestClinician } from "./account-filter.mjs";

// Account creation had no limit: sign-in was locked after five wrong PINs, but a
// single client could still create wallets in bulk. Generous on purpose — one
// address often covers a whole clinic on Cameroonian mobile networks. Shared
// through Redis when REDIS_URL is set, so extra instances do not multiply it.
const signupThrottle = sharedSignupThrottle({
  log: (line) => process.stdout.write(`${line}\n`),
});

function signupRefusal(gate) {
  return {
    error: "Too many new accounts from this connection. Wait a few minutes and try again.",
    retryAfterSec: gate.retryAfterSec,
  };
}

export function createRoutes(deps) {
  // One shape for every failed code send, so the reason travels with the failure
  // instead of collapsing into "try again in a moment".
  function otpDeliveryFailure(delivery) {
    return {
      error:
        delivery?.error || "We could not send the code right now. Please try again in a moment.",
      code: delivery?.code || "OTP_DELIVERY_FAILED",
      // Machine code only: this endpoint is anonymous, and the provider's own
      // sentence can name the account's sender ID.
      ...(delivery?.smsIssue
        ? { smsIssue: delivery.smsIssue, smsProvider: delivery.smsProvider }
        : {}),
    };
  }

  const {
    accountBalance,
    activeCareLink,
    activeNegotiation,
    addLog,
    ageFromBirthDate,
    AI_CONFIG,
    AI_MAX_PROMPT_CHARS,
    AI_STATUS,
    AiError,
    allWallets,
    appendCompanionTurn,
    bearerToken,
    billingSummaryFor,
    buildReadableExport,
    buildThreadSummary,
    canClinicianMessagePatient,
    canClose,
    canPatientMessageClinician,
    canRespond,
    canWithdraw,
    careFacilities,
    careNetwork,
    careRelationshipExists,
    certificationStamp,
    checkOtpSendRate,
    chooseOtpChannel,
    clientIp,
    CLINIC_TZ,
    clinicDayKey,
    clinicianByToken,
    clinicianDisplayName,
    clinicianDisplayNameLocal,
    clinicianPublic,
    closeStatus,
    companionQuota,
    companionRecordContext,
    companionThreadFor,
    consumeOtp,
    cooldownMinutes,
    daysLeft,
    deletePatientWallet,
    deliverRenewalReminder,
    describeDelivery,
    emptyAppointment,
    emptyVerification,
    ensureAppointments,
    ensureAuditArchive,
    ensureAuditChain,
    ensureBilling,
    ensureClinicianVerification,
    ensureClinicLedger,
    ensureLabOrders,
    ensureLegalHolds,
    ensureMediaErasures,
    ensureMessages,
    ensurePushTokens,
    ensureReferrals,
    ensureRefills,
    ensureVerification,
    ensureWallet,
    existsSync,
    fhirAccess,
    fhirIncludesContact,
    fhirPatient,
    findClinicianById,
    findGrant,
    findGrantByCode,
    findSurveyTemplate,
    formatSurveyAnswerSummary,
    formatVitalValue,
    formatWhenLabel,
    formatXaf,
    grantForCareLink,
    grantIsLive,
    hashPin,
    healthDetailsAllowed,
    indexConsent,
    integrityHash,
    isDuplicateReferral,
    issueOtp,
    issuePatientSession,
    issueProviderSession,
    isWithinAvailability,
    join,
    ledgerFor,
    linksForClinician,
    listPublicClinicians,
    listThreadsForClinician,
    listThreadsForPatient,
    liveCareLinksForClinician,
    loginGuard,
    loginKeys,
    markThreadRead,
    markVerificationLock,
    MAX_MEDIA_JSON_BYTES,
    messagesForThread,
    metrics,
    money,
    newSambaId,
    normalize,
    normalizeAvailability,
    normalizeEmail,
    normalizeLabOrder,
    normalizeLanguage,
    clinicianReminderLeads,
    DEFAULT_REMINDER_LEADS,
    normalizeNotificationPrefs,
    normalizePatientRecord,
    normalizePhone,
    normalizeReferralInput,
    normalizeSurveyAnswers,
    normalizeTimeOff,
    normalizeUsername,
    normalizeWindow,
    notifyProviderStatus,
    observability,
    openSlotsFor,
    OTP_TTL_MS,
    otpKey,
    paginateItems,
    parsePageRequest,
    parseThreadParticipants,
    patientCareTeam,
    patientChannels,
    patientExportPayload,
    patientRefFor,
    persist,
    persistAtomicNow,
    persistCritical,
    pickText,
    PIN_PEPPER,
    positiveNumber,
    postAvailabilityMessage,
    PROVIDER_WEB_ROOT,
    publicBillingAccount,
    publicMessage,
    publicSurveyTemplate,
    randomUUID,
    readBody,
    readFileSync,
    recordOtpSend,
    reindexUsernames,
    reminderCooldownRemaining,
    REQUIRE_VERIFIED,
    requireAdmin,
    requireClinicianAuth,
    requirePatientAuth,
    resolveAccount,
    resolvePatientAccount,
    resolveReferralTarget,
    responseStatus,
    RETENTION_INACTIVE_DAYS,
    revokeAllSessions,
    revokeSessionToken,
    runAppointmentReminderSweep,
    APPOINTMENT_REMINDER_MINUTES = 0,
    runCompanionAgent,
    runMediaErasureSweep,
    runReminderSweep,
    runRetentionSweep,
    sanitizeHistory,
    saveAvatarFile,
    send,
    sendDownload,
    sendFhirCollection,
    sendPrivateJson,
    serveMedia,
    serveProvider,
    serveWeb,
    sessionIndex,
    sortLabOrders,
    splitList,
    splitReferrals,
    store,
    storeSync,
    surveyTemplates,
    syncCertificationValue,
    syncWalletAppointment,
    threadHistoryTurns,
    threadIdFor,
    tokenFingerprint,
    TRUST_PROXY,
    updateClinicianReminderSettings,
    updateNotificationPrefs,
    verificationLockOk,
    verifyAuditChain,
    verifyPin,
    walletByPhone,
    walletByToken,
    walletByUsername,
    walletPayload,
    walletSummaryPayload,
    WEB_ROOT,
  } = deps;

  return async function route(req, res, { path, method, url }) {
    if (method === "GET" && (path === "/health" || path === "/health/live")) {
      send(res, 200, { ok: true, service: "samba-health-api" });
      return true;
    }

    if (method === "GET" && path === "/health/ready") {
      const info = storeSync.describe();
      const ready = info.mode === "mongo" ? info.connected === true : true;
      send(res, ready ? 200 : 503, { ready });
      return true;
    }

    if (method === "GET" && path === "/health/details") {
      if (!healthDetailsAllowed(req)) {
        send(res, 404, { error: "Not found." });
        return true;
      }
      const webMain = join(WEB_ROOT, "main.dart.js");
      const providerStampPath = join(PROVIDER_WEB_ROOT, "build-stamp.txt");
      let providerBuildStamp = null;
      try {
        if (existsSync(providerStampPath)) {
          providerBuildStamp = readFileSync(providerStampPath, "utf8").trim() || null;
        }
      } catch {
        providerBuildStamp = null;
      }
      send(res, 200, {
        ok: true,
        service: "samba-health-api",
        uptimeSeconds: Math.round(process.uptime()),
        wallets: Object.keys(store.wallets || {}).length,
        store: storeSync.describe(),
        ai: AI_STATUS,
        sessions: {
          active: sessionIndex.size,
          total: Array.isArray(store.sessions) ? store.sessions.length : 0,
        },
        metrics: {
          ...observability.snapshot(),
          loginGuardEntries: await loginGuard.size(),
          uptimeSeconds: Math.round(process.uptime()),
        },
        webRoot: WEB_ROOT,
        webBundle: existsSync(webMain),
        providerRoot: PROVIDER_WEB_ROOT,
        providerBundle: existsSync(join(PROVIDER_WEB_ROOT, "index.html")),
        providerBuildStamp,
        flutterBuildInfo: (() => { try { return JSON.parse(readFileSync(join(WEB_ROOT, "build-info.json"), "utf8")); } catch { return null; } })(),
        notify: typeof notifyProviderStatus === "function" ? notifyProviderStatus() : "unavailable",
      });
      return true;
    }

    if (method === "GET" && path === "/build-info.json") {
      try {
        const info = readFileSync(join(WEB_ROOT, "build-info.json"), "utf8");
        send(res, 200, JSON.parse(info));
      } catch {
        send(res, 404, { error: "No build info available." });
      }
      return true;
    }

    if (method === "GET" && path.startsWith("/media/")) {
      if (await serveMedia(req, res, path)) return true;
      send(res, 404, { error: "Not found." });
      return true;
    }

    if (method === "GET" && path === "/v1/wallet/summary") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return true;
      }
      sendPrivateJson(req, res, walletSummaryPayload(wallet));
      return true;
    }

    if (method === "GET" && path === "/v1/wallet") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return true;
      }
      sendPrivateJson(req, res, walletPayload(wallet));
      return true;
    }

    if (method === "GET" && path === "/v1/patient/export") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return true;
      }
      addLog(wallet, wallet.patient.fullName, "Patient data exported");
      persistCritical();
      const payload = patientExportPayload(wallet);
      const stamp = new Date().toISOString().slice(0, 10);
      const format = String(url.searchParams.get("format") || "json").toLowerCase();
      if (format === "text" || format === "txt") {
        sendDownload(
          res,
          200,
          buildReadableExport(payload),
          "text/plain; charset=utf-8",
          `samba-health-export-${stamp}.txt`,
        );
        return true;
      }
      sendDownload(
        res,
        200,
        JSON.stringify(payload, null, 2),
        "application/json; charset=utf-8",
        `samba-health-export-${stamp}.json`,
      );
      return true;
    }

    if (method === "GET" && path === "/v1/patient/audit") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      ensureAuditChain(wallet);
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        logs: wallet.logs || [],
        chain: wallet.audit || [],
        verification: verifyAuditChain(wallet.audit || []),
        note: "The chain records access metadata only, without clinical detail.",
      });
      return true;
    }

    if (method === "DELETE" && path === "/v1/patient/account") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return true;
      }
      const body = await readBody(req);
      if (String(body.confirm || "").trim().toUpperCase() !== "DELETE") {
        send(res, 400, {
          error: 'Type DELETE in the confirmation field to delete your account.',
        });
        return true;
      }
      const pin = String(body.pin || "").trim();
      if (!/^\d{6}$/.test(pin)) {
        send(res, 400, { error: "Enter your 6-digit PIN." });
        return true;
      }
      const verified = await verifyPin(pin, wallet.auth.pinHash, PIN_PEPPER);
      if (!verified.ok) {
        send(res, 401, { error: "Incorrect PIN. Your account was not deleted." });
        return true;
      }
      const result = await deletePatientWallet(wallet.auth.phone, {
        actor: "Patient",
        reason: "Patient request",
      });
      if (!result.deleted) {
        if (result.reason === "legal-hold") {
          send(res, 409, {
            error: "This account is under a legal hold and cannot be deleted yet.",
            code: "LEGAL_HOLD",
          });
          return true;
        }
        send(res, 404, { error: "No patient wallet yet." });
        return true;
      }
      send(res, 200, result);
      return true;
    }

    if (method === "GET" && path === "/v1/billing/summary") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      send(res, 200, billingSummaryFor(wallet.auth.phone));
      return true;
    }

    if (method === "GET" && path === "/v1/billing/accounts") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { accounts: summary.accounts, currency: summary.currency });
      return true;
    }

    if (method === "GET" && path === "/v1/billing/statements") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { statements: summary.statements, currency: summary.currency });
      return true;
    }

    if (method === "GET" && path === "/v1/billing/payments") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const summary = billingSummaryFor(wallet.auth.phone);
      send(res, 200, { payments: summary.payments, currency: summary.currency });
      return true;
    }

    if (method === "POST" && path === "/v1/billing/pay") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      ensureBilling();
      const body = await readBody(req);
      const accountId = String(body.accountId || "").trim();
      const amount = money(body.amount);
      const methodLabel = String(body.method || "card").trim().toLowerCase();
      const last4 = String(body.last4 || "").replace(/\D/g, "").slice(-4);
      if (!accountId) {
        send(res, 400, { error: "Choose a visit account to pay." });
        return true;
      }
      if (!(amount > 0)) {
        send(res, 400, { error: "Enter a payment amount greater than zero." });
        return true;
      }
      const account = store.billing.accounts.find(
        (item) => item.id === accountId && item.patientPhone === wallet.auth.phone,
      );
      if (!account) {
        send(res, 404, { error: "Visit account not found." });
        return true;
      }
      const balance = accountBalance(account);
      if (balance <= 0) {
        send(res, 409, { error: "This visit account is already paid." });
        return true;
      }
      if (amount > balance + 0.001) {
        send(res, 400, {
          error: `Amount cannot exceed the balance of ${formatXaf(balance)}.`,
        });
        return true;
      }
      account.paid = money(Number(account.paid || 0) + amount);
      const remaining = accountBalance(account);
      if (remaining <= 0) account.status = "paid";
      const payment = {
        id: randomUUID(),
        patientPhone: wallet.auth.phone,
        accountId: account.id,
        visitLabel: account.visitLabel,
        facility: account.facility,
        amount,
        currency: "XAF",
        method: ["card", "mobile_money", "cash"].includes(methodLabel)
          ? methodLabel
          : "card",
        last4: last4 || "4242",
        status: "completed",
        paidAt: new Date().toISOString(),
        confirmation: `SH-PAY-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      };
      store.billing.payments.unshift(payment);
      addLog(
        wallet,
        wallet.patient.fullName,
        `Paid ${formatXaf(amount)} toward ${account.visitLabel}`,
      );
      persist();
      send(res, 201, {
        payment,
        account: publicBillingAccount(account),
        summary: billingSummaryFor(wallet.auth.phone),
      });
      return true;
    }

    if (method === "PUT" && path === "/v1/billing/preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      ensureBilling();
      const body = await readBody(req);
      const current = store.billing.preferences[wallet.auth.phone] || {
        paperless: true,
        autopay: false,
      };
      store.billing.preferences[wallet.auth.phone] = {
        paperless:
          body.paperless === undefined ? Boolean(current.paperless) : Boolean(body.paperless),
        autopay: body.autopay === undefined ? Boolean(current.autopay) : Boolean(body.autopay),
        updatedAt: new Date().toISOString(),
      };
      persist();
      send(res, 200, {
        preferences: store.billing.preferences[wallet.auth.phone],
        summary: billingSummaryFor(wallet.auth.phone),
      });
      return true;
    }


    if (method === "GET" && path === "/v1/wallet/care-team") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const phone = wallet.auth?.phone;
      send(res, 200, { careTeam: patientCareTeam(phone) });
      return true;
    }

    if (method === "GET" && path === "/v1/care/facilities") {
      const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const kind = String(url.searchParams.get("kind") || "").trim().toLowerCase();
      const lat = url.searchParams.get("lat");
      const lng = url.searchParams.get("lng");
      let items = careFacilities.filter((item) => {
        if (kind && item.kind !== kind) return false;
        if (!q) return true;
        const haystack = [item.name, item.specialty, item.city, item.address, item.kind]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
      const origin = resolveOrigin({ lat, lng });
      if (origin) items = sortByDistance(items, origin);
      send(res, 200, { facilities: items });
      return true;
    }

    if (method === "GET" && path === "/v1/refills") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      ensureRefills();
      const items = store.refillRequests
        .filter((item) => item.patientPhone === wallet.auth.phone)
        .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
      const page = parsePageRequest(url);
      if (page.requested) {
        const paged = paginateItems(items, page);
        send(res, 200, {
          refillRequests: paged.items,
          nextCursor: paged.nextCursor,
          total: items.length,
        });
        return true;
      }
      send(res, 200, { refillRequests: items });
      return true;
    }

    if (method === "POST" && path === "/v1/refills") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return true;
      }
      const body = await readBody(req);
      // One implementation for the app and the AI companion: the request can
      // carry the pharmacy the patient picked near them (pharmacyId).
      const result = careNetwork.createRefill(wallet, {
        recordId: String(body.recordId || "").trim(),
        note: body.note,
        pharmacyId: body.pharmacyId,
        delivery: body.delivery === true,
      });
      if (!result.ok) {
        send(res, result.status || 400, { error: result.error });
        return true;
      }
      send(res, 201, { refillRequest: result.refillRequest, wallet: walletPayload(wallet) });
      return true;
    }

    const refillCancelMatch = path.match(/^\/v1\/refills\/([^/]+)\/cancel$/);
    if ((method === "POST" || method === "DELETE") && refillCancelMatch) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const result = careNetwork.cancelRefill(wallet, decodeURIComponent(refillCancelMatch[1]));
      if (!result.ok) {
        send(res, result.status || 400, { error: result.error });
        return true;
      }
      send(res, 200, { refillRequest: result.refillRequest, wallet: walletPayload(wallet) });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/refills") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "pharmacist" && clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only pharmacy or doctor roles manage refill requests." });
        return true;
      }
      ensureRefills();
      const status = String(url.searchParams.get("status") || "pending").trim().toLowerCase();
      // The pharmacy counter is a shared queue by design, but a doctor must only
      // see refills for patients they actually have a care relationship with.
      const roster = new Set(liveCareLinksForClinician(clinician.id).map((item) => item.patientPhone));
      // A pharmacy sees requests sent to it plus those with no pharmacy chosen.
      const items = store.refillRequests
        .filter((item) => (status === "all" ? true : item.status === status))
        .filter(
          (item) =>
            clinician.role !== "doctor" ||
            (roster.has(item.patientPhone) &&
              (!item.prescriberId || item.prescriberId === clinician.id)),
        )
        .filter(
          (item) =>
            clinician.role !== "pharmacist" || !item.pharmacyId || item.pharmacyId === clinician.id,
        )
        .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
      send(res, 200, { refillRequests: items });
      return true;
    }

    const refillDecide = path.match(/^\/v1\/provider\/refills\/([^/]+)\/(fulfill|decline)$/);
    if (method === "POST" && refillDecide) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "pharmacist" && clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only pharmacy or doctor roles manage refill requests." });
        return true;
      }
      ensureRefills();
      const request = store.refillRequests.find((item) => item.id === refillDecide[1]);
      if (!request) {
        send(res, 404, { error: "Refill request not found." });
        return true;
      }
      if (request.status !== "pending") {
        send(res, 409, { error: "This refill request was already decided." });
        return true;
      }
      const refillWallet = walletByPhone(request.patientPhone);
      if (refillWallet) {
        const rxRecord = (refillWallet.records || []).find(
          (item) => item.id === request.recordId && item.kind === "prescription",
        );
        if (rxRecord && String(rxRecord.details?.Status || "").toLowerCase() === "stopped") {
          send(res, 409, {
            error: `This prescription (${request.medication}) has been stopped and cannot be fulfilled.`,
          });
          return true;
        }
      }
      if (
        clinician.role === "pharmacist" &&
        request.pharmacyId &&
        request.pharmacyId !== clinician.id
      ) {
        send(res, 403, { error: "The patient sent this refill to another pharmacy." });
        return true;
      }
      if (clinician.role === "doctor" && !activeCareLink(clinician.id, request.patientPhone)) {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return true;
      }
      if (
        clinician.role === "doctor" &&
        request.prescriberId &&
        request.prescriberId !== clinician.id
      ) {
        send(res, 403, { error: "The patient sent this refill request to another doctor." });
        return true;
      }
      const action = refillDecide[2];
      const body = await readBody(req);
      const reason = String(body.reason || body.note || "").trim().slice(0, 240);
      request.status = action === "fulfill" ? "fulfilled" : "declined";
      request.decidedAt = new Date().toISOString();
      request.decidedBy = clinician.id;
      if (reason) request.decisionNote = reason;
      const wallet = walletByPhone(request.patientPhone);
      if (wallet) {
        const fr = String(wallet.patient?.language || "").toLowerCase().startsWith("fr");
        const noticeBody =
          action === "fulfill"
            ? fr
              ? `Votre renouvellement pour ${request.medication} est prêt${request.delivery ? " et part en livraison" : ""}.`
              : `Your refill for ${request.medication} is ready${request.delivery ? " and on its way" : ""}.`
            : fr
              ? `Votre demande de renouvellement pour ${request.medication} n'a pas été acceptée${reason ? ` : ${reason}` : ""}.`
              : `Your refill request for ${request.medication} was declined${reason ? `: ${reason}` : ""}.`;
        const noticeTitle =
          action === "fulfill"
            ? fr
              ? "Renouvellement prêt"
              : "Refill ready"
            : fr
              ? "Demande de renouvellement refusée"
              : "Refill request declined";
        careNetwork.postUpdateMessage(
          request.patientPhone,
          clinician.id,
          noticeBody,
          { refillId: request.id, status: request.status },
        );
        if (!Array.isArray(store.patientNotifications)) store.patientNotifications = [];
        const nowIso = new Date().toISOString();
        let settled = 0;
        for (const item of store.patientNotifications) {
          if (item.refillId !== request.id) continue;
          item.title = noticeTitle;
          item.body = noticeBody;
          item.status = request.status;
          item.createdAt = nowIso;
          item.readAt = item.readAt || nowIso;
          settled += 1;
        }
        if (!settled && typeof careNetwork?.notifyPatient === "function") {
          careNetwork.notifyPatient(
            request.patientPhone,
            noticeTitle,
            noticeBody,
            "refill",
            "/medications",
            { refillId: request.id, status: request.status },
          );
        }
        for (const message of store.messages || []) {
          if (message.meta?.refillId === request.id) {
            message.meta = { ...message.meta, status: request.status };
          }
        }
        addLog(
          wallet,
          clinician.fullName,
          action === "fulfill"
            ? `Fulfilled refill for ${request.medication}`
            : `Declined refill for ${request.medication}${reason ? `: ${reason}` : ""}`,
        );
      }
      persist();
      send(res, 200, { refillRequest: request });
      return true;
    }

    if (method === "GET" && path === "/v1/clinicians") {
      // Public doctor directory for patients booking appointments.
      const q = url.searchParams.get("q") || "";
      const role = url.searchParams.get("role") || "doctor";
      send(res, 200, { clinicians: listPublicClinicians(q, role) });
      return true;
    }

    if (method === "GET" && path.startsWith("/v1/clinicians/")) {
      const rest = decodeURIComponent(path.slice("/v1/clinicians/".length));
      if (rest.endsWith("/slots")) {
        const id = rest.slice(0, -"/slots".length);
        const clinician = findClinicianById(id);
        if (!clinician || clinician.role !== "doctor" || clinician.closedAt) {
          send(res, 404, { error: "Clinician profile not found." });
          return true;
        }
        const day = String(url.searchParams.get("date") || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          send(res, 400, { error: "Provide date as YYYY-MM-DD." });
          return true;
        }
        send(res, 200, {
          clinicianId: clinician.id,
          date: day,
          availability: normalizeAvailability(clinician.availability),
          slots: openSlotsFor(clinician, day),
        });
        return true;
      }
      const clinician = findClinicianById(rest);
      if (!clinician || clinician.closedAt) {
        send(res, 404, { error: "Clinician profile not found." });
        return true;
      }
      send(res, 200, { clinician: clinicianPublic(clinician) });
      return true;
    }

    function walletLanguage(wallet) {
      return String(wallet?.patient?.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
    }

    /**
     * Refresh the bell-list copy for a visit after it is cancelled, declined or
     * confirmed. If the visit had no notification yet (for example a declined
     * request), create one so the patient sees the decision and its reason.
     */
    function settleAppointmentNotifications(appointment, { title, body, status = "" }) {
      if (!Array.isArray(store.patientNotifications)) store.patientNotifications = [];
      const target = normalizePhone(appointment.patientPhone) || appointment.patientPhone;
      const nowIso = new Date().toISOString();
      let updated = 0;
      for (const item of store.patientNotifications || []) {
        if (item.patientPhone !== target || item.appointmentId !== appointment.id) continue;
        item.title = title;
        item.body = body;
        if (status) item.status = status;
        item.createdAt = nowIso;
        item.readAt = item.readAt || nowIso;
        if (status === "declined" || status === "proposed") item.readAt = null;
        item.staleAt = nowIso;
        updated += 1;
      }
      if (!updated && typeof careNetwork?.notifyPatient === "function") {
        const route = `/messages/${encodeURIComponent(
          appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        )}`;
        careNetwork.notifyPatient(appointment.patientPhone, title, body, "appointment", route, {
          appointmentId: appointment.id,
          ...(status ? { status } : {}),
        });
      }
    }

    function appointmentLanguage(appointment) {
      return walletLanguage(walletByPhone(appointment.patientPhone));
    }

    if (method === "GET" && path === "/v1/appointments") {
      // Report D3: this collection endpoint is documented, so it must answer
      // with JSON instead of falling through to the SPA's index page.
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      ensureAppointments();
      const phone = wallet.auth.phone;
      const status = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const items = store.appointments
        .filter((item) => item.patientPhone === phone)
        .filter((item) => (status ? item.status === status : true))
        .sort((a, b) => String(a.when).localeCompare(String(b.when)))
        .map((item) => ({
          id: item.id,
          clinicianId: item.clinicianId,
          clinician: item.clinician,
          facility: item.facility || "",
          specialty: item.specialty || "",
          city: item.city || "",
          when: item.when,
          reason: item.reason || "Consultation",
          status: item.status,
          bookedAt: item.bookedAt || "",
          decidedAt: item.decidedAt || null,
          declineReason: item.declineReason || "",
          proposalNote: item.proposalNote || "",
          proposedBy: item.proposedBy || "",
          patientConfirmedAt: item.patientConfirmedAt || null,
          threadId: item.threadId || threadIdFor(phone, item.clinicianId),
        }));
      send(res, 200, { appointments: items });
      return true;
    }

    if (method === "POST" && path === "/v1/appointments") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet. Register first." });
        return true;
      }
      const body = await readBody(req);
      const clinicianId = String(body.clinicianId || "").trim();
      const reason = String(body.reason || "Consultation").trim() || "Consultation";
      const whenRaw = String(body.when || "").trim();
      // A value without an offset is Douala wall-clock time, not the server's zone.
      const whenDate = whenRaw ? parseLocalWhen(whenRaw) : null;
      if (!clinicianId) {
        send(res, 400, { error: "Select a doctor to book." });
        return true;
      }
      if (!whenDate || Number.isNaN(whenDate.getTime())) {
        send(res, 400, { error: "Choose a preferred appointment date and time." });
        return true;
      }
      if (whenDate.getTime() < Date.now() - 5 * 60 * 1000) {
        send(res, 400, { error: "Pick a time in the future." });
        return true;
      }
      const clinician = findClinicianById(clinicianId);
      if (!clinician || clinician.role !== "doctor" || clinician.closedAt) {
        send(res, 404, { error: "That doctor profile was not found." });
        return true;
      }
      ensureAppointments();
      const existing = activeNegotiation(wallet.auth.phone, clinician.id);
      if (existing) {
        send(res, 409, {
          error: "You already have an open availability chat with this doctor. Continue negotiating there.",
          threadId: existing.threadId || threadIdFor(wallet.auth.phone, clinician.id),
          appointmentId: existing.id,
        });
        return true;
      }
      const displayName = clinicianDisplayNameLocal(clinician);
      const availability = normalizeAvailability(clinician.availability);
      const insideHours = isWithinAvailability(availability, whenDate);
      const threadId = threadIdFor(wallet.auth.phone, clinician.id);
      const appointment = {
        id: randomUUID(),
        patientPhone: wallet.auth.phone,
        patientName: wallet.patient.fullName,
        patientSambaId: wallet.patient.sambaId || "",
        clinicianId: clinician.id,
        clinician: displayName,
        facility: clinician.facility || "Clinic",
        specialty: clinician.specialty || "",
        city: clinician.city || "",
        when: whenDate.toISOString(),
        reason,
        status: "negotiating",
        bookedAt: new Date().toISOString(),
        decidedAt: null,
        threadId,
      };
      store.appointments.unshift(appointment);
      syncWalletAppointment(wallet.auth.phone);
      const fr = walletLanguage(wallet) === "fr";
      const whenLabel = formatWhenLabel(appointment.when, fr ? "fr" : "en");
      const outsideNote = insideHours
        ? ""
        : fr
          ? " Cette heure est en dehors des heures de consultation du médecin ; convenez d'un autre créneau dans la discussion."
          : " This preferred time sits outside the doctor's published clinic hours, so please agree on another slot in chat.";
      const message = postAvailabilityMessage({
        patientPhone: wallet.auth.phone,
        clinicianId: clinician.id,
        sender: "patient",
        appointmentId: appointment.id,
        action: "propose",
        when: appointment.when,
        body: fr
          ? `Je souhaite réserver une visite le ${whenLabel}. Motif : ${reason}.${outsideNote} Pouvons-nous convenir d'un horaire qui vous convient ?`
          : `I would like to book a visit for ${whenLabel}. Reason: ${reason}.${outsideNote} Can we agree on a time that works for you?`,
      });
      addLog(
        wallet,
        wallet.patient.fullName,
        `Opened availability chat with ${displayName}`,
      );
      settleAppointmentNotifications(appointment, {
        title: fr ? "Demande de rendez-vous envoyée" : "Visit request sent",
        body: fr
          ? `Votre demande de rendez-vous avec ${appointment.clinician} pour le ${whenLabel} a été envoyée. Le médecin doit la confirmer dans Messages.`
          : `Your visit request with ${appointment.clinician} for ${whenLabel} was sent. The doctor must confirm it in Messages.`,
        status: "negotiating",
      });
      persist();
      send(res, 201, {
        appointment: wallet.appointment,
        request: appointment,
        threadId,
        message: publicMessage(message),
        policy: fr
          ? "Votre horaire préféré a été envoyé au médecin dans Messages. Confirmez le rendez-vous ensemble dans cette discussion."
          : "Your preferred time was sent to the doctor in Messages. Confirm the visit together in that chat.",
        wallet: walletPayload(wallet),
      });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/appointments") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureAppointments();
      const status = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const items = store.appointments
        .filter((item) => item.clinicianId === clinician.id)
        .filter((item) => (status ? item.status === status : true))
        .sort((a, b) => String(a.when).localeCompare(String(b.when)));
      send(res, 200, {
        appointments: items,
        availability: normalizeAvailability(clinician.availability),
      });
      return true;
    }

    const negotiateMatch = path.match(/^\/v1\/appointments\/([^/]+)\/negotiate$/);
    if (method === "POST" && negotiateMatch) {
      const appointmentId = decodeURIComponent(negotiateMatch[1]);
      ensureAppointments();
      const appointment = store.appointments.find((item) => item.id === appointmentId);
      if (!appointment) {
        send(res, 404, { error: "Appointment negotiation not found." });
        return true;
      }
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      const asPatient = patient?.auth?.phone === appointment.patientPhone;
      const asDoctor = clinician?.id === appointment.clinicianId;
      if (!asPatient && !asDoctor) {
        send(res, 403, { error: "You cannot negotiate this visit." });
        return true;
      }
      if (appointment.status !== "negotiating") {
        send(res, 409, { error: "This visit is no longer open for negotiation." });
        return true;
      }
      const body = await readBody(req);
      const action = String(body.action || "").trim().toLowerCase();
      const note = String(body.note || "").trim();
      const whenRaw = String(body.when || "").trim();
      const actorLabel = asDoctor
        ? clinicianDisplayNameLocal(clinician)
        : patient.patient.fullName;
      const sender = asDoctor ? "clinician" : "patient";

      if (action === "propose") {
        const whenDate = whenRaw ? parseLocalWhen(whenRaw) : null;
        if (!whenDate || Number.isNaN(whenDate.getTime())) {
          send(res, 400, { error: "Suggest a valid date and time." });
          return true;
        }
        if (whenDate.getTime() < Date.now() - 5 * 60 * 1000) {
          send(res, 400, { error: "Suggest a time in the future." });
          return true;
        }
        appointment.when = whenDate.toISOString();
        appointment.proposalNote = note;
        appointment.proposedBy = sender;
        appointment.proposedAt = new Date().toISOString();
        const proposedFr = appointmentLanguage(appointment) === "fr";
        const proposedWhen = formatWhenLabel(appointment.when, proposedFr ? "fr" : "en");
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender,
          appointmentId: appointment.id,
          action: "propose",
          when: appointment.when,
          body: proposedFr
            ? `${asDoctor ? "Je peux proposer" : "Pouvons-nous essayer"} le ${proposedWhen} plutôt ?` +
              (note ? ` ${note}` : " Cela vous convient-il ?")
            : `${asDoctor ? "I can offer" : "Could we try"} ${proposedWhen} instead?` +
              (note ? ` ${note}` : " Does that work?"),
        });
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) addLog(wallet, actorLabel, `Proposed visit time ${appointment.when}`);
        if (asDoctor) {
          settleAppointmentNotifications(appointment, {
            title: proposedFr ? "Nouvel horaire proposé" : "New time proposed",
            body: proposedFr
              ? `${appointment.clinician} propose le ${proposedWhen}. Acceptez-le ou proposez un autre horaire dans Messages.`
              : `${appointment.clinician} suggests ${proposedWhen}. Accept it or suggest another time in Messages.`,
            status: "proposed",
          });
        }
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return true;
      }

      if (action === "confirm") {
        // Either side can accept the current preferred time: the doctor
        // confirms a patient's request, or the patient accepts the time the
        // doctor proposed.
        appointment.status = "approved";
        appointment.decidedAt = new Date().toISOString();
        appointment.decidedBy = asDoctor ? clinician.id : appointment.patientPhone;
        if (asPatient) {
          // The patient accepted a proposed time, so they have already
          // confirmed their presence: no reminder should ask them again.
          appointment.patientConfirmedAt = appointment.decidedAt;
          for (const old of store.messages || []) {
            if (old.kind === "reminder" && old.meta?.appointmentId === appointment.id) {
              old.meta = {
                ...old.meta,
                actions: [],
                confirmed: true,
                respondedAt: appointment.decidedAt,
              };
            }
          }
        }
        const confirmedFr = appointmentLanguage(appointment) === "fr";
        const confirmedWhen = formatWhenLabel(appointment.when, confirmedFr ? "fr" : "en");
        settleAppointmentNotifications(appointment, {
          title: confirmedFr ? "Rendez-vous confirmé" : "Visit confirmed",
          body: confirmedFr
            ? `Votre rendez-vous avec ${appointment.clinician} est confirmé pour le ${confirmedWhen}.`
            : `Your visit with ${appointment.clinician} is confirmed for ${confirmedWhen}.`,
          status: "approved",
        });
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender,
          appointmentId: appointment.id,
          action: "confirm",
          when: appointment.when,
          body: confirmedFr
            ? (asDoctor
                ? `Confirmé. Votre visite est fixée au ${confirmedWhen}.`
                : `J'accepte cet horaire. La visite est fixée au ${confirmedWhen}.`) +
              (note ? ` ${note}` : "")
            : (asDoctor
                ? `Confirmed. Your visit is set for ${confirmedWhen}.`
                : `I accept this time. The visit is set for ${confirmedWhen}.`) +
              (note ? ` ${note}` : ""),
        });
        // Announce the visit now if a reminder stage is already open (a visit
        // tomorrow), instead of waiting for the next periodic sweep.
        if (APPOINTMENT_REMINDER_MINUTES > 0) {
          setImmediate(() => {
            runAppointmentReminderSweep().catch(() => {});
          });
        }
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) {
          addLog(
            wallet,
            actorLabel,
            asDoctor
              ? `Confirmed visit for ${appointment.when}`
              : `Accepted visit time ${appointment.when}`,
          );
        }
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return true;
      }

      if (action === "decline") {
        if (!asDoctor) {
          send(res, 403, { error: "Only the doctor can decline this request." });
          return true;
        }
        appointment.status = "declined";
        appointment.decidedAt = new Date().toISOString();
        appointment.decidedBy = clinician.id;
        appointment.declineReason = note.slice(0, 240);
        for (const old of store.messages || []) {
          if (old.kind === "reminder" && old.meta?.appointmentId === appointment.id) {
            old.meta = { ...old.meta, actions: [], cancelled: true, staleAt: appointment.decidedAt };
          }
        }
        const declinedFr = appointmentLanguage(appointment) === "fr";
        const declinedWhen = formatWhenLabel(appointment.when, declinedFr ? "fr" : "en");
        settleAppointmentNotifications(appointment, {
          title: declinedFr ? "Demande de rendez-vous refusée" : "Visit request declined",
          body: declinedFr
            ? `${appointment.clinician} a refusé le rendez-vous du ${declinedWhen}${note ? ` : ${note}` : "."}`
            : `${appointment.clinician} declined the visit on ${declinedWhen}${note ? `: ${note}` : "."}`,
          status: "declined",
        });
        const message = postAvailabilityMessage({
          patientPhone: appointment.patientPhone,
          clinicianId: appointment.clinicianId,
          sender: "clinician",
          appointmentId: appointment.id,
          action: "decline",
          when: appointment.when,
          body: declinedFr
            ? `Je ne peux pas accepter cette demande de rendez-vous` +
              (note ? ` : ${note}` : ". Proposez un autre jour ou un autre médecin.")
            : `I cannot take this visit request` +
              (note ? `: ${note}` : ". Please propose another day or doctor."),
        });
        syncWalletAppointment(appointment.patientPhone);
        const wallet = walletByPhone(appointment.patientPhone);
        if (wallet) {
          addLog(wallet, actorLabel, `Declined visit request for ${appointment.when}`);
        }
        persist();
        send(res, 200, {
          appointment,
          message: publicMessage(message),
          threadId: appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
        });
        return true;
      }

      send(res, 400, { error: "Action must be propose, confirm, or decline." });
      return true;
    }

    const cancelAppointmentMatch = path.match(/^\/v1\/appointments\/([^/]+)\/cancel$/);
    if (method === "POST" && cancelAppointmentMatch) {
      const appointmentId = decodeURIComponent(cancelAppointmentMatch[1]);
      ensureAppointments();
      const appointment = store.appointments.find((item) => item.id === appointmentId);
      if (!appointment) {
        send(res, 404, { error: "Appointment not found." });
        return true;
      }
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      const asPatient = patient?.auth?.phone === appointment.patientPhone;
      const asDoctor = clinician?.id === appointment.clinicianId;
      if (!asPatient && !asDoctor) {
        send(res, 403, { error: "You cannot cancel this visit." });
        return true;
      }
      if (!["negotiating", "approved", "pending"].includes(appointment.status)) {
        send(res, 409, { error: "This visit can no longer be cancelled." });
        return true;
      }
      const actorLabel = asDoctor
        ? clinicianDisplayNameLocal(clinician)
        : patient.patient.fullName;
      appointment.status = "cancelled";
      appointment.decidedAt = new Date().toISOString();
      appointment.decidedBy = asDoctor ? clinician.id : appointment.patientPhone;
      // Old reminders for this visit must stop showing Confirm / Propose.
      for (const old of store.messages || []) {
        if (old.kind === "reminder" && old.meta?.appointmentId === appointment.id) {
          old.meta = { ...old.meta, actions: [], cancelled: true, staleAt: appointment.decidedAt };
        }
      }
      const cancelledFr = appointmentLanguage(appointment) === "fr";
      const cancelledWhen = formatWhenLabel(appointment.when, cancelledFr ? "fr" : "en");
      settleAppointmentNotifications(appointment, {
        title: cancelledFr ? "Rendez-vous annulé" : "Visit cancelled",
        body: cancelledFr
          ? `Votre rendez-vous avec ${appointment.clinician} du ${cancelledWhen} a été annulé.`
          : `Your visit with ${appointment.clinician} on ${cancelledWhen} was cancelled.`,
        status: "cancelled",
      });
      const message = postAvailabilityMessage({
        patientPhone: appointment.patientPhone,
        clinicianId: appointment.clinicianId,
        sender: asDoctor ? "clinician" : "patient",
        appointmentId: appointment.id,
        action: "cancel",
        when: appointment.when,
        body: cancelledFr
          ? asDoctor
            ? `La visite du ${cancelledWhen} a été annulée.`
            : `J'ai annulé la visite du ${cancelledWhen}.`
          : asDoctor
            ? `The visit on ${cancelledWhen} was cancelled.`
            : `I cancelled the visit for ${cancelledWhen}.`,
      });
      syncWalletAppointment(appointment.patientPhone);
      const wallet = walletByPhone(appointment.patientPhone);
      if (wallet) addLog(wallet, actorLabel, `Cancelled visit for ${appointment.when}`);
      persist();
      send(res, 200, {
        appointment,
        message: publicMessage(message),
        threadId:
          appointment.threadId || threadIdFor(appointment.patientPhone, appointment.clinicianId),
      });
      return true;
    }

    // A visit reminder only offers Confirm / Propose another time while its
    // visit is still the confirmed one at that time; a cancelled, moved or
    // past visit turns the reminder into plain history.
    function withReminderState(message) {
      if (message?.kind !== "reminder" || !message.meta) return message;
      ensureAppointments();
      const appointment = store.appointments.find((item) => item.id === message.meta.appointmentId);
      const visitAt = Date.parse(String(appointment?.when || ""));
      let state = "open";
      if (!appointment || ["cancelled", "declined"].includes(appointment.status)) state = "cancelled";
      else if (appointment.when !== message.meta.when) state = "moved";
      else if (appointment.status !== "approved") state = "moved";
      else if (!Number.isFinite(visitAt) || visitAt < Date.now()) state = "past";
      else if (appointment.patientConfirmedAt) state = "confirmed";
      const actions = state === "open" ? message.meta.actions : [];
      return { ...message, meta: { ...message.meta, state, actions } };
    }

    if (method === "GET" && path === "/v1/messages/threads") {
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      if (patient?.auth?.phone) {
        send(res, 200, { threads: listThreadsForPatient(patient.auth.phone) });
        return true;
      }
      if (clinician) {
        send(res, 200, { threads: listThreadsForClinician(clinician.id) });
        return true;
      }
      send(res, 401, { error: "Sign in required." });
      return true;
    }

    if (method === "GET" && path.startsWith("/v1/messages/threads/")) {
      const threadId = decodeURIComponent(path.slice("/v1/messages/threads/".length));
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      const parts = threadId.split("-");
      // thread id format: th-{phone}-{clinicianId} where clinicianId may contain dashes
      if (!threadId.startsWith("th-")) {
        send(res, 400, { error: "Invalid thread." });
        return true;
      }
      const rest = threadId.slice(3);
      const clinicianMatch = Object.values(store.clinicians || {}).find((item) =>
        rest.endsWith(`-${item.id}`),
      );
      if (!clinicianMatch) {
        send(res, 404, { error: "Thread not found." });
        return true;
      }
      const patientPhone = rest.slice(0, rest.length - clinicianMatch.id.length - 1);
      const viewer = patient?.auth?.phone === patientPhone
        ? "patient"
        : clinician?.id === clinicianMatch.id
          ? "clinician"
          : null;
      if (!viewer) {
        send(res, 403, { error: "You cannot open this conversation." });
        return true;
      }
      markThreadRead(threadId, viewer);
      const thread = buildThreadSummary(patientPhone, clinicianMatch.id, viewer);
      const negotiation = activeNegotiation(patientPhone, clinicianMatch.id);
      const items = messagesForThread(threadId);
      const page = parsePageRequest(url);
      const paged = page.requested
        ? paginateItems(items, page)
        : { items, nextCursor: null };
      send(res, 200, {
        thread,
        negotiation,
        messages: paged.items.map((item) => withReminderState(publicMessage(item))),
        ...(page.requested ? { nextCursor: paged.nextCursor, total: items.length } : {}),
      });
      return true;
    }

    if (method === "POST" && path === "/v1/messages") {
      const body = await readBody(req);
      const text = String(body.body || "").trim();
      if (text.length < 1) {
        send(res, 400, { error: "Write a message before sending." });
        return true;
      }
      if (text.length > 2000) {
        send(res, 400, { error: "Keep messages under 2000 characters." });
        return true;
      }

      const patient = walletByToken(bearerToken(req));
      const clinicianActor = clinicianByToken(bearerToken(req));

      let patientPhone = "";
      let clinicianId = "";
      let sender = "";

      if (patient?.auth?.phone) {
        sender = "patient";
        patientPhone = patient.auth.phone;
        clinicianId = String(body.clinicianId || "").trim();
        if (!clinicianId && body.threadId) {
          const threadId = String(body.threadId);
          const match = Object.values(store.clinicians || {}).find((item) =>
            threadId.endsWith(`-${item.id}`),
          );
          if (match) clinicianId = match.id;
        }
        if (!clinicianId) {
          send(res, 400, { error: "Choose a doctor for this message." });
          return true;
        }
        if (!canPatientMessageClinician(patientPhone, clinicianId) && !findClinicianById(clinicianId)) {
          send(res, 404, { error: "Doctor not found." });
          return true;
        }
        const doctor = findClinicianById(clinicianId);
        if (!doctor || doctor.role !== "doctor") {
          send(res, 404, { error: "Doctor not found." });
          return true;
        }
      } else if (clinicianActor) {
        sender = "clinician";
        clinicianId = clinicianActor.id;
        patientPhone = normalizePhone(body.patientPhone);
        if (!patientPhone && body.threadId) {
          const threadId = String(body.threadId);
          const suffix = `-${clinicianId}`;
          if (threadId.startsWith("th-") && threadId.endsWith(suffix)) {
            patientPhone = threadId.slice(3, threadId.length - suffix.length);
          }
        }
        if (!patientPhone) {
          send(res, 400, { error: "Choose a patient for this message." });
          return true;
        }
        const allowed =
          activeCareLink(clinicianId, patientPhone) ||
          careRelationshipExists(clinicianId, patientPhone) ||
          messagesForThread(threadIdFor(patientPhone, clinicianId)).length > 0 ||
          walletByPhone(patientPhone)?.appointment?.clinicianId === clinicianId;
        if (!allowed) {
          send(res, 403, {
            error: "Link this patient with a consent code, or wait for them to message you first.",
          });
          return true;
        }
      } else {
        send(res, 401, { error: "Sign in required." });
        return true;
      }

      ensureMessages();
      const threadId = threadIdFor(patientPhone, clinicianId);
      const message = {
        id: randomUUID(),
        threadId,
        clinicianId,
        patientPhone,
        sender,
        body: text,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      store.messages.push(message);
      persist();
      const viewer = sender === "patient" ? "patient" : "clinician";
      send(res, 201, {
        message,
        thread: buildThreadSummary(patientPhone, clinicianId, viewer),
      });
      return true;
    }

    if (method === "POST" && path === "/v1/messages/share-consent") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const clinicianId = String(body.clinicianId || "").trim();
      if (!clinicianId) {
        send(res, 400, { error: "clinicianId is required." });
        return true;
      }
      const clinician = findClinicianById(clinicianId);
      if (!clinician || clinician.closedAt) {
        send(res, 404, { error: "Clinician not found." });
        return true;
      }
      const patientPhone = wallet.auth?.phone;
      const now = new Date();
      const days = 7;
      const role = clinician.role
        ? clinician.role.charAt(0).toUpperCase() + clinician.role.slice(1)
        : "Doctor";
      const scope = "records,vitals,medications,labs";
      let grant = (wallet.consents || []).find(
        (item) =>
          item.status === "active" &&
          item.clinicianId === clinicianId &&
          new Date(item.expiresAt).getTime() > Date.now(),
      );
      if (!grant) {
        const token = clinician.fullName.replaceAll(" ", "").toUpperCase();
        const prefix = (token.slice(0, 4) || "CARE").replace(/[^A-Z0-9]/g, "X");
        const suffix = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
        grant = {
          id: randomUUID(),
          providerName: clinician.fullName,
          clinicianId,
          role,
          status: "active",
          scope,
          grantedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + days * 86400000).toISOString(),
          shareCode: `SH-${prefix}-${suffix}`,
        };
        if (!Array.isArray(wallet.consents)) wallet.consents = [];
        wallet.consents.unshift(grant);
        indexConsent(wallet, grant);
        addLog(wallet, grant.providerName, `Consent granted (${days} days)`);
      }
      ensureMessages();
      const threadId = threadIdFor(patientPhone, clinicianId);
      const message = {
        id: randomUUID(),
        threadId,
        clinicianId,
        patientPhone,
        sender: "patient",
        body: `🔑 ${grant.shareCode}`,
        meta: { type: "consent-share", shareCode: grant.shareCode, consentId: grant.id },
        createdAt: now.toISOString(),
        readAt: null,
      };
      store.messages.push(message);
      persistCritical();
      send(res, 201, { message, grant });
      return true;
    }

    if (method === "GET" && path === "/v1/surveys/templates") {
      const patient = walletByToken(bearerToken(req));
      const clinician = clinicianByToken(bearerToken(req));
      if (!patient && !clinician) {
        send(res, 401, { error: "Sign in required." });
        return true;
      }
      send(res, 200, { templates: surveyTemplates.map(publicSurveyTemplate) });
      return true;
    }

    if (method === "POST" && path === "/v1/messages/surveys") {
      const clinicianActor = clinicianByToken(bearerToken(req));
      if (!clinicianActor || clinicianActor.role !== "doctor") {
        send(res, 403, { error: "Only doctors can send clinical surveys." });
        return true;
      }
      const body = await readBody(req);
      const formId = String(body.formId || "").trim();
      const template = findSurveyTemplate(formId);
      if (!template) {
        send(res, 404, { error: "Survey form not found." });
        return true;
      }
      let patientPhone = normalizePhone(body.patientPhone);
      let clinicianId = clinicianActor.id;
      if (!patientPhone && body.threadId) {
        const parsed = parseThreadParticipants(String(body.threadId));
        if (!parsed || parsed.clinicianId !== clinicianId) {
          send(res, 404, { error: "Thread not found." });
          return true;
        }
        patientPhone = parsed.patientPhone;
      }
      if (!patientPhone) {
        send(res, 400, { error: "Choose a patient for this survey." });
        return true;
      }
      if (!canClinicianMessagePatient(clinicianId, patientPhone)) {
        send(res, 403, {
          error: "Link this patient with a consent code, or wait for them to message you first.",
        });
        return true;
      }
      const note = String(body.note || "").trim();
      if (note.length > 500) {
        send(res, 400, { error: "Keep the survey note under 500 characters." });
        return true;
      }
      ensureMessages();
      const threadId = threadIdFor(patientPhone, clinicianId);
      const form = publicSurveyTemplate(template);
      const message = {
        id: randomUUID(),
        threadId,
        clinicianId,
        patientPhone,
        sender: "clinician",
        body: note
          ? `Survey: ${template.title}\n${note}`
          : `Survey: ${template.title}. Please complete this form to help your doctor understand your symptoms.`,
        kind: "survey",
        meta: {
          formId: form.id,
          formTitle: form.title,
          formTitleFr: form.titleFr,
          description: form.description,
          descriptionFr: form.descriptionFr,
          questions: form.questions,
          status: "pending",
          answers: null,
          note: note || null,
          submittedAt: null,
        },
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      store.messages.push(message);
      persist();
      send(res, 201, {
        message: publicMessage(message),
        thread: buildThreadSummary(patientPhone, clinicianId, "clinician"),
      });
      return true;
    }

    if (method === "POST" && path.startsWith("/v1/messages/surveys/") && path.endsWith("/submit")) {
      const surveyId = decodeURIComponent(
        path.slice("/v1/messages/surveys/".length, path.length - "/submit".length),
      );
      const patient = walletByToken(bearerToken(req));
      if (!patient?.auth?.phone) {
        send(res, 401, { error: "Sign in required." });
        return true;
      }
      ensureMessages();
      const survey = store.messages.find((item) => item.id === surveyId && item.kind === "survey");
      if (!survey) {
        send(res, 404, { error: "Survey not found." });
        return true;
      }
      if (survey.patientPhone !== patient.auth.phone) {
        send(res, 403, { error: "You cannot submit this survey." });
        return true;
      }
      if (survey.meta?.status === "completed") {
        send(res, 409, { error: "This survey was already completed." });
        return true;
      }
      const template = findSurveyTemplate(survey.meta?.formId);
      if (!template) {
        send(res, 404, { error: "Survey form not found." });
        return true;
      }
      const body = await readBody(req);
      const normalized = normalizeSurveyAnswers(template, body.answers);
      if (normalized.error) {
        send(res, 400, { error: normalized.error });
        return true;
      }
      const submittedAt = new Date().toISOString();
      survey.meta = {
        ...(survey.meta || {}),
        status: "completed",
        answers: normalized.answers,
        submittedAt,
      };
      const summary = formatSurveyAnswerSummary(template, normalized.answers);
      const responseMessage = {
        id: randomUUID(),
        threadId: survey.threadId,
        clinicianId: survey.clinicianId,
        patientPhone: survey.patientPhone,
        sender: "patient",
        body: `Completed survey: ${template.title}\n${summary}`,
        kind: "survey_response",
        meta: {
          surveyMessageId: survey.id,
          formId: template.id,
          formTitle: template.title,
          formTitleFr: template.titleFr,
          answers: normalized.answers,
          submittedAt,
        },
        createdAt: submittedAt,
        readAt: null,
      };
      store.messages.push(responseMessage);
      persist();
      send(res, 201, {
        message: publicMessage(responseMessage),
        survey: publicMessage(survey),
        thread: buildThreadSummary(survey.patientPhone, survey.clinicianId, "patient"),
      });
      return true;
    }

    if (method === "GET" && path === "/v1/ledger") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      send(res, 200, ledgerFor(wallet));
      return true;
    }

    if (method === "GET" && path === "/v1/ops") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Admin access required." });
        return true;
      }
      send(res, 200, {
        wallets: Object.keys(store.wallets || {}).length,
        clinicians: Object.keys(store.clinicians || {}).length,
        careLinks: (store.careLinks || []).filter((item) => item.status === "active").length,
      });
      return true;
    }

    if (method === "GET" && path.startsWith("/fhir/Patient")) {
      const access = fhirAccess(req, res);
      if (!access) return true;
      if (access.grant) {
        addLog(access.wallet, access.grant.providerName, "FHIR export Patient");
        persist();
      }
      send(
        res,
        200,
        fhirPatient(access.wallet, {
          contact: fhirIncludesContact(access.grant),
        }),
      );
      return true;
    }

    if (method === "GET" && path === "/fhir/Encounter") {
      const access = fhirAccess(req, res);
      if (!access) return true;
      sendFhirCollection(res, access, "visit", "Encounter");
      return true;
    }

    if (method === "GET" && path === "/fhir/MedicationRequest") {
      const access = fhirAccess(req, res);
      if (!access) return true;
      sendFhirCollection(res, access, "prescription", "MedicationRequest");
      return true;
    }

    if (method === "GET" && path === "/fhir/Observation") {
      const access = fhirAccess(req, res);
      if (!access) return true;
      sendFhirCollection(res, access, "lab", "Observation");
      return true;
    }

    if (method === "POST" && path === "/v1/auth/provider/register") {
      const signupKey = clientIp(req, TRUST_PROXY);
      const signupGate = await signupThrottle.check(signupKey);
      if (!signupGate.ok) {
        res.setHeader("Retry-After", String(signupGate.retryAfterSec));
        send(res, 429, signupRefusal(signupGate));
        return true;
      }
      const body = await readBody(req);
      const username = String(body.username || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();
      const fullName = String(body.fullName || "").trim();
      const role = String(body.role || "doctor").trim().toLowerCase();
      // Titles, specialties and hours depend on the role: only doctors are "Dr.".
      const title = role === "doctor" ? String(body.title || "Dr.").trim() || "Dr." : "";
      const defaultSpecialty =
        role === "lab" ? "Medical laboratory" : role === "pharmacist" ? "Community pharmacy" : "";
      const specialty = String(body.specialty || "").trim() || defaultSpecialty;
      const licenseNumber = String(body.licenseNumber || "").trim().toUpperCase();
      const facility = String(body.facility || "").trim();
      const city = String(body.city || "").trim();
      const phone = normalizePhone(body.phone);
      const email = String(body.email || "").trim().toLowerCase();
      const yearsExperience = Number(body.yearsExperience || 0);
      const languages = Array.isArray(body.languages)
        ? body.languages.map((item) => String(item).trim()).filter(Boolean)
        : String(body.languages || "")
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
      const bio = String(body.bio || "").trim();
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        send(res, 400, {
          error:
            "Choose a username with 3 to 32 letters, numbers, dots or underscores. No spaces or @.",
        });
        return true;
      }
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return true;
      }
      if (specialty.length < 2) {
        send(res, 400, { error: "Select your specialty." });
        return true;
      }
      if (licenseNumber.length < 4) {
        send(res, 400, { error: "Enter a valid license number." });
        return true;
      }
      if (facility.length < 2) {
        send(res, 400, { error: "Enter your facility or hospital." });
        return true;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return true;
      }
      if (phone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number, for example 677000100." });
        return true;
      }
      if (!/^\d{6}$/.test(pin)) {
        send(res, 400, { error: "Choose a 6-digit PIN." });
        return true;
      }
      // Admin accounts bypass care links and open privileged routes, so the
      // public sign-up never creates one. A laboratory or pharmacy may sign
      // up, but its account starts pending: it can prepare a draft profile,
      // but cannot publish or appear to patients until an admin has checked
      // its license.
      if (role === "admin") {
        send(res, 403, { error: "Admin accounts cannot be created from the sign-up form." });
        return true;
      }
      if (!["doctor", "pharmacist", "lab"].includes(role)) {
        send(res, 400, { error: "Unsupported clinician role." });
        return true;
      }
      if (store.clinicians[username]) {
        send(res, 409, { error: "That username is already registered. Sign in instead." });
        return true;
      }
      const duplicateLicense = Object.values(store.clinicians).find(
        (item) => item.licenseNumber && item.licenseNumber === licenseNumber,
      );
      if (duplicateLicense) {
        send(res, 409, { error: "That license number is already on Samba Health." });
        return true;
      }
      const clinician = {
        id: `clin-${username}`,
        username,
        pinHash: await hashPin(pin, PIN_PEPPER),
        fullName,
        title,
        role,
        specialty,
        licenseNumber,
        facility,
        city,
        phone,
        email,
        yearsExperience: Number.isFinite(yearsExperience) ? yearsExperience : 0,
        languages,
        bio,
        createdAt: new Date().toISOString(),
        ...(role === "doctor"
          ? {}
          : { approval: { status: "pending", requestedAt: new Date().toISOString() } }),
      };
      store.clinicians[username] = clinician;
      persist();
      // Recorded before the reply so a slow cache cannot leave the response
      // open; a failure inside record() falls back to the in-process window.
      await signupThrottle.record(signupKey);
      const session = issueProviderSession(clinician);
      send(res, 201, {
        token: session.token,
        sessionExpiresAt: session.expiresAt,
        name: clinician.fullName,
        role: clinician.role,
        facility: clinician.facility,
        profile: clinicianPublic(clinician),
      });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/provider") {
      const body = await readBody(req);
      const key = String(body.username || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();
      const keys = loginKeys("provider", key, clientIp(req, TRUST_PROXY));
      const gate = await loginGuard.check(keys);
      if (!gate.ok) {
        metrics.loginLockouts += 1;
        res.setHeader("Retry-After", String(gate.retryAfterSec));
        send(res, 429, {
          error: "Too many sign-in attempts. Wait a few minutes and try again.",
          retryAfterSec: gate.retryAfterSec,
        });
        return true;
      }
      const found = store.clinicians[key];
      const verified = found
        ? await verifyPin(pin, found.pinHash, PIN_PEPPER)
        : { ok: false, needsRehash: false };
      if (!found || !verified.ok) {
        metrics.loginFailures += 1;
        const failure = await loginGuard.recordFailure(keys);
        if (failure.locked) {
          metrics.loginLockouts += 1;
          process.stderr.write(
            `[security] login lockout (${failure.scope}) for provider ${tokenFingerprint(key)}\n`,
          );
          res.setHeader("Retry-After", String(failure.retryAfterSec));
        }
        send(res, 401, { error: "Incorrect username or PIN." });
        return true;
      }
      if (found.closedAt) {
        send(res, 403, { error: "This account was closed.", code: "ACCOUNT_CLOSED" });
        return true;
      }
      const approval = String(found.approval?.status || found.status || "approved").toLowerCase();
      if (approval === "rejected") {
        send(res, 403, {
          error: "This account request was declined. Contact Samba Health support.",
          code: "ACCOUNT_REJECTED",
        });
        return true;
      }
      if (found.pinResetRequired) {
        send(res, 403, {
          error: "This account must reset its PIN before signing in. Request a reset code from the sign-in screen.",
          code: "PIN_RESET_REQUIRED",
        });
        return true;
      }
      await loginGuard.recordSuccess(keys);
      if (verified.needsRehash) {
        found.pinHash = await hashPin(pin, PIN_PEPPER);
        persist();
      }
      send(res, 200, issueProviderSession(found));
      return true;
    }

    if (method === "POST" && path === "/v1/auth/logout") {
      const revoked = revokeSessionToken(bearerToken(req));
      send(res, 200, { ok: true, revoked });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/sessions/revoke-all") {
      const patient = walletByToken(bearerToken(req));
      const clinician = patient ? null : clinicianByToken(bearerToken(req));
      if (!patient && !clinician) {
        send(res, 401, { error: "Sign in required." });
        return true;
      }
      const revoked = patient
        ? revokeAllSessions("patient", patient.auth.phone)
        : revokeAllSessions("provider", clinician.username);
      send(res, 200, { ok: true, revoked });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/me") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      send(res, 200, {
        profile: clinicianPublic(clinician),
        careLinks: liveCareLinksForClinician(clinician.id).length,
      });
      return true;
    }

    // --- WS-4 doctor workspace: availability --------------------------------

    if (method === "GET" && path === "/v1/provider/availability") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      send(res, 200, {
        availability: normalizeAvailability(clinician.availability),
        timezone: CLINIC_TZ,
      });
      return true;
    }

    if (method === "PUT" && path === "/v1/provider/availability") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors publish booking availability." });
        return true;
      }
      const body = await readBody(req);
      const submitted = body.availability != null ? body.availability : body;
      if (!submitted || typeof submitted !== "object") {
        send(res, 400, { error: "Send an availability object with slotMinutes and weekly windows." });
        return true;
      }
      if (Array.isArray(submitted.weekly)) {
        const invalid = submitted.weekly.filter((item) => !normalizeWindow(item));
        if (invalid.length) {
          send(res, 400, {
            error: "Each booking window needs a weekday and valid start/end times (end after start).",
          });
          return true;
        }
      }
      if (Array.isArray(submitted.timeOff)) {
        const invalid = submitted.timeOff.filter((item) => !normalizeTimeOff(item));
        if (invalid.length) {
          send(res, 400, { error: "Each time-off block needs a start and a later end time." });
          return true;
        }
      }
      const availability = normalizeAvailability(submitted);
      clinician.availability = availability;
      persist();
      send(res, 200, {
        availability,
        timezone: CLINIC_TZ,
        message: availability.weekly.length
          ? "Availability saved. Patients only see open slots inside these hours."
          : "Availability saved. You are not taking new bookings until you add a window.",
      });
      return true;
    }

    // --- Doctor workspace: visit reminder stages ----------------------------

    if (method === "GET" && path === "/v1/provider/reminder-settings") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors manage visit reminder settings." });
        return true;
      }
      send(res, 200, {
        settings: { reminderLeads: clinicianReminderLeads(clinician.reminderLeads) },
        stages: DEFAULT_REMINDER_LEADS,
      });
      return true;
    }

    if (method === "PUT" && path === "/v1/provider/reminder-settings") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors manage visit reminder settings." });
        return true;
      }
      const body = await readBody(req);
      const updated = updateClinicianReminderSettings(body);
      if (!updated.ok) {
        send(res, 400, { error: updated.error });
        return true;
      }
      clinician.reminderLeads = updated.settings.reminderLeads;
      persist();
      send(res, 200, {
        settings: updated.settings,
        stages: DEFAULT_REMINDER_LEADS,
        message: "Reminder settings saved. They apply to your confirmed visits.",
      });
      return true;
    }

    // --- WS-4 doctor workspace: overview aggregate --------------------------

    if (method === "GET" && path === "/v1/provider/overview") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureAppointments();
      ensureRefills();
      const links = liveCareLinksForClinician(clinician.id);
      const todayKey = clinicDayKey(new Date().toISOString());
      const nowMs = Date.now();
      const mine = store.appointments.filter((item) => item.clinicianId === clinician.id);
      const decorate = (item) => {
        const wallet = walletByPhone(item.patientPhone);
        return {
          id: item.id,
          when: item.when,
          whenLabel: formatWhenLabel(item.when),
          dayKey: clinicDayKey(item.when),
          patientName: wallet?.patient?.fullName || item.patientName || "Patient",
          patientPhone: item.patientPhone,
          patientSambaId: wallet?.patient?.sambaId || item.patientSambaId || "",
          reason: item.reason || "Consultation",
          status: item.status,
          threadId: item.threadId || threadIdFor(item.patientPhone, clinician.id),
          facility: item.facility || clinician.facility || "",
          proposalNote: item.proposalNote || "",
          proposedBy: item.proposedBy || "",
        };
      };
      // Booking requests stay in pendingRequests only; listing them here too
      // showed the same request twice on the doctor overview.
      const today = confirmedVisitsOnDay(mine, todayKey)
        .sort((a, b) => String(a.when).localeCompare(String(b.when)))
        .map(decorate);
      const pendingRequests = mine
        .filter(
          (item) =>
            item.status === "negotiating" &&
            new Date(item.when).getTime() >= nowMs - 60 * 60 * 1000,
        )
        .sort((a, b) => String(a.when).localeCompare(String(b.when)))
        .map(decorate);
      const threads = listThreadsForClinician(clinician.id);
      const unreadMessages = threads.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
      // Match the refill queue scope: a doctor counts only refills for patients
      // on their own roster, a pharmacy counts its queue, and admins see all.
      const rosterPhones = new Set(links.map((item) => item.patientPhone));
      const pendingRefills = store.refillRequests.filter((item) => {
        if (item.status !== "pending") return false;
        if (clinician.role === "doctor") {
          return (
            rosterPhones.has(item.patientPhone) &&
            (!item.prescriberId || item.prescriberId === clinician.id)
          );
        }
        if (clinician.role === "pharmacist") {
          return !item.pharmacyId || item.pharmacyId === clinician.id;
        }
        return clinician.role === "admin";
      }).length;
      send(res, 200, {
        overview: {
          generatedAt: new Date().toISOString(),
          timezone: CLINIC_TZ,
          doctor: {
            id: clinician.id,
            fullName: clinician.fullName,
            title: clinician.title || "",
            specialty: clinician.specialty || "",
            facility: clinician.facility || "",
            photoUrl: clinician.photoUrl || "",
          },
          counts: {
            linkedPatients: links.length,
            todayAppointments: today.length,
            pendingRequests: pendingRequests.length,
            pendingRefills,
            unreadMessages,
          },
          today,
          pendingRequests,
          recentThreads: threads.slice(0, 5).map((item) => ({
            id: item.id,
            patientName: item.patientName,
            patientPhone: item.patientPhone,
            unreadCount: item.unreadCount || 0,
            updatedAt: item.updatedAt || "",
            lastMessage: item.lastMessage ? item.lastMessage.body : "",
          })),
        },
      });
      return true;
    }

    // --- WS-4 doctor workspace: access + consent state -----------------------

    // Every care link with the patient's consent behind it, so the doctor can
    // see the scope, the expiry and the trail — and ask for a renewal *before*
    // the wallet closes the door (cahier des charges §7).
    if (method === "GET" && path === "/v1/provider/access") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const now = Date.now();
      const auditLimitRaw = Number(url.searchParams.get("audit") || 5);
      const auditLimit = Math.min(Math.max(Number.isFinite(auditLimitRaw) ? auditLimitRaw : 5, 0), 20);
      const access = linksForClinician(clinician.id)
        .filter((item) => item.status === "active")
        .map((link) => {
          const wallet = walletByPhone(link.patientPhone);
          const grant = grantForCareLink(link, wallet);
          const live = grantIsLive(grant, now);
          const remaining = daysLeft(grant, now);
          const who = String(clinician.fullName || "").trim().toLowerCase();
          const recentLogs = (wallet?.logs || [])
            .filter((entry) => String(entry.actor || "").trim().toLowerCase() === who)
            .slice(0, auditLimit)
            .map((entry) => ({ action: entry.action || "", at: entry.at || "" }));
          return {
            linkId: link.id,
            patientPhone: link.patientPhone,
            patientName: wallet?.patient?.fullName || "Patient",
            patientSambaId: wallet?.patient?.sambaId || "",
            relationship: link.relationship || "attending",
            linkedAt: link.linkedAt || "",
            shareCode: link.shareCode || "",
            live,
            expiringSoon: live && remaining != null && remaining <= 3,
            daysLeft: remaining,
            lastReminderAt: link.lastReminderAt || "",
            consent: grant
              ? {
                  id: grant.id || "",
                  scope: grant.scope || "Record",
                  status: grant.status || "active",
                  grantedAt: grant.grantedAt || "",
                  expiresAt: grant.expiresAt || "",
                }
              : null,
            recentLogs,
          };
        })
        .sort((a, b) => {
          const rank = (item) => (item.live ? (item.expiringSoon ? 1 : 2) : 0);
          return (
            rank(a) - rank(b) ||
            (a.daysLeft ?? 0) - (b.daysLeft ?? 0) ||
            a.patientName.localeCompare(b.patientName)
          );
        });
      send(res, 200, { generatedAt: new Date().toISOString(), access });
      return true;
    }

    // Reach the patient *outside* the app. The in-app thread survives a lapsed
    // grant on purpose, but a patient who is not opening the app never reads
    // it, so the reminder goes out over SMS (and email when one is on file).
    // Same resend guard as the OTP path: a text costs money and patience.
    if (method === "POST" && path.match(/^\/v1\/provider\/access\/[^/]+\/remind$/)) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const linkId = decodeURIComponent(path.split("/")[4] || "");
      const link = linksForClinician(clinician.id).find((item) => item.id === linkId);
      if (!link) {
        send(res, 404, { error: "Care relationship not found." });
        return true;
      }
      if (link.status === "ended") {
        send(res, 409, { error: "This care relationship has already ended." });
        return true;
      }
      const wallet = walletByPhone(link.patientPhone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that care relationship." });
        return true;
      }
      const wait = reminderCooldownRemaining(link.lastReminderAt);
      if (wait > 0) {
        send(res, 429, {
          error: `A reminder was already sent. Try again in ${cooldownMinutes(wait)} minutes.`,
          retryAfterMinutes: cooldownMinutes(wait),
        });
        return true;
      }

      const grant = grantForCareLink(link, wallet);
      const result = await deliverRenewalReminder({ clinician, link, wallet, grant });
      await persistAtomicNow();
      send(res, 201, {
        remindedAt: result.remindedAt,
        message: result.message,
        delivered: describeDelivery(result.attempts),
        thread: buildThreadSummary(link.patientPhone, clinician.id, "clinician"),
      });
      return true;
    }

    // --- WS-4 doctor workspace: laboratory orders + results -----------------

    // Every lab result already in the wallet of a patient this doctor may see.
    // One pass over the consented roster, so the tab costs a single request.
    if (method === "GET" && path === "/v1/provider/labs") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const limitRaw = Number(url.searchParams.get("limit") || 50);
      const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 100);
      const onlyPhone = normalizePhone(url.searchParams.get("phone") || "");
      const phones = new Set(liveCareLinksForClinician(clinician.id).map((item) => item.patientPhone));
      if (onlyPhone) {
        if (!phones.has(onlyPhone) && clinician.role !== "admin") {
          send(res, 403, {
            error: "No active care relationship with this patient. Link them with a consent code first.",
          });
          return true;
        }
        phones.clear();
        phones.add(onlyPhone);
      }
      // A result booked through the care network belongs in this inbox only
      // when this doctor ordered the test. A test the patient booked on their
      // own stays in the patient's record (visible in the consented chart),
      // but it is not pushed to every doctor who has access.
      ensureLabOrders();
      const myOrders = new Set(
        store.labOrders.filter((item) => item.clinicianId === clinician.id).map((item) => item.id),
      );
      const labs = [];
      for (const phone of phones) {
        const wallet = walletByPhone(phone);
        if (!wallet) continue;
        for (const record of wallet.records || []) {
          if (record.kind !== "lab") continue;
          if (
            record.labBookingId &&
            clinician.role !== "admin" &&
            !(record.labOrderId && myOrders.has(record.labOrderId))
          ) {
            continue;
          }
          labs.push({
            ...record,
            patientPhone: phone,
            patientName: wallet.patient?.fullName || "Patient",
            patientSambaId: wallet.patient?.sambaId || "",
          });
        }
      }
      labs.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      send(res, 200, { generatedAt: new Date().toISOString(), labs: labs.slice(0, limit) });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/lab-orders") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureLabOrders();
      const status = String(url.searchParams.get("status") || "")
        .trim()
        .toLowerCase();
      const mine = store.labOrders.filter((item) => item.clinicianId === clinician.id);
      const orders = status ? mine.filter((item) => item.status === status) : mine;
      send(res, 200, { orders: careNetwork.withLabProgress(sortLabOrders(orders)) });
      return true;
    }

    if (method === "POST" && path === "/v1/provider/lab-orders") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureLabOrders();
      const body = await readBody(req);
      const parsed = normalizeLabOrder(body);
      if (!parsed.ok) {
        send(res, parsed.status, { error: parsed.error });
        return true;
      }
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "Open a care relationship before ordering a test for this patient.",
        });
        return true;
      }
      const order = {
        id: randomUUID(),
        clinicianId: clinician.id,
        clinicianName: clinician.fullName || "Clinician",
        facility: clinician.facility || "",
        patientPhone: phone,
        patientName: wallet.patient.fullName || "Patient",
        patientSambaId: wallet.patient.sambaId || "",
        test: parsed.value.test,
        // Catalog exams named in the order, so the patient app can find labs.
        exams: matchExams(parsed.value.test),
        reason: parsed.value.reason,
        priority: parsed.value.priority,
        status: "pending",
        createdAt: new Date().toISOString(),
        closedAt: null,
        closedBy: null,
      };
      store.labOrders.unshift(order);
      addLog(wallet, order.clinicianName, `Ordered lab test: ${order.test}`);
      persist();
      send(res, 201, { order });
      return true;
    }

    const labOrderClose = path.match(/^\/v1\/provider\/lab-orders\/([^/]+)\/close$/);
    if (method === "POST" && labOrderClose) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureLabOrders();
      const order = store.labOrders.find((item) => item.id === decodeURIComponent(labOrderClose[1]));
      if (!order) {
        send(res, 404, { error: "Lab order not found." });
        return true;
      }
      if (order.clinicianId !== clinician.id) {
        send(res, 403, { error: "That lab order belongs to another clinician." });
        return true;
      }
      if (order.status !== "pending") {
        send(res, 409, { error: "This lab order is already closed." });
        return true;
      }
      const body = await readBody(req);
      const next = closeStatus(body.status);
      if (!next) {
        send(res, 400, { error: "Close the order as completed or cancelled." });
        return true;
      }
      const nowIso = new Date().toISOString();
      const wallet = walletByPhone(order.patientPhone);
      let resultRecord = null;
      if (next === "completed") {
        const pdf = decodeLabReport(body.attachment);
        if (!pdf.ok) {
          send(res, 400, { error: pdf.error });
          return true;
        }
        const parsed = normalizeLabResult(body);
        if (!parsed.ok && !pdf.file) {
          send(res, 400, { error: parsed.error });
          return true;
        }
        if (!wallet?.patient) {
          send(res, 404, { error: "The patient wallet no longer exists." });
          return true;
        }
        const { summary, values } = parsed.ok ? parsed.value : { summary: "", values: [] };
        const details = {};
        for (const item of values) {
          const flagLabel = item.flag
            ? `${item.flag.charAt(0).toUpperCase()}${item.flag.slice(1)}`
            : "";
          details[item.name] =
            [item.value, item.unit].filter(Boolean).join(" ") +
            (item.range ? ` (ref ${item.range})` : "") +
            (flagLabel ? ` [${flagLabel}]` : "");
        }
        let reportId = null;
        if (pdf.file) {
          if (!Array.isArray(store.labReports)) store.labReports = [];
          reportId = randomUUID();
          store.labReports.push({
            id: reportId,
            bookingId: null,
            patientPhone: order.patientPhone,
            labId: null,
            prescriberId: order.clinicianId,
            name: pdf.file.name,
            mime: pdf.file.mime,
            bytes: pdf.file.bytes,
            data: pdf.file.data,
            createdAt: nowIso,
          });
          details.Report = `PDF attached (${pdf.file.name})`;
        }
        const title = order.test || "Laboratory result";
        const actor = clinician.fullName || order.clinicianName || "Clinician";
        resultRecord = {
          id: randomUUID(),
          kind: "lab",
          title,
          subtitle: `Result recorded by ${actor}`,
          facility: order.facility || clinician.facility || "Clinic",
          actor,
          date: nowIso,
          summary: (() => {
            const valueSummary = values
              .map((item) => `${item.name} ${item.value}${item.unit ? ` ${item.unit}` : ""}`)
              .join(", ");
            return valueSummary && summary
              ? `${valueSummary} — ${summary}`
              : valueSummary || summary || (pdf.file ? `PDF report attached (${pdf.file.name})` : "");
          })(),
          hash: integrityHash({ summary, values, order: order.id }),
          details,
          values,
          reportId,
          labOrderId: order.id,
          recordedBy: actor,
        };
        if (!Array.isArray(wallet.records)) wallet.records = [];
        wallet.records.unshift(resultRecord);
        order.resultRecordId = resultRecord.id;
        // A result typed by the doctor was not received from a laboratory.
        order.resultRecordedBy = actor;
        delete order.resultLab;
        addLog(wallet, actor, `Recorded lab result: ${title}`);
      }
      order.status = next;
      order.closedAt = nowIso;
      order.closedBy = clinician.id;
      if (wallet) {
        addLog(
          wallet,
          clinician.fullName || "Clinician",
          `Lab order ${next}: ${order.test}`,
        );
      }
      persist();
      send(res, 200, { order, ...(resultRecord ? { record: resultRecord } : {}) });
      return true;
    }

    // --- WS-4 doctor workspace: referrals ----------------------------------

    // Who a patient can be referred to. Only the fields the picker shows are
    // exposed — never tokens, PIN hashes or contact details.
    if (method === "GET" && path === "/v1/provider/colleagues") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (!["doctor", "admin"].includes(String(clinician.role || "").toLowerCase())) {
        send(res, 403, { error: "Only doctors can look up colleagues." });
        return true;
      }
      const colleagues = Object.values(store.clinicians || {})
        .filter(
          (item) =>
            item.role === "doctor" &&
            item.id !== clinician.id &&
            !item.closedAt &&
            clinicianApprovalStatus(item) === "approved" &&
            !isTestClinician(item),
        )
        .map((item) => ({
          id: item.id,
          fullName: item.fullName || "Doctor",
          username: item.username || "",
          specialty: item.specialty || "",
          facility: item.facility || "",
          city: item.city || "",
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      send(res, 200, { colleagues });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/referrals") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureReferrals();
      const decorate = (item) => {
        const wallet = walletByPhone(item.patientPhone);
        return {
          ...item,
          patientName: wallet?.patient?.fullName || item.patientName || "Patient",
          patientSambaId: wallet?.patient?.sambaId || item.patientSambaId || "",
        };
      };
      const { incoming, outgoing } = splitReferrals(store.referrals, clinician.id);
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        incoming: incoming.map(decorate),
        outgoing: outgoing.map(decorate),
      });
      return true;
    }

    if (method === "POST" && path === "/v1/provider/referrals") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureReferrals();
      if (!["doctor", "admin"].includes(String(clinician.role || "").toLowerCase())) {
        send(res, 403, { error: "Only doctors can refer a patient." });
        return true;
      }
      const body = await readBody(req);
      const parsed = normalizeReferralInput(body);
      if (!parsed.ok) {
        send(res, parsed.status, { error: parsed.error });
        return true;
      }
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return true;
      }
      const target = resolveReferralTarget(
        Object.values(store.clinicians || {}),
        { toClinicianId: body.toClinicianId, toUsername: body.toUsername },
        clinician.id,
      );
      if (!target.ok) {
        send(res, target.status, { error: target.error });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "Open a care relationship before referring this patient.",
        });
        return true;
      }
      if (
        isDuplicateReferral(store.referrals, {
          fromClinicianId: clinician.id,
          toClinicianId: target.target.id,
          patientPhone: phone,
        })
      ) {
        send(res, 409, {
          error: "An open referral for this patient is already with that clinician.",
        });
        return true;
      }
      const referral = {
        id: randomUUID(),
        fromClinicianId: clinician.id,
        fromClinicianName: clinician.fullName || "Clinician",
        fromFacility: clinician.facility || "",
        toClinicianId: target.target.id,
        toClinicianName: target.target.fullName || "Clinician",
        toUsername: target.target.username || "",
        specialty: parsed.value.specialty || target.target.specialty || "",
        patientPhone: phone,
        patientName: wallet.patient.fullName || "Patient",
        patientSambaId: wallet.patient.sambaId || "",
        reason: parsed.value.reason,
        urgency: parsed.value.urgency,
        note: parsed.value.note,
        status: "pending",
        createdAt: new Date().toISOString(),
        decidedAt: null,
        responseNote: "",
      };
      store.referrals.unshift(referral);
      addLog(
        wallet,
        referral.fromClinicianName,
        `Referred to ${referral.toClinicianName}${referral.specialty ? ` (${referral.specialty})` : ""}`,
      );
      persist();
      send(res, 201, { referral });
      return true;
    }

    const referralRespond = path.match(/^\/v1\/provider\/referrals\/([^/]+)\/respond$/);
    if (method === "POST" && referralRespond) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureReferrals();
      const referral = store.referrals.find(
        (item) => item.id === decodeURIComponent(referralRespond[1]),
      );
      const allowed = canRespond(referral, clinician.id);
      if (!allowed.ok) {
        send(res, allowed.status, { error: allowed.error });
        return true;
      }
      const body = await readBody(req);
      const next = responseStatus(body.action);
      if (!next) {
        send(res, 400, { error: "Respond with accept or decline." });
        return true;
      }
      const note = String(body.note || "").trim().slice(0, 240);
      referral.status = next;
      referral.decidedAt = new Date().toISOString();
      referral.decidedBy = clinician.id;
      referral.responseNote = note;
      const wallet = walletByPhone(referral.patientPhone);
      if (wallet) {
        addLog(wallet, clinician.fullName || "Clinician", `Referral ${next}`);
      }
      persist();
      send(res, 200, { referral });
      return true;
    }

    const referralWithdraw = path.match(/^\/v1\/provider\/referrals\/([^/]+)\/withdraw$/);
    if (method === "POST" && referralWithdraw) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureReferrals();
      const referral = store.referrals.find(
        (item) => item.id === decodeURIComponent(referralWithdraw[1]),
      );
      const allowed = canWithdraw(referral, clinician.id);
      if (!allowed.ok) {
        send(res, allowed.status, { error: allowed.error });
        return true;
      }
      referral.status = "withdrawn";
      referral.decidedAt = new Date().toISOString();
      referral.decidedBy = clinician.id;
      const wallet = walletByPhone(referral.patientPhone);
      if (wallet) {
        addLog(
          wallet,
          clinician.fullName || "Clinician",
          `Withdrew referral to ${referral.toClinicianName}`,
        );
      }
      persist();
      send(res, 200, { referral });
      return true;
    }

    const referralClose = path.match(/^\/v1\/provider\/referrals\/([^/]+)\/close$/);
    if (method === "POST" && referralClose) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      ensureReferrals();
      const referral = store.referrals.find(
        (item) => item.id === decodeURIComponent(referralClose[1]),
      );
      const allowed = canClose(referral, clinician.id);
      if (!allowed.ok) {
        send(res, allowed.status, { error: allowed.error });
        return true;
      }
      referral.status = "completed";
      referral.closedAt = new Date().toISOString();
      referral.decidedBy = clinician.id;
      const wallet = walletByPhone(referral.patientPhone);
      if (wallet) {
        addLog(
          wallet,
          clinician.fullName || "Clinician",
          `Closed referral to ${referral.toClinicianName}`,
        );
      }
      persist();
      send(res, 200, { referral });
      return true;
    }

    // --- Administration: cross-wallet operations snapshot -------------------

    // Laboratory and pharmacy sign-ups wait here until an admin checks them.
    if (method === "GET" && path === "/v1/admin/clinicians") {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const status = String(url.searchParams.get("status") || "pending").toLowerCase();
      const needle = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const items = Object.values(store.clinicians || {})
        .filter((item) => item.role !== "admin")
        .filter((item) => {
          if (status === "closed") return Boolean(item.closedAt);
          if (status === "all") return true;
          return !item.closedAt && (item.approval?.status || "approved") === status;
        })
        .filter((item) => {
          if (!needle) return true;
          return [item.fullName, item.username, item.facility, item.city, item.phone, item.email]
            .join(" ")
            .toLowerCase()
            .includes(needle);
        })
        .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
        .slice(0, 200)
        .map((item) => ({
          ...clinicianPublic(item),
          username: item.username,
          approval: item.approval || { status: "approved" },
          createdAt: item.createdAt || null,
          closedAt: item.closedAt || null,
        }));
      send(res, 200, { clinicians: items });
      return true;
    }

    // Closing a clinician account: it leaves every patient search, takes no
    // new bookings and can no longer sign in. Records it wrote stay in the
    // patients' wallets, because medical history must not disappear.
    function closeClinicianAccount(target, closedBy, reason) {
      target.closedAt = new Date().toISOString();
      target.closedBy = closedBy;
      target.closedReason = String(reason || "").trim().slice(0, 240);
      if (target.labProfile) target.labProfile = { ...target.labProfile, published: false };
      if (target.pharmacyProfile) target.pharmacyProfile = { ...target.pharmacyProfile, published: false };
      revokeAllSessions("provider", target.username);
      persist();
    }

    if (method === "POST" && path === "/v1/provider/account/close") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role === "admin") {
        send(res, 403, { error: "Administrator accounts cannot be closed from here." });
        return true;
      }
      const body = await readBody(req);
      if (String(body.confirm || "").trim().toUpperCase() !== "CLOSE") {
        send(res, 400, { error: "Type CLOSE in the confirmation field to close your account." });
        return true;
      }
      const verified = await verifyPin(String(body.pin || "").trim(), clinician.pinHash, PIN_PEPPER);
      if (!verified.ok) {
        send(res, 401, { error: "Incorrect PIN." });
        return true;
      }
      closeClinicianAccount(clinician, clinician.id, body.reason);
      send(res, 200, { closed: true, closedAt: clinician.closedAt });
      return true;
    }

    const adminCloseMatch = path.match(/^\/v1\/admin\/clinicians\/([^/]+)\/close$/);
    if (method === "POST" && adminCloseMatch) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const target = findClinicianById(decodeURIComponent(adminCloseMatch[1]));
      if (!target || target.role === "admin") {
        send(res, 404, { error: "Account not found." });
        return true;
      }
      if (target.closedAt) {
        send(res, 409, { error: "This account is already closed." });
        return true;
      }
      const body = await readBody(req);
      closeClinicianAccount(target, admin.id, body.reason);
      send(res, 200, { clinician: { ...clinicianPublic(target), closedAt: target.closedAt } });
      return true;
    }

    const approvalMatch = path.match(/^\/v1\/admin\/clinicians\/([^/]+)\/(approve|reject)$/);
    if (method === "POST" && approvalMatch) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const target = findClinicianById(decodeURIComponent(approvalMatch[1]));
      if (!target || target.role === "admin") {
        send(res, 404, { error: "Account not found." });
        return true;
      }
      const body = await readBody(req);
      const approve = approvalMatch[2] === "approve";
      target.approval = {
        ...(target.approval || {}),
        status: approve ? "approved" : "rejected",
        decidedAt: new Date().toISOString(),
        decidedBy: admin.id,
        note: String(body.note || "").trim().slice(0, 240),
      };
      // A rejected lab or pharmacy disappears from patient searches at once
      // and its open sessions stop working.
      if (!approve) {
        if (target.labProfile) target.labProfile = { ...target.labProfile, published: false };
        if (target.pharmacyProfile) target.pharmacyProfile = { ...target.pharmacyProfile, published: false };
        revokeAllSessions("provider", target.username);
      }
      persist();
      send(res, 200, { clinician: { ...clinicianPublic(target), approval: target.approval } });
      return true;
    }

    if (method === "GET" && path === "/v1/admin/legal-holds") {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const holds = Object.entries(ensureLegalHolds())
        .map(([phone, hold]) => ({ phone, ...hold }))
        .sort((a, b) => String(b.placedAt || "").localeCompare(String(a.placedAt || "")));
      send(res, 200, { holds });
      return true;
    }

    if (method === "POST" && path === "/v1/admin/legal-holds") {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const body = await readBody(req);
      const phone = normalizePhone(body.phone);
      if (!phone) {
        send(res, 400, { error: "A patient phone number is required." });
        return true;
      }
      const active = body.active !== false;
      const reason = String(body.reason || "").trim().slice(0, 240);
      const now = new Date().toISOString();
      const holds = ensureLegalHolds();
      if (active && reason.length < 3) {
        send(res, 400, { error: "Explain why the legal hold is being placed." });
        return true;
      }
      if (!active) {
        const current = holds[phone];
        if (!current) {
          send(res, 404, { error: "No legal hold exists for that patient." });
          return true;
        }
        current.active = false;
        current.releasedAt = now;
        current.releasedBy = admin.fullName || admin.username;
      } else {
        holds[phone] = {
          active: true,
          reason,
          placedAt: now,
          placedBy: admin.fullName || admin.username,
          releasedAt: null,
          releasedBy: null,
        };
      }
      const wallet = store.wallets?.[phone];
      if (wallet) {
        addLog(
          wallet,
          admin.fullName || "Administrator",
          active ? "Legal hold placed" : "Legal hold released",
        );
      }
      persistCritical();
      send(res, 200, { hold: holds[phone] });
      return true;
    }

    if (method === "POST" && path === "/v1/admin/retention/sweep") {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const body = await readBody(req);
      const days = positiveNumber(body.days, RETENTION_INACTIVE_DAYS);
      const report = await runRetentionSweep({ inactiveDays: days });
      send(res, 200, { generatedAt: new Date().toISOString(), inactiveDays: days, ...report });
      return true;
    }

    if (method === "GET" && path === "/v1/admin/audit/verify") {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const broken = [];
      let wallets = 0;
      for (const [phone, wallet] of Object.entries(store.wallets || {})) {
        if (!wallet?.patient) continue;
        wallets += 1;
        const result = verifyAuditChain(wallet.audit || []);
        if (!result.ok) {
          broken.push({ kind: "wallet", ref: patientRefFor(phone), ...result });
        }
      }
      let archives = 0;
      for (const [patientRef, archive] of Object.entries(ensureAuditArchive())) {
        for (const chain of archive?.chains || []) {
          archives += 1;
          const result = verifyAuditChain(chain.chain || []);
          if (!result.ok) {
            broken.push({ kind: "archive", ref: patientRef, ...result });
          }
        }
      }
      send(res, 200, { ok: broken.length === 0, wallets, archives, broken });
      return true;
    }

    if (method === "GET" && path === "/v1/admin/ops") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return true;
      }
      const consents = [];
      const logs = [];
      const ledger = [];
      for (const wallet of allWallets()) {
        const patientName = wallet?.patient?.fullName || "Patient";
        const patientSambaId = wallet?.patient?.sambaId || "";
        for (const item of wallet.consents || []) {
          consents.push({
            id: item.id,
            patientName,
            patientSambaId,
            providerName: item.providerName || "Provider",
            role: item.role || "Doctor",
            status: item.status || "active",
            scope: item.scope || "Record",
            expiresAt: item.expiresAt || "",
            shareCode: item.shareCode || "",
          });
        }
        for (const item of wallet.logs || []) {
          logs.push({
            id: item.id,
            patientName,
            actor: item.actor || "System",
            action: item.action || "",
            at: item.at || "",
            pending: Boolean(item.pending),
          });
        }
        for (const item of wallet.records || []) {
          ledger.push({
            id: item.id,
            patientName,
            kind: item.kind || "record",
            date: item.date || "",
            actor: item.actor || "",
            hash: item.hash || "",
          });
        }
      }
      consents.sort((a, b) => String(b.expiresAt).localeCompare(String(a.expiresAt)));
      logs.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      ledger.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        consents: consents.slice(0, 200),
        logs: logs.slice(0, 200),
        ledger: { entries: ledger.slice(0, 200) },
      });
      return true;
    }

    // --- Clinic ledger: operational cashbook for the facility ----------------

    if (method === "GET" && path === "/v1/provider/finance") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const facility = clinician.facility || "";
      const entries = ensureClinicLedger().filter(
        (e) => e.facility === facility || clinician.role === "admin",
      );
      entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const income = entries.reduce((s, e) => s + (Number(e.income) || 0), 0);
      const expense = entries.reduce((s, e) => s + (Number(e.expense) || 0), 0);
      send(res, 200, {
        generatedAt: new Date().toISOString(),
        facility,
        entries: entries.slice(0, 500),
        totals: { income, expense, net: income - expense, count: entries.length },
      });
      return true;
    }

    if (method === "POST" && path === "/v1/provider/finance") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req);
      const date = String(body.date || "").trim();
      const type = String(body.type || "").trim();
      const category = String(body.category || "").trim();
      const description = String(body.description || "").trim();
      const method_ = String(body.method || "Cash").trim();
      const counterparty = String(body.counterparty || "").trim();
      const income = Math.max(0, Number(body.income) || 0);
      const expense = Math.max(0, Number(body.expense) || 0);
      if (!date || !type || !category || !description) {
        send(res, 400, { error: "date, type, category and description are required." });
        return true;
      }
      if (income === 0 && expense === 0) {
        send(res, 400, { error: "Either income or expense must be greater than zero." });
        return true;
      }
      const entry = {
        id: randomUUID(),
        facility: clinician.facility || "",
        date,
        type,
        category,
        description,
        method: method_,
        counterparty,
        income,
        expense,
        createdBy: clinician.username,
        createdAt: new Date().toISOString(),
      };
      ensureClinicLedger().push(entry);
      persist();
      send(res, 201, { entry });
      return true;
    }

    if (method === "DELETE" && path.startsWith("/v1/provider/finance/")) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const entryId = path.slice("/v1/provider/finance/".length);
      const ledger = ensureClinicLedger();
      const idx = ledger.findIndex((e) => e.id === entryId);
      if (idx === -1) {
        send(res, 404, { error: "Ledger entry not found." });
        return true;
      }
      const entry = ledger[idx];
      if (entry.facility !== clinician.facility && clinician.role !== "admin") {
        send(res, 403, { error: "You can only delete entries from your facility." });
        return true;
      }
      ledger.splice(idx, 1);
      persist();
      send(res, 200, { deleted: entryId });
      return true;
    }

    if (method === "POST" && path === "/v1/provider/finance/import") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length === 0) {
        send(res, 400, { error: "rows array is required and must not be empty." });
        return true;
      }
      const ledger = ensureClinicLedger();
      const created = [];
      for (const row of rows.slice(0, 500)) {
        const income = Math.max(0, Number(row.income || row.Income) || 0);
        const expense = Math.max(0, Number(row.expense || row.Expense) || 0);
        if (income === 0 && expense === 0) continue;
        const entry = {
          id: randomUUID(),
          facility: clinician.facility || "",
          date: String(row.date || row.Date || "").trim(),
          type: String(row.type || row.Type || "").trim(),
          category: String(row.category || row.Category || "").trim(),
          description: String(row.description || row.Description || "").trim(),
          method: String(row.method || row.Method || "Cash").trim(),
          counterparty: String(row.counterparty || row.Counterparty || "").trim(),
          income,
          expense,
          createdBy: clinician.username,
          createdAt: new Date().toISOString(),
        };
        ledger.push(entry);
        created.push(entry);
      }
      persist();
      send(res, 201, { imported: created.length, entries: created.slice(0, 50) });
      return true;
    }

    // Run the unattended reminder sweep on demand, so an operator can nudge the
    // patients whose consent is about to lapse without waiting for the timer.
    // Same rule as the timer, so a manual run can never double-text.
    if (method === "POST" && path === "/v1/admin/reminders/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return true;
      }
      const report = await runReminderSweep();
      send(res, 200, { generatedAt: new Date().toISOString(), ...report });
      return true;
    }

    if (method === "POST" && path === "/v1/admin/appointment-reminders/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return true;
      }
      const report = await runAppointmentReminderSweep();
      send(res, 200, { generatedAt: new Date().toISOString(), ...report });
      return true;
    }

    if (method === "POST" && path === "/v1/admin/media-erasures/sweep") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "admin") {
        send(res, 403, { error: "Administrator access only." });
        return true;
      }
      const report = await runMediaErasureSweep();
      const pending = ensureMediaErasures().filter((record) => record.status === "pending").length;
      send(res, 200, { generatedAt: new Date().toISOString(), ...report, pending });
      return true;
    }

    // --- Account verification (WS-1) for clinician accounts ----------------

    if (method === "POST" && path === "/v1/provider/verify/request") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req);
      const channel = String(body.channel || "email").trim().toLowerCase();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return true;
      }
      const verification = ensureClinicianVerification(clinician);
      if (verification[channel].verified) {
        send(res, 409, {
          error: channel === "email" ? "Your email is already verified." : "Your phone is already verified.",
        });
        return true;
      }
      const dest = channel === "email" ? normalizeEmail(clinician.email || "") : normalizePhone(clinician.phone);
      if (!dest) {
        send(res, 400, {
          error:
            channel === "email"
              ? "No email address on this clinician profile."
              : "No phone number on this clinician profile.",
        });
        return true;
      }
      const rate = checkOtpSendRate(dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return true;
      }
      const purpose = channel === "email" ? "verify_email" : "verify_phone";
      const issued = await issueOtp({
        audience: "provider",
        accountId: clinician.username,
        purpose,
        channel,
        dest,
        emailDest: normalizeEmail(clinician.email || ""),
      });
      if (!issued.delivery.delivered) {
        send(res, 502, otpDeliveryFailure(issued.delivery));
        return true;
      }
      recordOtpSend(issued.delivery.dest || dest);
      persist();
      send(res, 200, {
        ok: true,
        channel: issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        policy: `Enter the 6-digit code sent to your ${issued.delivery.channel === "email" ? "email" : "phone"}. Codes expire in 10 minutes and allow 5 attempts.`,
      });
      return true;
    }

    if (method === "POST" && path === "/v1/provider/verify/confirm") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req);
      const channel = String(body.channel || "email").trim().toLowerCase();
      const code = String(body.code || "").trim();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return true;
      }
      if (!/^\d{6}$/.test(code)) {
        send(res, 400, { error: "Enter the 6-digit code you received." });
        return true;
      }
      const verification = ensureClinicianVerification(clinician);
      if (verification[channel].verified) {
        send(res, 409, {
          error: channel === "email" ? "Your email is already verified." : "Your phone is already verified.",
        });
        return true;
      }
      const purpose = channel === "email" ? "verify_email" : "verify_phone";
      const key = otpKey("provider", clinician.username, purpose);
      if (!verificationLockOk(key)) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
        });
        return true;
      }
      const checked = consumeOtp({
        audience: "provider",
        accountId: clinician.username,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(key);
        send(res, 401, { error: checked.error });
        return true;
      }
      clinician.verification[channel] = { verified: true, at: new Date().toISOString() };
      persist();
      send(res, 200, {
        ok: true,
        channel,
        verification: clinician.verification,
        message: channel === "email" ? "Your email address is now verified." : "Your phone number is now verified.",
      });
      return true;
    }

    if (method === "PUT" && path === "/v1/provider/profile") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req, MAX_MEDIA_JSON_BYTES);
      const fullName = pickText(body.fullName, clinician.fullName).trim();
      const title = pickText(body.title, clinician.title || (clinician.role === "doctor" ? "Dr." : "")).trim();
      const specialty = pickText(body.specialty, clinician.specialty).trim();
      const facility = pickText(body.facility, clinician.facility).trim();
      const city = pickText(body.city, clinician.city).trim();
      const phone = normalizePhone(body.phone != null ? body.phone : clinician.phone);
      const email = pickText(body.email, clinician.email || "").trim().toLowerCase();
      const licenseNumber = pickText(body.licenseNumber, clinician.licenseNumber || "")
        .trim()
        .toUpperCase();
      const yearsExperience = Number(
        body.yearsExperience != null ? body.yearsExperience : clinician.yearsExperience || 0,
      );
      const languages = Array.isArray(body.languages)
        ? body.languages.map((item) => String(item).trim()).filter(Boolean)
        : typeof body.languages === "string"
          ? body.languages
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
          : Array.isArray(clinician.languages)
            ? clinician.languages
            : [];
      const bio = pickText(body.bio, clinician.bio || "").trim();
      const address = pickText(body.address, clinician.address || "").trim();
      const latitude = body.latitude != null ? Number(body.latitude) : (clinician.latitude ?? null);
      const longitude = body.longitude != null ? Number(body.longitude) : (clinician.longitude ?? null);
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return true;
      }
      if (specialty.length < 2) {
        send(res, 400, { error: "Select your specialty." });
        return true;
      }
      if (facility.length < 2) {
        send(res, 400, { error: "Enter your facility." });
        return true;
      }
      let photoUrl = clinician.photoUrl || "";
      if (body.photoBase64) {
        const saved = await saveAvatarFile(
          "clinician",
          clinician.id || clinician.username,
          body.photoBase64,
        );
        if (!saved.ok) {
          send(res, 400, { error: saved.error });
          return true;
        }
        photoUrl = saved.photoUrl;
      } else if (body.clearPhoto === true) {
        photoUrl = "";
      }
      clinician.fullName = fullName;
      clinician.title = title;
      clinician.specialty = specialty;
      clinician.facility = facility;
      clinician.city = city;
      clinician.phone = phone;
      clinician.email = email;
      clinician.licenseNumber = licenseNumber;
      clinician.yearsExperience = Number.isFinite(yearsExperience) ? yearsExperience : 0;
      clinician.languages = languages;
      clinician.bio = bio;
      clinician.address = address;
      clinician.latitude = Number.isFinite(latitude) ? latitude : null;
      clinician.longitude = Number.isFinite(longitude) ? longitude : null;
      clinician.photoUrl = photoUrl;
      persist();
      send(res, 200, { profile: clinicianPublic(clinician) });
      return true;
    }

    if (method === "GET" && path === "/v1/care/patients") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const patients = liveCareLinksForClinician(clinician.id)
        .map((link) => {
          const wallet = walletByPhone(link.patientPhone);
          const patient = normalizePatientRecord(wallet?.patient || {});
          const birthDate = String(patient.birthDate || "").trim();
          const allergies = Array.isArray(patient.allergies)
            ? patient.allergies.map((item) => String(item).trim()).filter(Boolean)
            : [];
          const conditions = Array.isArray(patient.conditions)
            ? patient.conditions.map((item) => String(item).trim()).filter(Boolean)
            : [];
          return {
            linkId: link.id,
            relationship: link.relationship,
            linkedAt: link.linkedAt,
            shareCode: link.shareCode || "",
            notes: link.notes || "",
            patientPhone: link.patientPhone,
            sambaId: patient.sambaId || "",
            fullName: patient.fullName || "Unknown patient",
            username: patient.username || "",
            phone: patient.phone || `+237 ${link.patientPhone}`,
            email: patient.email || "",
            birthDate,
            age: ageFromBirthDate(birthDate),
            city: patient.city || "",
            bloodType: patient.bloodType || "",
            sex: patient.sex || "unspecified",
            heightCm: patient.heightCm ?? null,
            weightKg: patient.weightKg ?? null,
            allergies,
            conditions,
            emergencyContactName: patient.emergencyContactName || "",
            emergencyContactPhone: patient.emergencyContactPhone || "",
            photoUrl: patient.photoUrl || "",
            certifications: patient.certifications || {},
          };
        })
        .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
      send(res, 200, { patients, clinician: clinicianPublic(clinician) });
      return true;
    }

    if (method === "POST" && path === "/v1/care/certify") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can certify sensitive clinical fields." });
        return true;
      }
      const body = await readBody(req);
      const phone = normalizePhone(body.patientPhone || body.phone);
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      const patient = normalizePatientRecord(wallet.patient);
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      const updates = [];
      if (body.bloodType != null && String(body.bloodType).trim() !== "") {
        const bloodType = String(body.bloodType).trim();
        if (!allowedBlood.has(bloodType)) {
          send(res, 400, { error: "Enter a valid blood group." });
          return true;
        }
        patient.bloodType = bloodType;
        patient.certifications.bloodType = certificationStamp(clinician, bloodType);
        updates.push(`blood group ${bloodType}`);
      }
      if (body.heightCm != null && String(body.heightCm).trim() !== "") {
        const height = Number(body.heightCm);
        if (!Number.isFinite(height) || height < 40 || height > 250) {
          send(res, 400, { error: "Height must be between 40 and 250 cm." });
          return true;
        }
        patient.heightCm = Math.round(height * 10) / 10;
        const value = formatVitalValue(patient.heightCm);
        patient.certifications.heightCm = certificationStamp(clinician, value);
        updates.push(`height ${value} cm`);
      }
      if (body.weightKg != null && String(body.weightKg).trim() !== "") {
        const weight = Number(body.weightKg);
        if (!Number.isFinite(weight) || weight < 2 || weight > 400) {
          send(res, 400, { error: "Weight must be between 2 and 400 kg." });
          return true;
        }
        patient.weightKg = Math.round(weight * 10) / 10;
        const value = formatVitalValue(patient.weightKg);
        patient.certifications.weightKg = certificationStamp(clinician, value);
        updates.push(`weight ${value} kg`);
      }
      if (updates.length === 0) {
        send(res, 400, {
          error: "Provide blood group, height or weight to certify.",
        });
        return true;
      }
      wallet.patient = patient;
      addLog(wallet, clinician.fullName, `Certified ${updates.join(", ")}`);
      persist();
      send(res, 200, {
        ok: true,
        patient: wallet.patient,
        ...walletPayload(wallet),
      });
      return true;
    }

    if (method === "POST" && path === "/v1/care/link") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can open a care relationship." });
        return true;
      }
      const body = await readBody(req);
      let phone = normalizePhone(body.patientPhone || body.phone);
      const shareCode = String(body.shareCode || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "");
      const relationship = String(body.relationship || "attending").trim().toLowerCase();
      const notes = String(body.notes || "").trim();
      const allowed = new Set(["attending", "consultant", "followup", "referring"]);
      if (!shareCode) {
        send(res, 400, { error: "Patient share code is required." });
        return true;
      }
      if (!allowed.has(relationship)) {
        send(res, 400, { error: "Choose attending, consultant, followup or referring." });
        return true;
      }

      let wallet = phone ? walletByPhone(phone) : null;
      let grant = null;
      if (wallet) {
        grant = (wallet.consents || []).find(
          (item) =>
            String(item.shareCode || "").toUpperCase().replace(/\s+/g, "") === shareCode &&
            item.status === "active",
        );
      }
      // Share code alone can resolve the patient wallet.
      if (!grant) {
        const found = findGrantByCode(shareCode);
        if (found) {
          wallet = found.wallet;
          grant = found.grant;
          phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
        }
      }
      // A revoked, ended or expired code still exists on the patient's wallet.
      // Say so instead of claiming no patient matches the code.
      if (!grant) {
        for (const candidate of Object.values(store.wallets || {})) {
          const prior = (candidate.consents || []).find(
            (item) =>
              String(item.shareCode || "").toUpperCase().replace(/\s+/g, "") ===
              shareCode,
          );
          if (!prior) continue;
          wallet = candidate;
          phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
          if (["revoked", "ended", "inactive"].includes(String(prior.status || "").toLowerCase())) {
            send(res, 403, {
              error: "That share code was revoked or ended. Ask the patient to share a new code.",
              code: "CONSENT_REVOKED",
            });
            return true;
          }
          if (
            prior.status === "expired" ||
            new Date(prior.expiresAt).getTime() < Date.now()
          ) {
            send(res, 403, {
              error: "That consent code has expired. Ask the patient to renew Access.",
              code: "CONSENT_EXPIRED",
            });
            return true;
          }
          break;
        }
      }
      if (!wallet?.patient) {
        send(res, 404, {
          error: "No patient wallet matches that share code. Ask the patient to open Access and generate a code.",
        });
        return true;
      }
      if (!grant) {
        send(res, 403, {
          error: "Share code not found or inactive. Ask the patient to tap Share with doctor again.",
        });
        return true;
      }
      const role = String(grant.role || "").toLowerCase();
      if (!role.includes("doctor") && !role.includes("clinician") && clinician.role === "doctor") {
        send(res, 403, {
          error: "That code is not a Doctor access grant. Ask the patient to choose role Doctor.",
        });
        return true;
      }
      if (new Date(grant.expiresAt).getTime() < Date.now()) {
        send(res, 403, { error: "That consent code has expired. Ask the patient to renew Access." });
        return true;
      }
      if (grant.clinicianId && grant.clinicianId !== clinician.id) {
        send(res, 403, {
          error: "That share code was issued for a different provider.",
        });
        return true;
      }
      if (!grant.clinicianId) {
        grant.clinicianId = clinician.id;
      }
      const existing = activeCareLink(clinician.id, phone);
      if (existing) {
        existing.relationship = relationship;
        existing.shareCode = shareCode;
        existing.notes = notes;
        existing.linkedAt = new Date().toISOString();
        persist();
        send(res, 200, { link: existing, patient: wallet.patient });
        return true;
      }
      const link = {
        id: randomUUID(),
        clinicianId: clinician.id,
        clinicianName: clinician.fullName,
        patientPhone: phone,
        patientSambaId: wallet.patient.sambaId,
        relationship,
        status: "active",
        shareCode,
        notes,
        linkedAt: new Date().toISOString(),
      };
      store.careLinks.unshift(link);
      addLog(wallet, clinician.fullName, `Care relationship opened (${relationship})`);
      persist();
      send(res, 201, { link, patient: wallet.patient });
      return true;
    }

    if (method === "POST" && path.match(/^\/v1\/care\/link\/[^/]+\/end$/)) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const linkId = path.split("/")[4];
      const link = (store.careLinks || []).find((item) => item.id === linkId);
      if (!link || link.clinicianId !== clinician.id) {
        send(res, 404, { error: "Care relationship not found." });
        return true;
      }
      link.status = "ended";
      link.endedAt = new Date().toISOString();
      const wallet = walletByPhone(link.patientPhone);
      if (wallet) {
        // Ending the relationship must also close the consent behind it, so the
        // same share code cannot open a new relationship without the patient.
        const grant = grantForCareLink(link, wallet);
        if (grant && grant.status === "active") {
          grant.status = "revoked";
          grant.revokedAt = new Date().toISOString();
          addLog(wallet, clinician.fullName, "Consent revoked (care relationship ended)");
        }
        addLog(wallet, clinician.fullName, "Care relationship ended");
      }
      persist();
      send(res, 200, { link });
      return true;
    }

    if (method === "GET" && path === "/v1/provider/patient") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const phone = normalizePhone(url.searchParams.get("phone"));
      if (!phone) {
        send(res, 400, { error: "Phone is required." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, {
          error: "No active care relationship with this patient. Link them with a consent code first.",
        });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      send(res, 200, { ...walletPayload(wallet), careLink: link || null });
      return true;
    }

    // The patient app's language toggle reports its choice here, so anything
    // the server sends them later (renewal reminders) is in that language.
    if (method === "PUT" && path === "/v1/patient/language") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return true;
      }
      const body = await readBody(req);
      const requested = String(body.language || "").trim().toLowerCase().slice(0, 2);
      if (requested !== "en" && requested !== "fr") {
        send(res, 400, { error: "Language must be en or fr." });
        return true;
      }
      wallet.patient.language = requested;
      persist();
      send(res, 200, { language: requested });
      return true;
    }

    // Phase 4 / P1-10: appointment-reminder preferences and push devices.
    if (method === "GET" && path === "/v1/patient/notification-preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      send(res, 200, {
        preferences: normalizeNotificationPrefs(wallet.patient?.notificationPrefs),
      });
      return true;
    }

    if (method === "PUT" && path === "/v1/patient/notification-preferences") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const updated = updateNotificationPrefs(wallet.patient?.notificationPrefs, body);
      if (!updated.ok) {
        send(res, 400, { error: updated.error });
        return true;
      }
      if (!wallet.patient) wallet.patient = {};
      wallet.patient.notificationPrefs = updated.prefs;
      addLog(wallet, wallet.patient.fullName, "Notification preferences updated");
      persist();
      send(res, 200, { preferences: updated.prefs });
      return true;
    }

    if (method === "GET" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const phone = normalizePhone(wallet.auth.phone);
      const tokens = ensurePushTokens()
        .filter((item) => normalizePhone(item.patientPhone) === phone)
        .map((item) => ({
          id: item.id,
          platform: item.platform,
          lastSeenAt: item.lastSeenAt,
          token: item.token,
        }));
      send(res, 200, { tokens });
      return true;
    }

    if (method === "POST" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const value = String(body.token || "").trim();
      const platform = String(body.platform || "").trim().toLowerCase();
      if (value.length < 16 || value.length > 4096) {
        send(res, 400, { error: "Push token must be between 16 and 4096 characters." });
        return true;
      }
      if (!["ios", "android", "web"].includes(platform)) {
        send(res, 400, { error: "platform must be ios, android or web." });
        return true;
      }
      const tokens = ensurePushTokens();
      const nowIso = new Date().toISOString();
      let record = tokens.find((item) => item.token === value);
      if (record) {
        record.patientPhone = wallet.auth.phone;
        record.platform = platform;
        record.lastSeenAt = nowIso;
      } else {
        record = {
          id: randomUUID(),
          patientPhone: wallet.auth.phone,
          token: value,
          platform,
          createdAt: nowIso,
          lastSeenAt: nowIso,
        };
        tokens.push(record);
      }
      persist();
      send(res, 201, { token: record });
      return true;
    }

    if (method === "DELETE" && path === "/v1/patient/push-tokens") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const value = String(body?.token || "").trim();
      const phone = normalizePhone(wallet.auth.phone);
      const before = ensurePushTokens().length;
      store.pushTokens = ensurePushTokens().filter((item) => {
        if (normalizePhone(item.patientPhone) !== phone) return true;
        return value ? item.token !== value : false;
      });
      const removed = before - store.pushTokens.length;
      if (removed) persist();
      send(res, 200, { ok: true, removed });
      return true;
    }

    if (method === "PUT" && path === "/v1/patient/profile") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      if (!wallet.patient) {
        send(res, 404, { error: "No patient wallet yet." });
        return true;
      }
      const body = await readBody(req, MAX_MEDIA_JSON_BYTES);
      const fullName = pickText(body.fullName, wallet.patient.fullName).trim();
      const city = pickText(body.city, wallet.patient.city).trim();
      const birthDate = pickText(body.birthDate, wallet.patient.birthDate).trim();
      const bloodType = pickText(body.bloodType, wallet.patient.bloodType).trim();
      const sex = pickText(body.sex, wallet.patient.sex || "unspecified").trim() || "unspecified";
      const emergencyContactName = pickText(
        body.emergencyContactName,
        wallet.patient.emergencyContactName,
      ).trim();
      const emergencyContactPhone = pickText(
        body.emergencyContactPhone,
        wallet.patient.emergencyContactPhone,
      ).trim();
      const language = normalizeLanguage(pickText(body.language, wallet.patient.language || "en"));
      const rawUsername = body.username != null
        ? normalizeUsername(body.username)
        : (wallet.patient.username || "");
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name." });
        return true;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return true;
      }
      if (rawUsername && rawUsername !== (wallet.patient.username || "")) {
        if (!/^[a-z0-9._-]{3,32}$/.test(rawUsername)) {
          send(res, 400, { error: "Username must be 3–32 letters, numbers, dots or dashes." });
          return true;
        }
        const taken = walletByUsername(rawUsername);
        if (taken && taken !== wallet) {
          send(res, 409, { error: "That username is already taken." });
          return true;
        }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        send(res, 400, { error: "Enter a valid date of birth." });
        return true;
      }
      if (!allowedBlood.has(bloodType)) {
        send(res, 400, { error: "Select a valid blood group." });
        return true;
      }
      let photoUrl = wallet.patient.photoUrl || "";
      let photoKey = wallet.patient.photoKey || "";
      if (body.photoBase64) {
        const saved = await saveAvatarFile("patient", wallet.auth?.phone || wallet.patient.sambaId, body.photoBase64);
        if (!saved.ok) {
          send(res, 400, { error: saved.error });
          return true;
        }
        photoUrl = saved.photoUrl;
        photoKey = saved.key;
      } else if (body.clearPhoto === true) {
        photoUrl = "";
        photoKey = "";
      }
      const email = pickText(body.email, wallet.patient.email || "").trim();
      const patient = normalizePatientRecord({
        ...wallet.patient,
        fullName,
        username: rawUsername,
        email,
        city,
        birthDate,
        bloodType,
        sex,
        language,
        allergies: body.allergies != null ? splitList(body.allergies) : wallet.patient.allergies || [],
        conditions:
          body.conditions != null ? splitList(body.conditions) : wallet.patient.conditions || [],
        emergencyContactName,
        emergencyContactPhone,
        photoUrl,
        photoKey,
      });
      // Patient edits clear doctor badges when the certified value no longer matches.
      syncCertificationValue(patient, "bloodType", bloodType);
      wallet.patient = patient;
      addLog(wallet, fullName, "Patient profile updated");
      reindexUsernames();
      persist();
      send(res, 200, { patient: wallet.patient, ...walletPayload(wallet) });
      return true;
    }

    // ── Phone number change: request OTP to new number ──────────────
    if (method === "POST" && path === "/v1/patient/change-phone/request") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const newPhone = normalizePhone(body.newPhone);
      if (newPhone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number." });
        return true;
      }
      if (newPhone === wallet.auth.phone) {
        send(res, 400, { error: "That is already your current number." });
        return true;
      }
      const existing = walletByPhone(newPhone);
      if (existing) {
        send(res, 409, { error: "That phone number is already linked to another account." });
        return true;
      }
      const rate = checkOtpSendRate(newPhone);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return true;
      }
      const issued = await issueOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose: "change_phone",
        channel: "sms",
        dest: newPhone,
      });
      if (!issued.delivery.delivered) {
        send(res, 502, otpDeliveryFailure(issued.delivery));
        return true;
      }
      recordOtpSend(newPhone);
      persist();
      send(res, 200, {
        ok: true,
        maskedDest: issued.delivery.maskedDest,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
      });
      return true;
    }

    // ── Phone number change: confirm OTP and migrate wallet ───────────
    if (method === "POST" && path === "/v1/patient/change-phone/confirm") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const newPhone = normalizePhone(body.newPhone);
      const code = String(body.code || "").trim();
      if (newPhone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number." });
        return true;
      }
      if (!/^\d{6}$/.test(code)) {
        send(res, 400, { error: "Enter the 6-digit code." });
        return true;
      }
      const existing = walletByPhone(newPhone);
      if (existing) {
        send(res, 409, { error: "That phone number is already linked to another account." });
        return true;
      }
      const checked = consumeOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose: "change_phone",
        code,
      });
      if (!checked.ok) {
        send(res, 400, { error: checked.error });
        return true;
      }
      const oldPhone = wallet.auth.phone;
      wallet.auth.phone = newPhone;
      if (wallet.patient) wallet.patient.phone = newPhone;
      store.wallets[newPhone] = wallet;
      delete store.wallets[oldPhone];
      for (const session of (store.sessions || [])) {
        if (session.accountId === oldPhone && session.audience === "patient") {
          session.accountId = newPhone;
        }
      }
      sessionIndex.clear();
      const now = Date.now();
      for (const session of (store.sessions || [])) {
        if (!session?.tokenHash || session.revokedAt) continue;
        if (new Date(session.expiresAt).getTime() <= now) continue;
        sessionIndex.set(session.tokenHash, session);
      }
      addLog(wallet, wallet.patient?.fullName || newPhone, "Phone number changed from " + oldPhone);
      persist();
      send(res, 200, { ok: true, phone: newPhone, patient: wallet.patient, ...walletPayload(wallet) });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/register") {
      const signupKey = clientIp(req, TRUST_PROXY);
      const signupGate = await signupThrottle.check(signupKey);
      if (!signupGate.ok) {
        res.setHeader("Retry-After", String(signupGate.retryAfterSec));
        send(res, 429, signupRefusal(signupGate));
        return true;
      }
      const body = await readBody(req);
      const fullName = String(body.fullName || "").trim();
      const username = normalizeUsername(body.username);
      const phone = normalizePhone(body.phone);
      const email = normalizeEmail(body.email);
      const pin = String(body.pin || "").trim();
      const city = String(body.city || "").trim();
      const birthDate = String(body.birthDate || "").trim();
      const bloodType = String(body.bloodType || "").trim();
      const sex = String(body.sex || "unspecified").trim() || "unspecified";
      const emergencyContactName = String(body.emergencyContactName || "").trim();
      const emergencyContactPhone = normalizePhone(body.emergencyContactPhone);
      // Saved so out-of-app messages (renewal reminders) match the language the
      // patient actually reads, not the clinician's screen.
      const language = normalizeLanguage(body.language);
      const allowedBlood = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"]);
      // Report D9: one aggregate "required fields" sentence hid which field was
      // wrong. Each check now names its own field.
      if (fullName.length < 3) {
        send(res, 400, { error: "Enter your full name (at least 3 characters)." });
        return true;
      }
      if (phone.length < 8) {
        send(res, 400, { error: "Enter a valid phone number." });
        return true;
      }
      if (!/^\d{6}$/.test(pin)) {
        send(res, 400, { error: "Choose a 6-digit PIN made of numbers only." });
        return true;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        send(res, 400, { error: "Enter your date of birth as YYYY-MM-DD." });
        return true;
      }
      if (city.length < 2) {
        send(res, 400, { error: "Enter your city." });
        return true;
      }
      if (!allowedBlood.has(bloodType)) {
        send(res, 400, { error: "Select a valid blood group." });
        return true;
      }
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        send(res, 400, {
          error: "Choose a username with 3 to 32 letters, numbers, dots or underscores.",
        });
        return true;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        send(res, 400, { error: "Enter a valid email address." });
        return true;
      }
      if (emergencyContactPhone.length < 8) {
        send(res, 400, {
          error: "Add an emergency phone number. Login codes are sent there.",
        });
        return true;
      }
      if (emergencyContactName.length < 2) {
        send(res, 400, { error: "Add an emergency contact name." });
        return true;
      }
      const existing = walletByPhone(phone);
      if (existing?.auth?.pinHash) {
        send(res, 409, {
          error: "This phone already has a wallet. Sign in instead.",
        });
        return true;
      }
      const usernameTaken = Boolean(walletByUsername(username));
      if (usernameTaken) {
        send(res, 409, { error: "That username is already taken. Choose another." });
        return true;
      }
      const emailTaken = allWallets().some(
        (item) => normalizeEmail(item.patient?.email) === email && item.auth?.pinHash,
      );
      if (emailTaken) {
        send(res, 409, { error: "That email already has a wallet. Sign in instead." });
        return true;
      }
      const wallet = ensureWallet(phone);
      wallet.patient = {
        sambaId: wallet.patient?.sambaId || newSambaId(),
        // Retention must never infer account age from a clinical date.
        createdAt: new Date().toISOString(),
        fullName,
        username,
        phone: `+237 ${phone}`,
        email,
        language,
        birthDate: birthDate,
        city,
        bloodType,
        sex,
        heightCm: null,
        weightKg: null,
        allergies: Array.isArray(body.allergies)
          ? body.allergies.map((item) => String(item).trim()).filter(Boolean)
          : [],
        conditions: Array.isArray(body.conditions)
          ? body.conditions.map((item) => String(item).trim()).filter(Boolean)
          : [],
        emergencyContactName,
        emergencyContactPhone,
        certifications: {},
      };
      wallet.auth = {
        phone,
        pinHash: await hashPin(pin, PIN_PEPPER),
        verification: emptyVerification(),
      };
      if (!wallet.appointment) wallet.appointment = emptyAppointment();
      if (!Array.isArray(wallet.records)) wallet.records = [];
      if (!Array.isArray(wallet.consents)) wallet.consents = [];
      if (!Array.isArray(wallet.logs)) wallet.logs = [];
      addLog(wallet, fullName, "Patient wallet created");
      reindexUsernames();
      persist();
      await signupThrottle.record(signupKey);
      send(res, 201, issuePatientSession(wallet));
      return true;
    }

    if (method === "POST" && path === "/v1/auth/patient") {
      const body = await readBody(req);
      const identifier = String(body.identifier || body.phone || body.email || body.username || "").trim();
      const pin = String(body.pin || "").trim();
      // Resolve first so phone/email/username variants share one throttle key.
      const account = resolvePatientAccount(identifier);
      const keys = loginKeys(
        "patient",
        account?.accountId || identifier,
        clientIp(req, TRUST_PROXY),
      );
      const gate = await loginGuard.check(keys);
      if (!gate.ok) {
        metrics.loginLockouts += 1;
        res.setHeader("Retry-After", String(gate.retryAfterSec));
        send(res, 429, {
          error: "Too many sign-in attempts. Wait a few minutes and try again.",
          retryAfterSec: gate.retryAfterSec,
        });
        return true;
      }
      if (!account?.wallet?.auth?.pinHash || !account.wallet.patient) {
        metrics.loginFailures += 1;
        await loginGuard.recordFailure(keys);
        // Same answer as a wrong PIN: a distinct "no wallet" reply told an
        // attacker which usernames, phones and emails have an account.
        send(res, 401, { error: "Incorrect sign-in details or PIN." });
        return true;
      }
      const verified = /^\d{6}$/.test(pin)
        ? await verifyPin(pin, account.wallet.auth.pinHash, PIN_PEPPER)
        : { ok: false, needsRehash: false };
      if (!verified.ok) {
        metrics.loginFailures += 1;
        const failure = await loginGuard.recordFailure(keys);
        if (failure.locked) {
          metrics.loginLockouts += 1;
          process.stderr.write(
            `[security] login lockout (${failure.scope}) for patient ${tokenFingerprint(identifier)}\n`,
          );
          res.setHeader("Retry-After", String(failure.retryAfterSec));
        }
        send(res, 401, { error: "Incorrect sign-in details or PIN." });
        return true;
      }
      if (account.wallet.auth.pinResetRequired) {
        send(res, 403, {
          error: "This account must reset its PIN before signing in. Request a reset code from the sign-in screen.",
          code: "PIN_RESET_REQUIRED",
        });
        return true;
      }
      await loginGuard.recordSuccess(keys);
      if (verified.needsRehash) {
        account.wallet.auth.pinHash = await hashPin(pin, PIN_PEPPER);
        persist();
      }
      // Soft verification gate (WS-1): off by default; REQUIRE_VERIFIED=true
      // forces phone OR email verification before PIN sign-in.
      if (REQUIRE_VERIFIED) {
        const verification = ensureVerification(account.wallet);
        const anyVerified = verification.phone.verified || verification.email.verified;
        if (!anyVerified) {
          addLog(account.wallet, account.wallet.patient.fullName, "Sign in blocked: account not verified");
          persist();
          send(res, 403, {
            error:
              walletLanguage(account.wallet) === "fr"
                ? "Vérifiez votre téléphone ou votre e-mail avant de vous connecter. Utilisez « Envoyer le code de vérification » pour vous connecter et vérifier."
                : "Verify your phone or email before signing in. Use Send verification code to sign in and verify.",
            code: "VERIFICATION_REQUIRED",
          });
          return true;
        }
      }
      send(res, 200, issuePatientSession(account.wallet));
      return true;
    }

    if (method === "POST" && path === "/v1/auth/otp/request") {
      const body = await readBody(req);
      const identifier = String(body.identifier || "").trim();
      const audience = String(body.audience || "patient").trim().toLowerCase();
      const purpose = String(body.purpose || "login").trim().toLowerCase();
      if (!["patient", "provider"].includes(audience)) {
        send(res, 400, { error: "Audience must be patient or provider." });
        return true;
      }
      if (!["login", "reset"].includes(purpose)) {
        send(res, 400, { error: "Purpose must be login or reset." });
        return true;
      }
      const account = resolveAccount(identifier, audience);
      if (!account) {
        // Answer exactly like a real send. Deciding by status code would let an
        // attacker enumerate accounts (and their phone/email) through this
        // anonymous endpoint; unknown identifiers are throttled like a failed
        // sign-in so the oracle cannot be swept quickly either.
        const probeKeys = loginKeys(`otp-${audience}`, tokenFingerprint(identifier), clientIp(req, TRUST_PROXY));
        const probeGate = await loginGuard.check(probeKeys);
        if (!probeGate.ok) {
          res.setHeader("Retry-After", String(probeGate.retryAfterSec));
          send(res, 429, {
            error: "Too many code requests. Wait a few minutes and try again.",
            retryAfterSec: probeGate.retryAfterSec,
          });
          return true;
        }
        await loginGuard.recordFailure(probeKeys);
        const requestedChannel = String(body.channel || "").trim().toLowerCase();
        const maskedChannel = requestedChannel === "email" ? "email" : "phone";
        send(res, 200, {
          ok: true,
          audience,
          purpose,
          channel: maskedChannel,
          via: maskedChannel,
          maskedDest: "***",
          provider: null,
          expiresInSec: Math.round(OTP_TTL_MS / 1000),
          policy:
            purpose === "reset"
              ? "Enter the 6-digit code, then choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts."
              : "Enter the 6-digit code sent to your phone or email. Codes expire in 10 minutes and allow 5 attempts.",
        });
        return true;
      }
      const channelPick = chooseOtpChannel(account, body.channel);
      if (!channelPick) {
        send(res, 400, {
          error:
            audience === "patient"
              ? "Add an emergency phone number on your profile so we can send a login code."
              : "This account has no phone or email on file for a verification code.",
        });
        return true;
      }
      // Per-destination abuse guards: resend cooldown + daily send cap.
      const rate = checkOtpSendRate(channelPick.dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return true;
      }
      const issued = await issueOtp({
        audience: account.audience,
        accountId: account.accountId,
        purpose,
        channel: channelPick.channel,
        dest: channelPick.dest,
        emailDest: account.channels.email,
      });
      if (!issued.delivery.delivered) {
        send(res, 502, otpDeliveryFailure(issued.delivery));
        return true;
      }
      recordOtpSend(issued.delivery.dest || channelPick.dest);
      const viaEmergency = channelPick.via === "emergency" && issued.delivery.channel === "phone";
      send(res, 200, {
        ok: true,
        audience: account.audience,
        purpose,
        channel: issued.delivery.channel,
        via: viaEmergency ? "emergency" : issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        ...(issued.delivery.smsIssue
          ? {
              smsIssue: issued.delivery.smsIssue,
              smsProvider: issued.delivery.smsProvider,
              fallbackFrom: "phone",
            }
          : {}),
        policy:
          purpose === "reset"
            ? viaEmergency
              ? "Enter the 6-digit code sent to your emergency number, then choose a new PIN. Codes expire in 10 minutes and allow 5 attempts."
              : "Enter the 6-digit code, then choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts."
            : viaEmergency
              ? "Enter the 6-digit code sent to your emergency number. Codes expire in 10 minutes and allow 5 attempts."
              : "Enter the 6-digit code sent to your phone or email. Codes expire in 10 minutes and allow 5 attempts.",
      });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/otp/verify") {
      const body = await readBody(req);
      const identifier = String(body.identifier || "").trim();
      const code = String(body.code || "").trim();
      const audience = String(body.audience || "patient").trim().toLowerCase();
      const purpose = String(body.purpose || "login").trim().toLowerCase();
      if (!["patient", "provider"].includes(audience)) {
        send(res, 400, { error: "Audience must be patient or provider." });
        return true;
      }
      if (!["login", "reset"].includes(purpose)) {
        send(res, 400, { error: "Purpose must be login or reset." });
        return true;
      }
      const account = resolveAccount(identifier, audience);
      if (!account) {
        // A code cannot be valid without an account, so say only that.
        send(res, 401, { error: "That code is not valid or has expired. Request a new one." });
        return true;
      }
      const otpEntry = store.otps?.[otpKey(account.audience, account.accountId, purpose)];
      if (otpEntry && !verificationLockOk(otpKey(account.audience, account.accountId, purpose))) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
          retryAfterSec: Math.max(1, Math.ceil((new Date(otpEntry.lockUntil).getTime() - Date.now()) / 1000)),
        });
        return true;
      }
      const checked = consumeOtp({
        audience: account.audience,
        accountId: account.accountId,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(otpKey(account.audience, account.accountId, purpose));
        send(res, 401, { error: checked.error });
        return true;
      }
      if (purpose === "login") {
        if (account.audience === "patient") {
          const wallet = account.wallet;
          const verification = ensureVerification(wallet);
          const channels = patientChannels(wallet);
          const channel = String(checked.channel || "").toLowerCase();
          const ownDest =
            channel === "email"
              ? normalizeEmail(checked.dest) === channels.email
              : channel === "phone"
                ? normalizePhone(checked.dest) === normalizePhone(channels.phone)
                : false;
          // A login code sent to the patient's own email or phone proves that
          // channel, so the profile stops saying "Not verified".
          if (ownDest && channel && !verification[channel].verified) {
            wallet.auth.verification[channel] = {
              verified: true,
              at: new Date().toISOString(),
            };
            addLog(
              wallet,
              wallet.patient?.fullName || "Patient",
              `Account ${channel} verified`,
            );
            persist();
          }
          send(res, 200, issuePatientSession(wallet));
          return true;
        }
        send(res, 200, issueProviderSession(account.clinician));
        return true;
      }
      const ticket = randomUUID();
      if (!store.otps || typeof store.otps !== "object") store.otps = {};
      store.otps[`reset:${ticket}`] = {
        audience: account.audience,
        accountId: account.accountId,
        purpose: "reset-ticket",
        attempts: 0,
        expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
      };
      persist();
      send(res, 200, {
        ok: true,
        resetTicket: ticket,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        policy: "Use this ticket once to set a new 6-digit PIN.",
      });
      return true;
    }

    // --- Account verification (WS-1): request a code for phone or email ------

    if (method === "POST" && path === "/v1/auth/verify/request") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const channel = String(body.channel || "phone").trim().toLowerCase();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return true;
      }
      ensureVerification(wallet);
      if (channel === "phone") {
        if (wallet.auth.verification.phone.verified) {
          send(res, 409, { error: "Your phone is already verified." });
          return true;
        }
      } else if (wallet.auth.verification.email.verified) {
        send(res, 409, { error: "Your email is already verified." });
        return true;
      }
      const channels = patientChannels(wallet);
      const dest = channel === "phone" ? channels.phone : channels.email;
      if (!dest) {
        send(res, 400, {
          error:
            channel === "phone"
              ? "No phone number on file for this wallet."
              : "No email address on file. Add one on your profile first.",
        });
        return true;
      }
      const rate = checkOtpSendRate(dest);
      if (!rate.ok) {
        send(res, 429, { error: rate.error, retryAfterSec: rate.retryAfterSec });
        return true;
      }
      const purpose = channel === "phone" ? "verify_phone" : "verify_email";
      const issued = await issueOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose,
        channel,
        dest,
        emailDest: channels.email,
      });
      if (!issued.delivery.delivered) {
        send(res, 502, otpDeliveryFailure(issued.delivery));
        return true;
      }
      recordOtpSend(issued.delivery.dest || dest);
      addLog(wallet, wallet.patient.fullName, `Verification code sent to ${issued.delivery.maskedDest} (${channel})`);
      persist();
      send(res, 200, {
        ok: true,
        channel: issued.delivery.channel,
        maskedDest: issued.delivery.maskedDest,
        provider: issued.delivery.provider,
        expiresInSec: Math.round(OTP_TTL_MS / 1000),
        ...(issued.delivery.devOtp ? { devOtp: issued.delivery.devOtp } : {}),
        policy: `Enter the 6-digit code sent to your ${issued.delivery.channel === "email" ? "email" : "phone"}. Codes expire in 10 minutes and allow 5 attempts.`,
      });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/verify/confirm") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const channel = String(body.channel || "phone").trim().toLowerCase();
      const code = String(body.code || "").trim();
      if (!["phone", "email"].includes(channel)) {
        send(res, 400, { error: "Channel must be phone or email." });
        return true;
      }
      if (!/^\d{6}$/.test(code)) {
        send(res, 400, { error: "Enter the 6-digit code you received." });
        return true;
      }
      ensureVerification(wallet);
      if (channel === "phone" && wallet.auth.verification.phone.verified) {
        send(res, 409, { error: "Your phone is already verified." });
        return true;
      }
      if (channel === "email" && wallet.auth.verification.email.verified) {
        send(res, 409, { error: "Your email is already verified." });
        return true;
      }
      const purpose = channel === "phone" ? "verify_phone" : "verify_email";
      const key = otpKey("patient", wallet.auth.phone, purpose);
      if (!verificationLockOk(key)) {
        send(res, 429, {
          error: "Too many failed attempts. Request a new code in a few minutes.",
        });
        return true;
      }
      const checked = consumeOtp({
        audience: "patient",
        accountId: wallet.auth.phone,
        purpose,
        code,
      });
      if (!checked.ok) {
        markVerificationLock(key);
        send(res, 401, { error: checked.error });
        return true;
      }
      // The code may have fallen back to the other channel (SMS failed and
      // email was used, or the reverse). Mark where it really went, never the
      // channel the form asked for.
      const actualChannel = String(checked.channel || channel).trim().toLowerCase();
      const channels = patientChannels(wallet);
      const ownDest =
        actualChannel === "email"
          ? normalizeEmail(checked.dest) === channels.email
          : actualChannel === "phone"
            ? normalizePhone(checked.dest) === normalizePhone(channels.phone)
            : false;
      if (ownDest && ["phone", "email"].includes(actualChannel)) {
        wallet.auth.verification[actualChannel] = { verified: true, at: new Date().toISOString() };
        addLog(wallet, wallet.patient.fullName, `Account ${actualChannel} verified`);
      }
      persist();
      send(res, 200, {
        ok: true,
        channel: actualChannel,
        verified: ownDest,
        verification: wallet.auth.verification,
        message: !ownDest
          ? "That code was sent to a contact number or email that is not the one on your profile."
          : actualChannel === "phone"
            ? "Your phone number is now verified."
            : "Your email address is now verified.",
      });
      return true;
    }

    if (method === "POST" && path === "/v1/auth/pin/reset") {
      const body = await readBody(req);
      const ticket = String(body.resetTicket || "").trim();
      const newPin = String(body.newPin || body.pin || "").trim();
      if (!/^\d{6}$/.test(newPin)) {
        send(res, 400, { error: "Choose a new 6-digit PIN." });
        return true;
      }
      if (!store.otps || typeof store.otps !== "object") store.otps = {};
      const entry = store.otps[`reset:${ticket}`];
      if (!entry || entry.purpose !== "reset-ticket") {
        send(res, 401, { error: "Reset session expired. Request a new code." });
        return true;
      }
      if (new Date(entry.expiresAt).getTime() < Date.now()) {
        delete store.otps[`reset:${ticket}`];
        persist();
        send(res, 401, { error: "Reset session expired. Request a new code." });
        return true;
      }
      if (entry.audience === "patient") {
        const wallet = walletByPhone(entry.accountId);
        if (!wallet?.auth) {
          send(res, 404, { error: "Wallet not found." });
          return true;
        }
        wallet.auth.pinHash = await hashPin(newPin, PIN_PEPPER);
        delete wallet.auth.pinResetRequired;
        delete wallet.auth.pinResetRequiredAt;
        delete store.otps[`reset:${ticket}`];
        revokeAllSessions("patient", wallet.auth.phone);
        const session = issuePatientSession(wallet);
        send(res, 200, { ok: true, ...session });
        return true;
      }
      const clinician = store.clinicians?.[entry.accountId];
      if (!clinician) {
        send(res, 404, { error: "Clinician not found." });
        return true;
      }
      clinician.pinHash = await hashPin(newPin, PIN_PEPPER);
      delete clinician.pinResetRequired;
      delete clinician.pinResetRequiredAt;
      delete store.otps[`reset:${ticket}`];
      revokeAllSessions("provider", clinician.username);
      const session = issueProviderSession(clinician);
      send(res, 200, { ok: true, ...session });
      return true;
    }

    if (method === "GET" && path === "/v1/consents") {
      // Report D3: documented collection endpoint; answer with the patient's
      // own grants rather than letting the static fallback serve HTML.
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const consents = (wallet.consents || []).slice().sort((a, b) =>
        String(b.grantedAt).localeCompare(String(a.grantedAt)),
      );
      send(res, 200, { consents });
      return true;
    }

    if (method === "POST" && path === "/v1/consents") {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const body = await readBody(req);
      const now = new Date();
      const days = Number(body.days || 7);
      // Report D1: a consent may only name a provider that really exists, and
      // the patient must say what it opens. Neither default may be invented
      // server-side, or an unnamed "Provider" entry can enter the wallet.
      const scope = String(body.scope || "").trim();
      if (!scope) {
        send(res, 400, { error: "Say what this provider may open (scope is required)." });
        return true;
      }
      const requestedClinicianId = String(body.clinicianId || "").trim();
      let clinician = null;
      if (requestedClinicianId) {
        clinician = findClinicianById(requestedClinicianId);
        if (!clinician || clinician.closedAt) {
          send(res, 404, { error: "No registered clinician has that ID." });
          return true;
        }
      }
      const providerName = String(clinician?.fullName || body.providerName || "").trim();
      if (!providerName) {
        send(res, 400, { error: "Name the provider this access is for." });
        return true;
      }
      const role = String(
        clinician?.role
          ? clinician.role.charAt(0).toUpperCase() + clinician.role.slice(1)
          : body.role || "Doctor",
      ).trim();
      const token = providerName.replaceAll(" ", "").toUpperCase();
      const prefix = (token.slice(0, 4) || "CARE").replace(/[^A-Z0-9]/g, "X");
      const suffix = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
      const grant = {
        id: randomUUID(),
        providerName,
        role,
        status: "active",
        scope,
        grantedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + days * 86400000).toISOString(),
        shareCode: `SH-${prefix}-${suffix}`,
        ...(clinician ? { clinicianId: clinician.id } : {}),
      };
      if (!Array.isArray(wallet.consents)) wallet.consents = [];
      wallet.consents.unshift(grant);
      indexConsent(wallet, grant);
      addLog(wallet, grant.providerName, `Consent granted (${days} days)`);
      persistCritical();
      send(res, 201, grant);
      return true;
    }

    const revoke = path.match(/^\/v1\/consents\/([^/]+)\/revoke$/);
    // Report D4: DELETE on the grant itself is the REST-shaped call the API
    // documents, so it does the same thing as the portal's /revoke call.
    const deleteConsent = method === "DELETE" ? path.match(/^\/v1\/consents\/([^/]+)$/) : null;
    if ((method === "POST" && revoke) || deleteConsent) {
      const grantId = revoke ? revoke[1] : deleteConsent[1];
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const grant = (wallet.consents || []).find((item) => item.id === grantId);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return true;
      }
      grant.status = "revoked";
      addLog(wallet, grant.providerName, "Consent revoked");
      persistCritical();
      send(res, 200, grant);
      return true;
    }

    const renew = path.match(/^\/v1\/consents\/([^/]+)\/renew$/);
    if (method === "POST" && renew) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const grant = (wallet.consents || []).find((item) => item.id === renew[1]);
      if (!grant) {
        send(res, 404, { error: "Consent not found." });
        return true;
      }
      const now = new Date();
      const body3 = await readBody(req);
      const originalMs = new Date(grant.expiresAt).getTime() - new Date(grant.grantedAt).getTime();
      const defaultDays = originalMs > 0 ? Math.round(originalMs / 86400000) : 30;
      const days = Number(body3?.days) > 0 ? Number(body3.days) : defaultDays;
      grant.status = "active";
      grant.grantedAt = now.toISOString();
      grant.expiresAt = new Date(now.getTime() + days * 86400000).toISOString();
      addLog(wallet, grant.providerName, `Consent renewed for ${days} days`);
      persistCritical();
      send(res, 200, grant);
      return true;
    }

    const pharmacyDispense = path.match(/^\/v1\/pharmacy\/([^/]+)\/dispense$/);
    if (method === "POST" && pharmacyDispense) {
      const code = decodeURIComponent(pharmacyDispense[1]).toUpperCase();
      const found = findGrant(code, "Pharmacist");
      if (!found) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return true;
      }
      const { wallet, grant } = found;
      if (grant.clinicianId) {
        const pharm = findClinicianById(grant.clinicianId);
        if (pharm && (pharm.approval?.status || "approved") !== "approved") {
          send(res, 403, { error: "This pharmacy account has not been approved yet." });
          return true;
        }
      }
      const body2 = await readBody(req);
      const targetId = body2?.prescriptionId;
      const prescription = targetId
        ? (wallet.records || []).find((item) => item.id === targetId && item.kind === "prescription")
        : (wallet.records || []).find((item) => item.kind === "prescription");
      if (!prescription) {
        send(res, 404, { error: "No prescription in the wallet." });
        return true;
      }
      const rxStatus = (prescription.details?.Status || prescription.meta?.status || "").toLowerCase();
      if (rxStatus === "stopped" || rxStatus === "removed") {
        send(res, 409, { error: `This prescription has been ${rxStatus} and cannot be dispensed.` });
        return true;
      }
      prescription.details = { ...prescription.details, Status: "Dispensed" };
      prescription.subtitle = `${prescription.subtitle} (dispensed)`;
      addLog(wallet, grant.providerName, `Dispensed ${prescription.title}`);
      persist();
      send(res, 200, { patient: wallet.patient, prescription, grant });
      return true;
    }

    if (method === "GET" && path.startsWith("/v1/pharmacy/")) {
      const code = decodeURIComponent(path.slice("/v1/pharmacy/".length)).toUpperCase();
      const found = findGrant(code, "Pharmacist");
      if (!found) {
        send(res, 403, { error: "Invalid, expired, or outside pharmacy scope." });
        return true;
      }
      const { wallet, grant } = found;
      const prescriptions = (wallet.records || []).filter((item) => item.kind === "prescription");
      const prescription = prescriptions[0] || null;
      addLog(wallet, grant.providerName, "Read prescription");
      persist();
      send(res, 200, { patient: wallet.patient, prescription, prescriptions, grant });
      return true;
    }

    if (method === "GET" && path.startsWith("/v1/lab/")) {
      const code = decodeURIComponent(path.slice("/v1/lab/".length)).toUpperCase();
      const found = findGrant(code, "Laboratory");
      if (!found) {
        for (const wallet of allWallets()) {
          const known = (wallet.consents || []).find(
            (item) => item.shareCode === code && item.role === "Laboratory",
          );
          if (known && known.status !== "active") {
            send(res, 403, { error: "Consent expired. Ask the patient to renew access." });
            return true;
          }
        }
        send(res, 403, { error: "Invalid code or outside laboratory scope." });
        return true;
      }
      const { wallet, grant } = found;
      addLog(wallet, grant.providerName, "Opened lab request");
      persist();
      ensureLabOrders();
      const patientPhone = wallet.auth?.phone || "";
      const pendingOrders = store.labOrders.filter(
        (item) => item.patientPhone === patientPhone && item.status === "pending",
      );
      const request = pendingOrders[0]
        ? { title: pendingOrders[0].test, reason: pendingOrders[0].reason || "" }
        : { title: "Laboratory request", reason: "" };
      send(res, 200, {
        patient: wallet.patient,
        grant,
        request,
        orders: pendingOrders,
      });
      return true;
    }

    if (method === "POST" && path === "/v1/labs") {
      const body = await readBody(req);
      const code = String(body.code || "").trim().toUpperCase();
      const found = findGrant(code, "Laboratory");
      if (!found) {
        send(res, 403, { error: "Consent required before a result can be posted." });
        return true;
      }
      const { wallet, grant } = found;
      if (grant.clinicianId) {
        const lab = findClinicianById(grant.clinicianId);
        if (lab && (lab.approval?.status || "approved") !== "approved") {
          send(res, 403, { error: "This laboratory account has not been approved yet." });
          return true;
        }
      }
      const details = body.details && typeof body.details === "object" ? body.details : {};
      for (const [key, val] of Object.entries(details)) {
        if (typeof val === "object" && val !== null && "value" in val) {
          const num = Number(val.value);
          if (val.value !== "" && val.value != null && (isNaN(num) || num < 0)) {
            send(res, 400, { error: `Lab result "${key}" has an invalid value (must be a non-negative number).` });
            return true;
          }
        }
      }
      const summary = String(body.summary || "").trim() || "Laboratory report uploaded.";
      const event = {
        id: randomUUID(),
        kind: "lab",
        title: String(body.title || "Laboratory report"),
        subtitle: String(body.subtitle || "Posted by laboratory"),
        facility: body.facility || grant.providerName,
        actor: body.actor || grant.providerName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash({ summary, details, actor: grant.providerName }),
        details,
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, `Uploaded ${event.title}`);
      persist();
      send(res, 201, event);
      return true;
    }

    if (method === "POST" && path === "/v1/visits") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const body = await readBody(req);
      const summary = String(body.summary || "").trim();
      const phone = normalizePhone(body.phone || body.patientPhone);
      if (!summary) {
        send(res, 400, { error: "Summary is required." });
        return true;
      }
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before posting a visit note." });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      const event = {
        id: randomUUID(),
        kind: "visit",
        title: walletLanguage(wallet) === "fr" ? "Note de consultation" : "Consultation note",
        subtitle: link?.relationship ? `${link.relationship} clinician` : "Clinician update",
        facility: body.facility || clinician.facility || "Clinic",
        actor: body.actor || clinician.fullName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash(summary),
        details: {
          Source: "Provider portal",
          ClinicianId: clinician.id,
          Clinician: clinician.fullName,
          Specialty: clinician.specialty || "",
          Relationship: link?.relationship || "admin",
        },
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, "Uploaded visit summary");
      persist();
      send(res, 201, event);
      return true;
    }

    if (method === "POST" && path === "/v1/prescriptions") {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can write prescriptions." });
        return true;
      }
      const body = await readBody(req);
      const phone = normalizePhone(body.phone || body.patientPhone);
      const medication = String(body.medication || body.title || "").trim();
      const dose = String(body.dose || body.subtitle || "").trim();
      const duration = String(body.duration || "").trim();
      const instructions = String(body.instructions || body.summary || "").trim();
      if (!phone) {
        send(res, 400, { error: "Patient phone is required." });
        return true;
      }
      if (medication.length < 2) {
        send(res, 400, { error: "Enter the medication name." });
        return true;
      }
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before writing a prescription." });
        return true;
      }
      const wallet = walletByPhone(phone);
      if (!wallet?.patient) {
        send(res, 404, { error: "No patient wallet for that phone." });
        return true;
      }
      const subtitle = [dose, duration].filter(Boolean).join(", ") || "As directed";
      const summary =
        instructions ||
        `${medication}. Take as directed by ${clinician.fullName}. Do not stop without clinical advice.`;
      const event = {
        id: randomUUID(),
        kind: "prescription",
        title: medication,
        subtitle,
        facility: body.facility || clinician.facility || "Clinic",
        actor: body.actor || clinician.fullName,
        date: new Date().toISOString(),
        summary,
        hash: integrityHash({ medication, dose, duration, summary, actor: clinician.fullName }),
        details: {
          Dose: dose || "As directed",
          Duration: duration || "As directed",
          Refill: String(body.refill || "Ask clinician"),
          Status: "Active",
          Source: "Provider portal",
          ClinicianId: clinician.id,
          Clinician: clinician.fullName,
        },
      };
      if (!Array.isArray(wallet.records)) wallet.records = [];
      wallet.records.unshift(event);
      addLog(wallet, event.actor, `Prescribed ${event.title}`);
      persist();
      send(res, 201, { prescription: event, wallet: walletPayload(wallet) });
      return true;
    }

    // A prescription stays editable by the doctor who wrote it: edit the
    // fields, stop the course, or remove a mistake. Each change is logged.
    const prescriptionMatch = path.match(/^\/v1\/prescriptions\/([^/]+)$/);
    const prescriptionStop = path.match(/^\/v1\/prescriptions\/([^/]+)\/stop$/);
    if (
      (prescriptionMatch && (method === "PATCH" || method === "DELETE")) ||
      (method === "POST" && prescriptionStop)
    ) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      if (clinician.role !== "doctor" && clinician.role !== "admin") {
        send(res, 403, { error: "Only doctors can change prescriptions." });
        return true;
      }
      const id = decodeURIComponent(prescriptionStop ? prescriptionStop[1] : prescriptionMatch[1]);
      let wallet = null;
      let record = null;
      for (const candidate of Object.values(store.wallets || {})) {
        const found = (candidate.records || []).find(
          (item) => item.id === id && item.kind === "prescription",
        );
        if (found) {
          wallet = candidate;
          record = found;
          break;
        }
      }
      if (!record) {
        send(res, 404, { error: "Prescription not found." });
        return true;
      }
      const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before changing a prescription." });
        return true;
      }
      const authorId = String(record.details?.ClinicianId || "");
      const authorName = String(record.details?.Clinician || record.actor || "");
      const isAuthor =
        clinician.role === "admin" ||
        (authorId ? authorId === clinician.id : authorName === clinician.fullName);
      if (!isAuthor) {
        send(res, 403, { error: "Only the doctor who wrote this prescription can change it." });
        return true;
      }
      const nowIso = () => new Date().toISOString();
      if (method === "DELETE") {
        wallet.records = (wallet.records || []).filter((item) => item.id !== id);
        addLog(wallet, clinician.fullName || "Clinician", `Deleted prescription ${record.title}`);
        persist();
        send(res, 200, { deleted: true, id });
        return true;
      }
      if (prescriptionStop) {
        record.details = {
          ...(record.details || {}),
          Status: "Stopped",
          StoppedAt: nowIso(),
          StoppedBy: clinician.fullName || "Clinician",
        };
        record.updatedAt = nowIso();
        addLog(wallet, clinician.fullName || "Clinician", `Stopped prescription ${record.title}`);
        persist();
        send(res, 200, { prescription: record });
        return true;
      }
      const body = await readBody(req);
      const medication =
        body.medication !== undefined ? String(body.medication || "").trim() : record.title;
      if (medication.length < 2) {
        send(res, 400, { error: "Enter the medication name." });
        return true;
      }
      const currentDose = record.details?.Dose === "As directed" ? "" : record.details?.Dose || "";
      const currentDuration =
        record.details?.Duration === "As directed" ? "" : record.details?.Duration || "";
      const dose = body.dose !== undefined ? String(body.dose || "").trim() : currentDose;
      const duration =
        body.duration !== undefined ? String(body.duration || "").trim() : currentDuration;
      const instructions =
        body.instructions !== undefined
          ? String(body.instructions || "").trim()
          : record.summary || "";
      record.title = medication;
      record.subtitle = [dose, duration].filter(Boolean).join(", ") || "As directed";
      record.summary =
        instructions ||
        `${medication}. Take as directed by ${authorName || clinician.fullName}. Do not stop without clinical advice.`;
      record.details = {
        ...(record.details || {}),
        Dose: dose || "As directed",
        Duration: duration || "As directed",
        Clinician: authorName || clinician.fullName,
      };
      record.hash = integrityHash({
        medication,
        dose,
        duration,
        summary: record.summary,
        actor: record.details.Clinician,
      });
      record.updatedAt = nowIso();
      addLog(wallet, clinician.fullName || "Clinician", `Updated prescription ${record.title}`);
      persist();
      send(res, 200, { prescription: record });
      return true;
    }

    // Visit notes stay editable and removable by the clinician who wrote them.
    const visitMatch = path.match(/^\/v1\/visits\/([^/]+)$/);
    if (visitMatch && (method === "PATCH" || method === "DELETE")) {
      const clinician = requireClinicianAuth(req, res);
      if (!clinician) return true;
      const id = decodeURIComponent(visitMatch[1]);
      let wallet = null;
      let record = null;
      for (const candidate of Object.values(store.wallets || {})) {
        const found = (candidate.records || []).find(
          (item) => item.id === id && item.kind === "visit",
        );
        if (found) {
          wallet = candidate;
          record = found;
          break;
        }
      }
      if (!record) {
        send(res, 404, { error: "Visit note not found." });
        return true;
      }
      const phone = wallet.auth?.phone || normalizePhone(wallet.patient?.phone);
      const link = activeCareLink(clinician.id, phone);
      if (!link && clinician.role !== "admin") {
        send(res, 403, { error: "Open a care relationship before changing a visit note." });
        return true;
      }
      const authorId = String(record.details?.ClinicianId || "");
      const authorName = String(record.details?.Clinician || record.actor || "");
      const isAuthor =
        clinician.role === "admin" ||
        (authorId ? authorId === clinician.id : authorName === clinician.fullName);
      if (!isAuthor) {
        send(res, 403, { error: "Only the clinician who wrote this note can change it." });
        return true;
      }
      if (method === "DELETE") {
        wallet.records = (wallet.records || []).filter((item) => item.id !== id);
        addLog(wallet, clinician.fullName || "Clinician", "Deleted visit note");
        persist();
        send(res, 200, { deleted: true, id });
        return true;
      }
      const body = await readBody(req);
      const summary = String(body.summary || "").trim();
      if (!summary) {
        send(res, 400, { error: "Summary is required." });
        return true;
      }
      record.summary = summary;
      record.hash = integrityHash(summary);
      record.updatedAt = new Date().toISOString();
      addLog(wallet, clinician.fullName || "Clinician", "Updated visit note");
      persist();
      send(res, 200, { note: record });
      return true;
    }

    if (
      path === "/v1/companion" ||
      path === "/v1/companion/stream" ||
      path === "/v1/companion/thread"
    ) {
      const wallet = requirePatientAuth(req, res);
      if (!wallet) return true;
      const thread = companionThreadFor(wallet);
      if (!thread) {
        send(res, 400, {
          error: "Your wallet has no phone number, so no conversation can be saved.",
          code: "AI_NO_THREAD",
        });
        return true;
      }

      if (method === "GET" && path === "/v1/companion/thread") {
        send(res, 200, {
          engine: AI_STATUS.configured ? "llm" : null,
          configured: AI_STATUS.configured,
          model: AI_STATUS.model,
          messages: thread.messages.map((turn) => ({
            role: turn.role,
            text: turn.text,
            at: turn.at,
            actions: normalizeCompanionActions(turn.actions),
          })),
          updatedAt: thread.updatedAt,
        });
        return true;
      }

      if (method === "DELETE" && path === "/v1/companion/thread") {
        thread.messages = [];
        thread.updatedAt = new Date().toISOString();
        persist();
        send(res, 200, { deleted: true, messages: [] });
        return true;
      }

      if (method !== "POST") {
        send(res, 405, { error: "Method not allowed." });
        return true;
      }

      const streaming = path === "/v1/companion/stream";
      const body = await readBody(req);
      const requestedLanguage = String(body.lang || "").trim().toLowerCase();
      const language =
        requestedLanguage === "fr" || requestedLanguage === "en" ? requestedLanguage : "";
      const prompt = String(body.prompt || body.message || "").trim();
      if (!prompt) {
        send(res, 400, {
          error: "Ask a question so the assistant can answer.",
          code: "AI_EMPTY_PROMPT",
        });
        return true;
      }
      if (prompt.length > AI_MAX_PROMPT_CHARS) {
        send(res, 413, {
          error: `That message is too long. Please keep it under ${AI_MAX_PROMPT_CHARS} characters.`,
          code: "AI_PROMPT_TOO_LONG",
        });
        return true;
      }

      const quota = companionQuota(thread);
      if (quota.remaining <= 0) {
        send(res, 429, {
          error: `You have reached today's limit of ${quota.limit} assistant messages. Please try again tomorrow.`,
          code: "AI_DAILY_LIMIT",
        });
        return true;
      }
      if (quota.costLimitUsd > 0 && quota.costUsd >= quota.costLimitUsd) {
        send(res, 429, {
          error: "You have reached today's assistant usage limit. Please try again tomorrow.",
          code: "AI_DAILY_COST_LIMIT",
        });
        return true;
      }

      // Server thread is the source of truth; a stateless client may pass its own
      // bounded history only until the first turn is persisted.
      const history = thread.messages.length
        ? threadHistoryTurns(thread).slice(-AI_CONFIG.maxHistory)
        : sanitizeHistory(body.messages, AI_CONFIG.maxHistory);
      // The record plus lab orders and reminders, and the actions the agent may
      // take for this patient only (book, remind, refill, search, message).
      const context = {
        ...companionRecordContext(wallet),
        ...careNetwork.companionContextExtras(wallet),
      };
      const actions = careNetwork.companionActions(wallet, { lat: body.lat, lng: body.lng });

      // Reserve the slot up front so a burst cannot slip past the daily cap;
      // released again if the provider call fails.
      thread.usage.day = quota.day;
      thread.usage.count += 1;
      const releaseQuota = () => {
        thread.usage.count = Math.max(0, thread.usage.count - 1);
      };

      if (streaming) {
        const abort = new AbortController();
        const onClose = () => abort.abort();
        req.on("close", onClose);
        let headersSent = false;
        const ensureHeaders = () => {
          if (headersSent) return true;
          headersSent = true;
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
            ...corsHeaders(),
          });
        };
        const writeEvent = (payload) => {
          if (res.writableEnded) return true;
          ensureHeaders();
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };
        try {
          const result = await runCompanionAgent({
            context,
            prompt,
            history,
            actions,
            ...(language ? { language } : {}),
            stream: true,
            signal: abort.signal,
            onDelta: (text) => writeEvent({ delta: text }),
          });
          appendCompanionTurn(thread, "user", prompt);
          appendCompanionTurn(thread, "assistant", result.reply, {
            engine: "llm",
            emergency: result.emergency,
            tools: result.toolsUsed,
            actions: result.actions,
            model: result.model,
          });
          thread.usage.costUsd = Number(thread.usage.costUsd || 0) + Number(result.estimatedCostUsd || 0);
          persist();
          writeEvent({
            done: true,
            engine: "llm",
            language: result.language,
            emergency: result.emergency,
            toolsUsed: result.toolsUsed,
            actions: result.actions,
            model: result.model,
            guardrailCorrected: result.guardrailCorrected,
          });
        } catch (error) {
          releaseQuota();
          const status = error instanceof AiError ? error.status : 502;
          const code = error instanceof AiError ? error.code : "AI_UNAVAILABLE";
          process.stderr.write(`[ai] companion stream failed: ${error?.message || error}\n`);
          if (!headersSent) {
            send(res, status, {
              error:
                error instanceof AiError
                  ? error.message
                  : "The assistant is temporarily unavailable. Please try again.",
              code,
              engine: null,
            });
          } else {
            writeEvent({
              error:
                error instanceof AiError
                  ? error.message
                  : "The assistant is temporarily unavailable. Please try again.",
              code,
            });
          }
        } finally {
          req.off("close", onClose);
          if (headersSent && !res.writableEnded) res.end();
        }
        return true;
      }

      try {
        const result = await runCompanionAgent({
          context,
          prompt,
          history,
          actions,
          ...(language ? { language } : {}),
        });
        appendCompanionTurn(thread, "user", prompt);
        appendCompanionTurn(thread, "assistant", result.reply, {
          engine: "llm",
          emergency: result.emergency,
          tools: result.toolsUsed,
          actions: result.actions,
          model: result.model,
        });
        thread.usage.costUsd = Number(thread.usage.costUsd || 0) + Number(result.estimatedCostUsd || 0);
        persist();
        send(res, 200, {
          reply: result.reply,
          engine: "llm",
          language: result.language,
          emergency: result.emergency,
          toolsUsed: result.toolsUsed,
          actions: result.actions,
          model: result.model,
          guardrailCorrected: result.guardrailCorrected,
        });
      } catch (error) {
        releaseQuota();
        const status = error instanceof AiError ? error.status : 502;
        const code = error instanceof AiError ? error.code : "AI_UNAVAILABLE";
        process.stderr.write(`[ai] companion request failed: ${error?.message || error}\n`);
        send(res, status, {
          error:
            error instanceof AiError
              ? error.message
              : "The assistant is temporarily unavailable. Please try again.",
          code,
          engine: null,
        });
      }
      return true;
    }

    if (method === "GET" && path === "/provider") {
      res.writeHead(302, { Location: "/provider/" });
      res.end();
      return true;
    }

    if (method === "GET" && path.startsWith("/provider/")) {
      if (serveProvider(req, res, path)) return true;
    }

    if (method === "GET" && serveWeb(req, res, path)) {
      return true;
    }
    return false;
  };
}
