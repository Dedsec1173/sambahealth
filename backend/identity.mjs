'use strict';

export function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  // Drop Cameroon country code when the user typed +237 into the phone field.
  if (digits.startsWith('237') && digits.length >= 11) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0') && digits.length === 10) {
    digits = digits.slice(1);
  }
  return digits;
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

export function pickText(value, fallback = '') {
  if (value == null) return String(fallback ?? '');
  const text = String(value);
  return text.length ? text : String(fallback ?? '');
}

export function splitList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value || '')
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function maskDest(channel, dest) {
  const value = String(dest || '');
  if (channel === 'email') {
    const [user, domain] = value.split('@');
    if (!domain) return '***';
    const safeUser =
      user.length <= 2 ? `${user[0] || '*'}*` : `${user.slice(0, 2)}***`;
    return `${safeUser}@${domain}`;
  }
  if (value.length < 4) return '***';
  return `***${value.slice(-4)}`;
}

export function patientChannels(wallet) {
  const emergency = normalizePhone(wallet?.patient?.emergencyContactPhone);
  return {
    emergency: emergency.length >= 8 ? emergency : '',
    phone: wallet?.auth?.phone || normalizePhone(wallet?.patient?.phone),
    email: normalizeEmail(wallet?.patient?.email || ''),
  };
}

export function emptyVerification() {
  return {
    phone: { verified: false, at: null },
    email: { verified: false, at: null },
  };
}

/** Ensure the verification block exists on a wallet (idempotent). */
export function ensureVerification(wallet) {
  if (!wallet.auth) wallet.auth = {};
  const current = wallet.auth.verification;
  wallet.auth.verification = {
    phone: {
      verified: Boolean(current?.phone?.verified),
      at: current?.phone?.at || null,
    },
    email: {
      verified: Boolean(current?.email?.verified),
      at: current?.email?.at || null,
    },
  };
  return wallet.auth.verification;
}

/** Ensure the verification block exists on a clinician (idempotent). */
export function ensureClinicianVerification(clinician) {
  const current = clinician.verification;
  clinician.verification = {
    phone: {
      verified: Boolean(current?.phone?.verified),
      at: current?.phone?.at || null,
    },
    email: {
      verified: Boolean(current?.email?.verified),
      at: current?.email?.at || null,
    },
  };
  return clinician.verification;
}

export function newSambaId() {
  const stamp = Date.now().toString().slice(-6);
  return `SH-CM-${new Date().getFullYear()}-${stamp}`;
}

export function ageFromBirthDate(birthDate) {
  const raw = String(birthDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const born = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const month = now.getUTCMonth() - born.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export function formatVitalValue(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
}

export function normalizePatientRecord(patient) {
  if (!patient || typeof patient !== 'object') return patient;
  const next = { ...patient };
  if (next.heightCm != null && next.heightCm !== '') {
    const height = Number(next.heightCm);
    next.heightCm = Number.isFinite(height) ? height : null;
  } else {
    next.heightCm = next.heightCm ?? null;
  }
  if (next.weightKg != null && next.weightKg !== '') {
    const weight = Number(next.weightKg);
    next.weightKg = Number.isFinite(weight) ? weight : null;
  } else {
    next.weightKg = next.weightKg ?? null;
  }
  if (!next.certifications || typeof next.certifications !== 'object') {
    next.certifications = {};
  }
  return next;
}
