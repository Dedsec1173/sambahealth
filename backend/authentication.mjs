'use strict';

import { randomInt } from 'node:crypto';

/**
 * Reduce a provider reason to its machine code ("sender_not_approved"), which is
 * safe to return to an anonymous caller; the full sentence goes to the log.
 */
function smsIssueCode(raw) {
  const text = String(raw || '');
  const leading = text.match(/^\s*([a-z][a-z0-9_]{2,40})\s*:/i);
  if (leading) return leading[1].toLowerCase();
  const labelled = text.match(/"code"\s*:\s*"([a-z][a-z0-9_]{2,40})"/i);
  if (labelled) return labelled[1].toLowerCase();
  if (/country_not_enabled/i.test(text)) return 'country_not_enabled';
  if (/sender/i.test(text) && /approv/i.test(text)) return 'sender_not_approved';
  if (/balance|credit/i.test(text)) return 'insufficient_credit';
  if (/timed out|timeout/i.test(text)) return 'provider_timeout';
  return 'sms_delivery_failed';
}

/**
 * Say what actually went wrong instead of "try again later". A blocked SMS
 * route is an account setting, not a transient fault, so the person (and the
 * operator reading the response) must be able to tell the two apart.
 */
function otpDeliveryError(raw, channel) {
  const detail = String(raw || '');
  if (channel !== 'phone') {
    return 'We could not send the email code right now. Please try again in a moment.';
  }
  if (/country_not_enabled/i.test(detail)) {
    return 'SMS delivery is not enabled for this country on our messaging account, so the code could not be sent.';
  }
  if (/balance|credit|insufficient|no funds/i.test(detail)) {
    return 'The SMS account has no credit left, so the code could not be sent.';
  }
  if (/sender/i.test(detail) && /(approv|regist|invalid|required|forbidden)/i.test(detail)) {
    return 'The SMS sender ID is not approved for this route, so the code could not be sent.';
  }
  if (/timed out|timeout|ETIMEDOUT|ENOTFOUND|ECONNREFUSED/i.test(detail)) {
    return 'The messaging provider did not answer in time. Try again in a moment.';
  }
  return 'We could not send the code right now. Please try again in a moment.';
}

/**
 * Account discovery, OTP verification and session lifecycle (P1-14).
 * All process state (store, session index, metrics, persistence callbacks) is
 * injected, so this module has no import cycle with the HTTP shell.
 */
export function createAuthentication({
  getStore,
  persist,
  persistCritical,
  randomUUID,
  sessionIndex,
  metrics,
  hashOtpCode,
  hashSessionToken,
  newSessionToken,
  touchSession,
  buildLegacySession,
  walletByPhone,
  walletByUsername,
  allWallets,
  findWalletBySambaId,
  send,
  walletPayload,
  clinicianPublic,
  normalizePhone,
  normalizeEmail,
  normalizeUsername,
  patientChannels,
  PIN_PEPPER,
  OTP_TTL_MS,
  MAX_SESSIONS_PER_ACCOUNT,
  PATIENT_SESSION_TTL_MS,
  PROVIDER_SESSION_TTL_MS,
  OTP_SEND_STATE_KEY,
  OTP_RESEND_COOLDOWN_MS,
  OTP_DAILY_SEND_LIMIT,
  VERIFY_FAIL_LOCK_MS,
  NOTIFY_MODE,
  AUTH_OTP_ECHO,
  guardCheckOtpSendRate,
  guardRecordOtpSend,
  guardPruneOtpSendState,
  isOtpSendLocked,
  deliverOtpCodeLive,
  notifyProviderStatus,
  maskDest,
}) {
  function makeOtpCode() {
    return String(randomInt(100000, 1000000));
  }

  function otpKey(audience, accountId, purpose) {
    return `${audience}:${accountId}:${purpose}`;
  }

  // --- OTP send-rate guards (per destination) ------------------------------

  function otpSendState() {
    const store = getStore();
    if (!store[OTP_SEND_STATE_KEY] || typeof store[OTP_SEND_STATE_KEY] !== 'object') {
      store[OTP_SEND_STATE_KEY] = {};
    }
    return store[OTP_SEND_STATE_KEY];
  }

  /**
   * Enforce the per-destination resend cooldown and daily send cap.
   * Returns { ok: true } or { ok: false, retryAfterSec, error }.
   */
  function checkOtpSendRate(dest) {
    pruneOtpSendState();
    return guardCheckOtpSendRate(otpSendState(), dest, {
      cooldownMs: OTP_RESEND_COOLDOWN_MS,
      dailyLimit: OTP_DAILY_SEND_LIMIT,
    });
  }

  function recordOtpSend(dest) {
    guardRecordOtpSend(otpSendState(), dest);
    persist();
  }

  function pruneOtpSendState() {
    guardPruneOtpSendState(otpSendState(), Date.now());
  }

  /** Lock check for repeated failed OTP confirm attempts (verification purposes). */
  function verificationLockOk(otpKeyString) {
    const entry = getStore().otps?.[otpKeyString];
    if (!entry?.lockUntil) return true;
    return !isOtpSendLocked(entry, Date.now());
  }

  function markVerificationLock(otpKeyString) {
    const entry = getStore().otps?.[otpKeyString];
    if (entry && entry.attempts >= 5) {
      entry.lockUntil = new Date(Date.now() + VERIFY_FAIL_LOCK_MS).toISOString();
      persist();
    }
  }

  async function deliverOtp({ channel, dest, purpose, code, audience, emailDest }) {
    const providers = notifyProviderStatus();
    // Live delivery is possible when either provider exists: deliverOtpCode can
    // switch a phone request to email when only email is configured.
    const liveCapable = NOTIFY_MODE === 'live' && Boolean(providers.sms || providers.email);
    if (!liveCapable) {
      // Log mode: previous dev behaviour, preserved exactly.
      process.stdout.write(
        `[AUTH_OTP] audience=${audience} purpose=${purpose} channel=${channel} dest=${dest} code=${code}\n`,
      );
      return {
        channel,
        maskedDest: maskDest(channel, dest),
        delivered: true,
        provider: 'log',
        ...(AUTH_OTP_ECHO ? { devOtp: code } : {}),
      };
    }
    const result = await deliverOtpCodeLive({ channel, dest, purpose, code, emailDest });
    if (!result.ok) {
      process.stderr.write(
        `[AUTH_OTP] delivery FAILED audience=${audience} purpose=${purpose} channel=${result.channel} dest=${result.maskedDest} provider=${result.provider} error=${result.error || 'unknown'}\n`,
      );
      return {
        channel: result.channel,
        dest: result.dest || dest,
        maskedDest: result.maskedDest,
        delivered: false,
        provider: result.provider,
        error: otpDeliveryError(result.error, result.channel),
        code: 'OTP_DELIVERY_FAILED',
        ...(result.smsError
          ? { smsIssue: smsIssueCode(result.smsError), smsProvider: result.smsProvider }
          : {}),
        ...(AUTH_OTP_ECHO ? { devOtp: code } : {}),
      };
    }
    return {
      channel: result.channel,
      dest: result.dest || dest,
      maskedDest: result.maskedDest,
      delivered: true,
      provider: result.provider,
      // Delivered, but not over the channel that was asked for: the caller
      // needs to show why so a broken SMS route is not mistaken for silence.
      // Only the machine code travels — the provider's sentence can name the
      // account's own sender ID and stays in the delivery log.
      ...(result.smsError
        ? {
            smsIssue: smsIssueCode(result.smsError),
            smsProvider: result.smsProvider,
            fallbackFrom: 'phone',
          }
        : {}),
      ...(AUTH_OTP_ECHO ? { devOtp: code } : {}),
    };
  }

  function resolvePatientAccount(identifier) {
    const raw = String(identifier || '').trim();
    if (!raw) return null;
    const email = normalizeEmail(raw);
    if (email.includes('@')) {
      const wallet = allWallets().find(
        (item) => normalizeEmail(item.patient?.email) === email && item.auth?.pinHash,
      );
      if (!wallet?.patient) return null;
      return {
        audience: 'patient',
        accountId: wallet.auth.phone,
        wallet,
        channels: patientChannels(wallet),
      };
    }
    if (/^SH-CM-/i.test(raw) || /^SH-/i.test(raw)) {
      const wallet = findWalletBySambaId(raw.toUpperCase());
      if (!wallet?.auth?.pinHash || !wallet.patient) return null;
      return {
        audience: 'patient',
        accountId: wallet.auth.phone,
        wallet,
        channels: patientChannels(wallet),
      };
    }
    const phone = normalizePhone(raw);
    if (phone.length >= 8 && /^\d+$/.test(raw.replace(/[\s+()-]/g, ''))) {
      const wallet = walletByPhone(phone);
      if (!wallet?.auth?.pinHash || !wallet.patient) return null;
      return {
        audience: 'patient',
        accountId: wallet.auth.phone,
        wallet,
        channels: patientChannels(wallet),
      };
    }
    const username = normalizeUsername(raw);
    if (/^[a-z0-9._-]{3,32}$/.test(username)) {
      const wallet = walletByUsername(username);
      if (!wallet?.patient) return null;
      return {
        audience: 'patient',
        accountId: wallet.auth.phone,
        wallet,
        channels: patientChannels(wallet),
      };
    }
    if (phone.length >= 8) {
      const wallet = walletByPhone(phone);
      if (!wallet?.auth?.pinHash || !wallet.patient) return null;
      return {
        audience: 'patient',
        accountId: wallet.auth.phone,
        wallet,
        channels: patientChannels(wallet),
      };
    }
    return null;
  }

  function resolveProviderAccount(identifier) {
    const raw = String(identifier || '').trim();
    if (!raw) return null;
    const email = normalizeEmail(raw);
    const clinicians = Object.values(getStore().clinicians || {});
    if (email.includes('@')) {
      const clinician = clinicians.find((item) => normalizeEmail(item.email) === email);
      if (!clinician?.pinHash) return null;
      return {
        audience: 'provider',
        accountId: clinician.username,
        clinician,
        channels: {
          emergency: '',
          phone: normalizePhone(clinician.phone),
          email: normalizeEmail(clinician.email || ''),
        },
      };
    }
    const phone = normalizePhone(raw);
    if (phone.length >= 8 && !/^[a-z]/.test(raw.toLowerCase())) {
      const clinician = clinicians.find((item) => normalizePhone(item.phone) === phone);
      if (!clinician?.pinHash) return null;
      return {
        audience: 'provider',
        accountId: clinician.username,
        clinician,
        channels: {
          emergency: '',
          phone: normalizePhone(clinician.phone),
          email: normalizeEmail(clinician.email || ''),
        },
      };
    }
    const username = normalizeUsername(raw);
    const clinician = getStore().clinicians?.[username];
    if (!clinician?.pinHash) return null;
    return {
      audience: 'provider',
      accountId: clinician.username,
      clinician,
      channels: {
        emergency: '',
        phone: normalizePhone(clinician.phone),
        email: normalizeEmail(clinician.email || ''),
      },
    };
  }

  function resolveAccount(identifier, audience) {
    if (audience === 'provider') return resolveProviderAccount(identifier);
    if (audience === 'patient') return resolvePatientAccount(identifier);
    return resolvePatientAccount(identifier) || resolveProviderAccount(identifier);
  }

  function chooseOtpChannel(account, preferred) {
    const want = String(preferred || '').toLowerCase();
    // Patient login codes go to the emergency number first when on file.
    if (account.audience === 'patient' && account.channels.emergency) {
      if (!want || want === 'phone' || want === 'emergency') {
        return { channel: 'phone', dest: account.channels.emergency, via: 'emergency' };
      }
    }
    if (want === 'email' && account.channels.email) {
      return { channel: 'email', dest: account.channels.email };
    }
    if (want === 'phone' && account.channels.phone) {
      return { channel: 'phone', dest: account.channels.phone };
    }
    if (account.channels.emergency) {
      return { channel: 'phone', dest: account.channels.emergency, via: 'emergency' };
    }
    if (account.channels.phone) return { channel: 'phone', dest: account.channels.phone };
    if (account.channels.email) return { channel: 'email', dest: account.channels.email };
    return null;
  }

  async function issueOtp({ audience, accountId, purpose, channel, dest, emailDest }) {
    const store = getStore();
    if (!store.otps || typeof store.otps !== 'object') store.otps = {};
    const code = makeOtpCode();
    const key = otpKey(audience, accountId, purpose);
    const previous = store.otps[key] || null;
    const nowMs = Date.now();
    // A patient can tap Resend while the first code is still on its way, or
    // ask twice quickly. Keep the newest unexpired codes valid side by side so
    // the code that actually arrived first is never rejected.
    const keep = [previous, ...(Array.isArray(previous?.alternates) ? previous.alternates : [])]
      .filter((item) => item?.codeHash && new Date(item.expiresAt).getTime() > nowMs)
      .map((item) => ({
        codeHash: item.codeHash,
        channel: item.channel,
        dest: item.dest,
        expiresAt: item.expiresAt,
      }));
    const entry = {
      codeHash: hashOtpCode(code, PIN_PEPPER),
      channel,
      dest,
      purpose,
      audience,
      accountId,
      attempts: 0,
      expiresAt: new Date(nowMs + OTP_TTL_MS).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
      alternates: keep.slice(-4),
    };
    store.otps[key] = entry;
    persist();
    const delivery = await deliverOtp({ channel, dest, purpose, code, audience, emailDest });
    if (!delivery.delivered) {
      // Do not keep an undeliverable code around: the user never received it.
      // A previously delivered code (if any) stays valid.
      if (previous) store.otps[key] = previous;
      else delete store.otps[key];
      persist();
    } else {
      // A live SMS failure can fall back to email; remember where the code
      // really went so a successful login marks the right channel verified.
      entry.channel = delivery.channel || channel;
      if (delivery.dest) entry.dest = delivery.dest;
      persist();
    }
    return { code, key, delivery };
  }

  function consumeOtp({ audience, accountId, purpose, code }) {
    const store = getStore();
    if (!store.otps || typeof store.otps !== 'object') store.otps = {};
    const key = otpKey(audience, accountId, purpose);
    const entry = store.otps[key];
    if (!entry) return { ok: false, error: 'No active code. Request a new one.' };
    const nowMs = Date.now();
    const live = [entry, ...(Array.isArray(entry.alternates) ? entry.alternates : [])].filter(
      (item) => item?.codeHash && new Date(item.expiresAt).getTime() >= nowMs,
    );
    if (!live.length) {
      delete store.otps[key];
      persist();
      return { ok: false, error: 'That code expired. Request a new one.' };
    }
    entry.attempts = Number(entry.attempts || 0) + 1;
    if (entry.attempts > 5) {
      delete store.otps[key];
      persist();
      return { ok: false, error: 'Too many attempts. Request a new code.' };
    }
    const hash = hashOtpCode(code, PIN_PEPPER);
    const match = live.find((item) => item.codeHash === hash);
    if (!match) {
      persist();
      return { ok: false, error: 'Incorrect code.' };
    }
    const consumed = { channel: match.channel, dest: match.dest };
    delete store.otps[key];
    persist();
    return { ok: true, ...consumed };
  }

  function sessionTtlMs(audience) {
    return audience === 'provider' ? PROVIDER_SESSION_TTL_MS : PATIENT_SESSION_TTL_MS;
  }

  function ensureSessions() {
    const store = getStore();
    if (!Array.isArray(store.sessions)) store.sessions = [];
    return store.sessions;
  }

  function reindexSessions() {
    sessionIndex.clear();
    const now = Date.now();
    for (const session of ensureSessions()) {
      if (!session?.tokenHash || session.revokedAt) continue;
      if (new Date(session.expiresAt).getTime() <= now) continue;
      sessionIndex.set(session.tokenHash, session);
    }
  }

  /**
   * One-time migration from the old plaintext `auth.token` / `clinician.token`
   * fields. We know the old token at boot, so it can be hashed into a real
   * session instead of logging every existing user out. The plaintext field is
   * removed from the store either way.
   */
  function migrateLegacySessions() {
    const store = getStore();
    ensureSessions();
    let changed = false;
    const now = Date.now();
    const seen = new Set(store.sessions.map((session) => session.tokenHash));

    const adopt = (legacyToken, audience, accountId) => {
      const token = String(legacyToken || '');
      if (!token) return false;
      const tokenHash = hashSessionToken(token);
      if (!seen.has(tokenHash)) {
        seen.add(tokenHash);
        store.sessions.push(
          buildLegacySession({ tokenHash, audience, accountId, now, ttlMs: sessionTtlMs(audience) }),
        );
      }
      return true;
    };

    for (const wallet of Object.values(store.wallets || {})) {
      if (wallet?.auth?.token && adopt(wallet.auth.token, 'patient', wallet.auth.phone)) {
        delete wallet.auth.token;
        changed = true;
      }
    }
    for (const clinician of Object.values(store.clinicians || {})) {
      if (clinician?.token && adopt(clinician.token, 'provider', clinician.username)) {
        delete clinician.token;
        changed = true;
      }
    }

    reindexSessions();
    if (changed) persistCritical();
  }

  function createSession(audience, accountId) {
    const store = getStore();
    ensureSessions();
    const now = Date.now();
    const active = store.sessions
      .filter(
        (session) =>
          session.audience === audience &&
          session.accountId === accountId &&
          !session.revokedAt &&
          new Date(session.expiresAt).getTime() > now,
      )
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

    while (active.length >= MAX_SESSIONS_PER_ACCOUNT) {
      const oldest = active.shift();
      oldest.revokedAt = new Date(now).toISOString();
      sessionIndex.delete(oldest.tokenHash);
      metrics.sessionsRevoked += 1;
    }

    const token = newSessionToken();
    const session = {
      id: randomUUID(),
      audience,
      accountId,
      tokenHash: hashSessionToken(token),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + sessionTtlMs(audience)).toISOString(),
      lastUsedAt: new Date(now).toISOString(),
      revokedAt: null,
    };
    store.sessions.push(session);
    sessionIndex.set(session.tokenHash, session);
    metrics.sessionsIssued += 1;
    persistCritical();
    return { token, expiresAt: session.expiresAt };
  }

  function sessionForToken(token, audience) {
    if (!token) return null;
    const store = getStore();
    const tokenHash = hashSessionToken(token);
    let session = sessionIndex.get(tokenHash);
    if (!session) {
      ensureSessions();
      session = store.sessions.find((item) => item.tokenHash === tokenHash) || null;
      if (!session) return null;
      sessionIndex.set(tokenHash, session);
    }
    if (session.audience !== audience || session.revokedAt) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      session.revokedAt = new Date().toISOString();
      sessionIndex.delete(tokenHash);
      persist();
      return null;
    }
    touchSession(session, Date.now(), persistCritical);
    return session;
  }

  function revokeSessionToken(token) {
    if (!token) return 0;
    const store = getStore();
    const tokenHash = hashSessionToken(token);
    ensureSessions();
    const session = store.sessions.find((item) => item.tokenHash === tokenHash);
    if (!session || session.revokedAt) return 0;
    session.revokedAt = new Date().toISOString();
    sessionIndex.delete(tokenHash);
    metrics.sessionsRevoked += 1;
    persistCritical();
    return 1;
  }

  function revokeAllSessions(audience, accountId) {
    const store = getStore();
    ensureSessions();
    let revoked = 0;
    for (const session of store.sessions) {
      if (
        session.audience !== audience ||
        session.accountId !== accountId ||
        session.revokedAt
      ) {
        continue;
      }
      session.revokedAt = new Date().toISOString();
      sessionIndex.delete(session.tokenHash);
      revoked += 1;
    }
    if (revoked) {
      metrics.sessionsRevoked += revoked;
      persistCritical();
    }
    return revoked;
  }

  function pruneSessions() {
    const store = getStore();
    ensureSessions();
    const cutoff = Date.now() - 7 * 86400000;
    const before = store.sessions.length;
    store.sessions = store.sessions.filter((session) => {
      const expires = new Date(session.expiresAt).getTime();
      if (Number.isFinite(expires) && expires > cutoff) return true;
      const revoked = new Date(session.revokedAt || 0).getTime();
      return Number.isFinite(revoked) && revoked > cutoff;
    });
    reindexSessions();
    if (store.sessions.length !== before) persist();
  }

  function issuePatientSession(wallet) {
    // Retention uses real patient activity, not a clinical timestamp. A successful
    // sign-in is the activity signal; createSession's critical flush persists it.
    wallet.lastActivityAt = new Date().toISOString();
    const session = createSession('patient', wallet.auth.phone);
    return {
      token: session.token,
      sessionExpiresAt: session.expiresAt,
      patient: wallet.patient,
      ...walletPayload(wallet),
    };
  }

  function issueProviderSession(clinician) {
    const session = createSession('provider', clinician.username);
    return {
      token: session.token,
      sessionExpiresAt: session.expiresAt,
      name: clinician.fullName,
      role: clinician.role,
      facility: clinician.facility,
      profile: clinicianPublic(clinician),
    };
  }

  function bearerToken(req) {
    const header = String(req.headers.authorization || '');
    const match = header.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : '';
  }

  function walletByToken(token) {
    const session = sessionForToken(token, 'patient');
    if (!session) return null;
    return getStore().wallets[session.accountId] || null;
  }

  function clinicianByToken(token) {
    const session = sessionForToken(token, 'provider');
    if (!session) return null;
    const clinician = getStore().clinicians[session.accountId] || null;
    if (!clinician || clinician.closedAt) return null;
    // A rejected account can no longer act, but a pending lab or pharmacy may
    // sign in and prepare its profile until an administrator decides.
    const status = String(clinician.approval?.status || clinician.status || 'approved').toLowerCase();
    return status === 'rejected' ? null : clinician;
  }

  function requirePatientAuth(req, res) {
    const token = bearerToken(req);
    const wallet = walletByToken(token);
    if (!wallet) {
      send(res, 401, { error: 'Sign in required.' });
      return null;
    }
    return wallet;
  }

  function requireClinicianAuth(req, res) {
    const token = bearerToken(req);
    const clinician = clinicianByToken(token);
    if (!clinician) {
      send(res, 401, { error: 'Clinician sign in required.' });
      return null;
    }
    return clinician;
  }

  function requireAdmin(req, res) {
    const clinician = requireClinicianAuth(req, res);
    if (!clinician) return null;
    if (clinician.role !== 'admin') {
      send(res, 403, { error: 'Administrator access only.' });
      return null;
    }
    return clinician;
  }

  return {
    bearerToken,
    checkOtpSendRate,
    chooseOtpChannel,
    clinicianByToken,
    consumeOtp,
    createSession,
    ensureSessions,
    issueOtp,
    issuePatientSession,
    issueProviderSession,
    markVerificationLock,
    migrateLegacySessions,
    otpKey,
    pruneSessions,
    recordOtpSend,
    reindexSessions,
    requireAdmin,
    requireClinicianAuth,
    requirePatientAuth,
    resolveAccount,
    resolvePatientAccount,
    revokeAllSessions,
    revokeSessionToken,
    sessionForToken,
    verificationLockOk,
    walletByToken,
  };
}
