function apiBase() {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  // VITE_PROXY_API makes the dev server proxy `/v1`, so stay same-origin.
  if (import.meta.env.VITE_PROXY_API) return "";
  if (typeof window === "undefined") return "http://localhost:8080";
  const { protocol, hostname, port } = window.location;
  // Vite provider dev server (5173) talks to the local API on 8080.
  // When the portal is served by the Samba Node server (Railway or
  // `node backend/server.mjs`), use same-origin so /provider and /v1 match.
  if ((hostname === "localhost" || hostname === "127.0.0.1") && port === "5173") {
    return `${protocol}//${hostname}:8080`;
  }
  if (port && port !== "80" && port !== "443") {
    return `${protocol}//${hostname}:${port}`;
  }
  return `${protocol}//${hostname}`;
}

const API_URL = apiBase();
let authToken = "";

export function setApiToken(token: string) {
  authToken = token?.trim() || "";
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error || "Request failed");
  }
  return body;
}

/** Authenticated binary download (lab report PDFs). */
async function requestBlob(path: string): Promise<Blob> {
  const response = await fetch(`${API_URL}${path}`, {
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || "Download failed");
  }
  return response.blob();
}

/** Same transport as `request`, but with an explicit response type (WS-4). */
async function requestTyped<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)) as T;
}

export type ClinicianProfile = {
  id: string;
  username: string;
  fullName: string;
  title: string;
  role: string;
  specialty: string;
  licenseNumber: string;
  facility: string;
  city: string;
  phone: string;
  email: string;
  yearsExperience: number;
  languages: string[];
  bio: string;
  photoUrl?: string;
  verification?: VerificationBlock;
  approval?: { status: "pending" | "approved" | "rejected" | string; requestedAt?: string; note?: string };
  createdAt?: string | null;
  closedAt?: string | null;
};

export type VitalsCertification = {
  clinicianId: string;
  clinicianName: string;
  facility: string;
  certifiedAt: string;
  value: string;
};

export type CarePatient = {
  linkId: string;
  relationship: string;
  linkedAt: string;
  shareCode: string;
  notes?: string;
  patientPhone: string;
  sambaId: string;
  fullName: string;
  username?: string;
  phone: string;
  email?: string;
  birthDate?: string;
  age?: number | null;
  city: string;
  bloodType: string;
  sex?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  allergies?: string[];
  conditions?: string[];
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  photoUrl?: string;
  certifications?: Record<string, VitalsCertification>;
};

export type VerificationChannel = { verified: boolean; at: string | null };
export type VerificationBlock = {
  phone: VerificationChannel;
  email: VerificationChannel;
};

export const api = {
  providerRegister: (payload: Record<string, unknown>) =>
    request("/v1/auth/provider/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  providerLogin: (username: string, pin: string) =>
    request("/v1/auth/provider", {
      method: "POST",
      body: JSON.stringify({ username, pin }),
    }),
  logout: () =>
    request("/v1/auth/logout", {
      method: "POST",
      body: "{}",
    }),
  me: () => request("/v1/provider/me"),
  requestVerification: (channel: "phone" | "email") =>
    request("/v1/provider/verify/request", {
      method: "POST",
      body: JSON.stringify({ channel }),
    }),
  confirmVerification: (channel: "phone" | "email", code: string) =>
    request("/v1/provider/verify/confirm", {
      method: "POST",
      body: JSON.stringify({ channel, code }),
    }),
  updateProfile: (payload: Record<string, unknown>) =>
    request("/v1/provider/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  myPatients: () =>
    requestTyped<{ patients: CarePatient[]; clinician: ClinicianProfile }>("/v1/care/patients"),
  linkPatient: (payload: {
    patientPhone: string;
    shareCode: string;
    relationship: string;
    notes?: string;
  }) =>
    request("/v1/care/link", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  endCareLink: (linkId: string) =>
    request(`/v1/care/link/${encodeURIComponent(linkId)}/end`, {
      method: "POST",
      body: "{}",
    }),
  patientByPhone: (phone: string) =>
    requestTyped<PatientChart>(`/v1/provider/patient?phone=${encodeURIComponent(phone)}`),
  certifyVitals: (payload: {
    patientPhone: string;
    bloodType?: string;
    heightCm?: number | string;
    weightKg?: number | string;
  }) =>
    request("/v1/care/certify", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  pharmacy: (code: string) => request(`/v1/pharmacy/${encodeURIComponent(code)}`),
  dispense: (code: string) =>
    request(`/v1/pharmacy/${encodeURIComponent(code)}/dispense`, {
      method: "POST",
      body: "{}",
    }),
  providerRefills: (status = "pending") =>
    request(`/v1/provider/refills?status=${encodeURIComponent(status)}`),
  fulfillRefill: (id: string) =>
    request(`/v1/provider/refills/${encodeURIComponent(id)}/fulfill`, {
      method: "POST",
      body: "{}",
    }),
  declineRefill: (id: string, reason = "") =>
    request(`/v1/provider/refills/${encodeURIComponent(id)}/decline`, {
      method: "POST",
      body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
    }),
  lab: (code: string) => request(`/v1/lab/${encodeURIComponent(code)}`),
  addLab: (payload: {
    code: string;
    title: string;
    subtitle?: string;
    summary: string;
    facility?: string;
    actor?: string;
    details?: Record<string, string>;
  }) =>
    request("/v1/labs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  addVisit: (summary: string, actor: string, facility: string, phone: string) =>
    request("/v1/visits", {
      method: "POST",
      body: JSON.stringify({ summary, actor, facility, phone }),
    }),
  updateVisit: (id: string, summary: string) =>
    request(`/v1/visits/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ summary }),
    }),
  deleteVisit: (id: string) =>
    request(`/v1/visits/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addPrescription: (payload: {
    phone: string;
    medication: string;
    dose?: string;
    duration?: string;
    instructions?: string;
    facility?: string;
    actor?: string;
  }) =>
    request("/v1/prescriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePrescription: (
    id: string,
    payload: { medication?: string; dose?: string; duration?: string; instructions?: string },
  ) =>
    request(`/v1/prescriptions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  stopPrescription: (id: string) =>
    request(`/v1/prescriptions/${encodeURIComponent(id)}/stop`, {
      method: "POST",
      body: "{}",
    }),
  deletePrescription: (id: string) =>
    request(`/v1/prescriptions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  messageThreads: () => request("/v1/messages/threads"),
  messageThread: (threadId: string) =>
    request(`/v1/messages/threads/${encodeURIComponent(threadId)}`),
  sendMessage: (payload: {
    body: string;
    threadId?: string;
    patientPhone?: string;
    clinicianId?: string;
  }) =>
    request("/v1/messages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  surveyTemplates: () => request("/v1/surveys/templates"),
  sendSurvey: (payload: {
    formId: string;
    threadId?: string;
    patientPhone?: string;
    note?: string;
  }) =>
    request("/v1/messages/surveys", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitSurvey: (surveyMessageId: string, answers: Record<string, unknown>) =>
    request(`/v1/messages/surveys/${encodeURIComponent(surveyMessageId)}/submit`, {
      method: "POST",
      body: JSON.stringify({ answers }),
    }),
  negotiateAppointment: (
    appointmentId: string,
    payload: { action: "propose" | "confirm" | "decline"; when?: string; note?: string },
  ) =>
    request(`/v1/appointments/${encodeURIComponent(appointmentId)}/negotiate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminClinicians: (status = "pending", q = "") =>
    requestTyped<{ clinicians: ClinicianProfile[] }>(
      `/v1/admin/clinicians?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`,
    ),
  adminCloseClinician: (id: string, reason = "") =>
    requestTyped<{ clinician: ClinicianProfile }>(
      `/v1/admin/clinicians/${encodeURIComponent(id)}/close`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),
  closeOwnAccount: (pin: string, reason = "") =>
    requestTyped<{ closed: boolean }>("/v1/provider/account/close", {
      method: "POST",
      body: JSON.stringify({ confirm: "CLOSE", pin, reason }),
    }),
  adminDecideClinician: (id: string, decision: "approve" | "reject", note = "") =>
    requestTyped<{ clinician: ClinicianProfile }>(
      `/v1/admin/clinicians/${encodeURIComponent(id)}/${decision}`,
      { method: "POST", body: JSON.stringify({ note }) },
    ),
  providerOverview: () => requestTyped<{ overview: ProviderOverview }>("/v1/provider/overview"),
  providerAppointments: (status = "") =>
    requestTyped<{ appointments: DoctorAppointment[]; availability: DoctorAvailability }>(
      `/v1/provider/appointments${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  providerAvailability: () =>
    requestTyped<{ availability: DoctorAvailability; timezone: string }>("/v1/provider/availability"),
  saveProviderAvailability: (availability: DoctorAvailability) =>
    requestTyped<{ availability: DoctorAvailability; timezone: string; message: string }>(
      "/v1/provider/availability",
      { method: "PUT", body: JSON.stringify(availability) },
    ),
  providerReminderSettings: () =>
    requestTyped<{ settings: DoctorReminderSettings; stages: string[] }>(
      "/v1/provider/reminder-settings",
    ),
  saveProviderReminderSettings: (reminderLeads: string[]) =>
    requestTyped<{ settings: DoctorReminderSettings; stages: string[]; message: string }>(
      "/v1/provider/reminder-settings",
      { method: "PUT", body: JSON.stringify({ reminderLeads }) },
    ),
  ops: () => requestTyped<OpsSnapshot>("/v1/admin/ops"),
  clinicFinance: () => requestTyped<ClinicFinanceSnapshot>("/v1/provider/finance"),
  addLedgerEntry: (payload: {
    date: string;
    type: string;
    category: string;
    description: string;
    method?: string;
    counterparty?: string;
    income?: number;
    expense?: number;
  }) =>
    requestTyped<{ entry: ClinicLedgerEntry }>("/v1/provider/finance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteLedgerEntry: (id: string) =>
    request(`/v1/provider/finance/${encodeURIComponent(id)}`, { method: "DELETE" }),
  importLedger: (rows: Record<string, unknown>[]) =>
    requestTyped<{ imported: number; entries: ClinicLedgerEntry[] }>("/v1/provider/finance/import", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),

  // --- doctor workspace: consent + access ---------------------------------
  providerAccess: () =>
    requestTyped<{ generatedAt: string; access: AccessEntry[] }>("/v1/provider/access"),
  remindAccess: (linkId: string) =>
    requestTyped<{
      remindedAt: string;
      delivered: ReminderDelivery[];
      message: { id: string; body: string; createdAt: string };
    }>(`/v1/provider/access/${encodeURIComponent(linkId)}/remind`, {
      method: "POST",
      body: "{}",
    }),

  // --- doctor workspace: laboratories -------------------------------------
  providerLabs: (phone = "") =>
    requestTyped<{ generatedAt: string; labs: ProviderLab[] }>(
      `/v1/provider/labs${phone ? `?phone=${encodeURIComponent(phone)}` : ""}`,
    ),
  providerLabOrders: (status = "") =>
    requestTyped<{ orders: LabOrder[] }>(
      `/v1/provider/lab-orders${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  orderLab: (payload: {
    patientPhone: string;
    test: string;
    reason?: string;
    priority?: "routine" | "urgent";
  }) =>
    requestTyped<{ order: LabOrder }>("/v1/provider/lab-orders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  downloadLabReport: (id: string) => requestBlob(`/v1/lab-reports/${encodeURIComponent(id)}`),

  // --- laboratory workspace -------------------------------------------------
  labWorkspaceProfile: () =>
    requestTyped<{ profile: LabProfile; name: string; catalog: LabCatalogExam[] }>(
      "/v1/lab-workspace/profile",
    ),
  saveLabWorkspaceProfile: (profile: Partial<LabProfile>) =>
    requestTyped<{ profile: LabProfile }>("/v1/lab-workspace/profile", {
      method: "PUT",
      body: JSON.stringify(profile),
    }),
  labQueue: (status = "active") =>
    requestTyped<{ bookings: LabQueueBooking[] }>(
      `/v1/lab-workspace/bookings${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  labBookingAction: (
    id: string,
    action: "confirm" | "decline" | "sample" | "result",
    body: Record<string, unknown> = {},
  ) => {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem("samba.provider.locale") : "";
    const lang = stored === "fr" || stored === "en"
      ? stored
      : (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en");
    return requestTyped<{ booking: LabQueueBooking }>(
      `/v1/lab-workspace/bookings/${encodeURIComponent(id)}/${action}?lang=${lang}`,
      { method: "POST", body: JSON.stringify(body) },
    );
  },

  // --- pharmacy profile and stock ------------------------------------------
  pharmacyProfile: () =>
    requestTyped<{ profile: PharmacyProfile; name: string }>("/v1/pharmacist/profile"),
  savePharmacyProfile: (profile: Partial<PharmacyProfile>) =>
    requestTyped<{ profile: PharmacyProfile }>("/v1/pharmacist/profile", {
      method: "PUT",
      body: JSON.stringify(profile),
    }),

  closeLabOrder: (
    id: string,
    status: "completed" | "cancelled",
    result?: LabResultInput,
  ) =>
    requestTyped<{ order: LabOrder; record?: ClinicalRecord }>(
      `/v1/provider/lab-orders/${encodeURIComponent(id)}/close`,
      { method: "POST", body: JSON.stringify({ status, ...(result || {}) }) },
    ),

  // --- doctor workspace: referrals ----------------------------------------
  colleagues: () => requestTyped<{ colleagues: Colleague[] }>("/v1/provider/colleagues"),
  providerReferrals: () =>
    requestTyped<{ generatedAt: string; incoming: Referral[]; outgoing: Referral[] }>(
      "/v1/provider/referrals",
    ),
  createReferral: (payload: {
    patientPhone: string;
    toClinicianId?: string;
    toUsername?: string;
    reason: string;
    urgency?: ReferralUrgency;
    specialty?: string;
    note?: string;
  }) =>
    requestTyped<{ referral: Referral }>("/v1/provider/referrals", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  respondReferral: (id: string, action: "accept" | "decline", note = "") =>
    requestTyped<{ referral: Referral }>(
      `/v1/provider/referrals/${encodeURIComponent(id)}/respond`,
      { method: "POST", body: JSON.stringify({ action, note }) },
    ),
  withdrawReferral: (id: string) =>
    requestTyped<{ referral: Referral }>(
      `/v1/provider/referrals/${encodeURIComponent(id)}/withdraw`,
      { method: "POST", body: "{}" },
    ),
  closeReferral: (id: string) =>
    requestTyped<{ referral: Referral }>(
      `/v1/provider/referrals/${encodeURIComponent(id)}/close`,
      { method: "POST", body: "{}" },
    ),
};

export type SurveyOption = {
  id: string;
  label: string;
  labelFr?: string;
};

export type SurveyQuestion = {
  id: string;
  type: "text" | "single" | "multi" | "scale";
  label: string;
  labelFr?: string;
  required?: boolean;
  min?: number | null;
  max?: number | null;
  options?: SurveyOption[] | null;
};

export type SurveyTemplate = {
  id: string;
  title: string;
  titleFr?: string;
  description: string;
  descriptionFr?: string;
  questions: SurveyQuestion[];
};

export type ThreadMessage = {
  id: string;
  sender: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
  kind?: string;
  meta?: {
    appointmentId?: string;
    action?: string;
    when?: string | null;
    formId?: string;
    formTitle?: string;
    formTitleFr?: string;
    description?: string;
    descriptionFr?: string;
    questions?: SurveyQuestion[];
    status?: string;
    answers?: Record<string, unknown> | null;
    note?: string | null;
    submittedAt?: string | null;
    surveyMessageId?: string;
    type?: string;
    shareCode?: string;
    consentId?: string;
  } | null;
};

export type Negotiation = {
  id: string;
  patientPhone: string;
  patientName: string;
  clinicianId: string;
  clinician: string;
  when: string;
  reason: string;
  status: string;
  threadId?: string;
};

export type MessageThread = {
  id: string;
  clinicianId: string;
  patientPhone: string;
  patientName: string;
  patientSambaId?: string;
  patientPhotoUrl?: string;
  clinicianName: string;
  clinicianPhotoUrl?: string;
  clinicianSpecialty: string;
  clinicianFacility: string;
  unreadCount: number;
  lastMessage?: ThreadMessage | null;
  updatedAt?: string | null;
};

// --- WS-4 doctor workspace -------------------------------------------------

export type AvailabilityWindow = { day: number; start: string; end: string };

export type TimeOffBlock = { from: string; to: string; reason: string };

export type DoctorAvailability = {
  slotMinutes: number;
  weekly: AvailabilityWindow[];
  timeOff: TimeOffBlock[];
};

export type AppointmentStatus = "negotiating" | "approved" | "declined" | "cancelled" | string;

export type DoctorReminderSettings = {
  reminderLeads: string[];
};

export type DoctorAppointment = {
  id: string;
  when: string;
  whenLabel?: string;
  dayKey?: string;
  patientName: string;
  patientPhone: string;
  patientSambaId?: string;
  reason: string;
  status: AppointmentStatus;
  threadId?: string;
  facility?: string;
  clinicianId?: string;
  clinician?: string;
  specialty?: string;
  bookedAt?: string;
  decidedAt?: string | null;
  proposalNote?: string;
  proposedBy?: string;
};

export type ProviderOverview = {
  generatedAt: string;
  timezone: string;
  doctor: {
    id: string;
    fullName: string;
    title: string;
    specialty: string;
    facility: string;
    photoUrl: string;
  };
  counts: {
    linkedPatients: number;
    todayAppointments: number;
    pendingRequests: number;
    pendingRefills: number;
    unreadMessages: number;
  };
  today: DoctorAppointment[];
  pendingRequests: DoctorAppointment[];
  recentThreads: {
    id: string;
    patientName: string;
    patientPhone: string;
    unreadCount: number;
    updatedAt: string;
    lastMessage: string;
  }[];
};

/** One hashed clinical event from the patient's wallet (visit, prescription, lab…). */
export type ClinicalRecord = {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  facility: string;
  actor: string;
  date: string;
  summary: string;
  hash: string;
  details?: Record<string, string>;
};

export type PatientProfile = {
  sambaId: string;
  fullName: string;
  phone: string;
  email?: string;
  birthDate?: string;
  city?: string;
  bloodType?: string;
  sex?: string;
  allergies?: string[];
  conditions?: string[];
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  photoUrl?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  certifications?: Record<string, VitalsCertification>;
};

/** Everything GET /v1/provider/patient returns for a consented patient. */
export type PatientChart = {
  patient: PatientProfile;
  records: ClinicalRecord[];
  appointment?: DoctorAppointment | null;
  logs?: { id: string; actor: string; action: string; at: string }[];
  careLink?: CarePatient | null;
};

export type OpsConsent = {
  id: string;
  patientName?: string;
  patientSambaId?: string;
  providerName: string;
  role: string;
  status: string;
  scope: string;
  expiresAt: string;
  shareCode: string;
};

export type OpsLog = {
  id: string;
  patientName?: string;
  actor: string;
  action: string;
  at: string;
  pending?: boolean;
};

export type OpsLedgerEntry = {
  id: string;
  patientName?: string;
  kind: string;
  date: string;
  actor: string;
  hash: string;
};

/** One care link with the patient's own consent state behind it. */
export type AccessEntry = {
  linkId: string;
  patientPhone: string;
  patientName: string;
  patientSambaId: string;
  relationship: string;
  linkedAt: string;
  shareCode: string;
  live: boolean;
  expiringSoon: boolean;
  daysLeft: number | null;
  lastReminderAt: string;
  consent: {
    id: string;
    scope: string;
    status: string;
    grantedAt: string;
    expiresAt: string;
  } | null;
  recentLogs: { action: string; at: string }[];
};

/**
 * One channel's attempt in a renewal reminder receipt. The destination is
 * masked server-side; the doctor never sees the full phone or email.
 */
export type ReminderDelivery = {
  channel: "sms" | "email" | string;
  provider: string;
  maskedDest: string;
  ok: boolean;
  error: string;
};

/** A lab result that already sits in a consented patient's wallet. */
export type ProviderLab = ClinicalRecord & {
  /** Set when the laboratory attached a PDF report. */
  reportId?: string | null;
  patientPhone: string;
  patientName: string;
  patientSambaId: string;
};

export type LabPriority = "routine" | "urgent";
export type LabOrderStatus = "pending" | "completed" | "cancelled";

/** A test the doctor ordered — the other half of the laboratory loop. */
export type LabOrder = {
  id: string;
  clinicianId: string;
  clinicianName: string;
  facility: string;
  patientPhone: string;
  patientName: string;
  patientSambaId: string;
  test: string;
  reason: string;
  priority: LabPriority;
  status: LabOrderStatus;
  createdAt: string;
  closedAt: string | null;
  closedBy: string | null;
  /** Catalog exam codes found in the order text (NFS, glycémie…). */
  exams?: string[];
  resultRecordId?: string | null;
  resultLab?: string;
  /** Clinician who typed the result, when no laboratory sent it. */
  resultRecordedBy?: string;
  // Result captured on completion.
  resultSummary?: string;
  /** Where the patient booked the sample, and how far the lab has got. */
  labBooking?: {
    id: string;
    labName: string;
    when: string;
    status: LabBookingStatus;
    reportId: string | null;
  } | null;
};

export type LabResultValue = {
  name: string;
  value: string;
  unit?: string;
  range?: string;
  flag?: string;
};

export type LabResultInput = {
  summary?: string;
  values?: LabResultValue[];
  attachment?: { name: string; dataUrl: string } | null;
};

export type LabBookingStatus =
  | "requested"
  | "confirmed"
  | "sample_received"
  | "completed"
  | "declined"
  | "cancelled";

export type LabCatalogExam = {
  code: string;
  name: string;
  nameFr: string;
  sample: string;
  fasting: boolean;
};

export type LabExamOffer = { code: string; price: number | null; turnaroundHours: number | null };

export type LabHours = { open: string; close: string; days: number[] };

export type LabProfile = {
  lat: number | null;
  lng: number | null;
  address: string;
  city: string;
  phone: string;
  hours: LabHours;
  exams: LabExamOffer[];
  homeCollection: boolean;
  slotCapacity: number;
  published: boolean;
  updatedAt?: string;
};

export type LabQueueBooking = {
  id: string;
  labId: string;
  labName: string;
  patientName: string;
  patientSambaId: string;
  exams: { code: string; name: string; nameFr: string; price: number | null; fasting?: boolean }[];
  totalPrice: number;
  when: string;
  status: LabBookingStatus;
  labOrderId: string | null;
  prescriberName: string;
  note: string;
  resultRecordId: string | null;
  reportId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StockStatus = "in_stock" | "low" | "out";

export type PharmacyStockItem = {
  name: string;
  medicationId?: string | null;
  status: StockStatus;
  price: number | null;
};

export type PharmacyProfile = {
  lat: number | null;
  lng: number | null;
  address: string;
  city: string;
  phone: string;
  hours: string;
  onDuty: boolean;
  delivery: boolean;
  stock: PharmacyStockItem[];
  published: boolean;
  stockUpdatedAt?: string | null;
  updatedAt?: string;
};

export type ReferralUrgency = "routine" | "soon" | "urgent";
export type ReferralStatus = "pending" | "accepted" | "declined" | "completed";

/** A patient handed from one doctor to another, with the patient's audit log. */
export type Referral = {
  id: string;
  fromClinicianId: string;
  fromClinicianName: string;
  fromFacility: string;
  toClinicianId: string;
  toClinicianName: string;
  toUsername: string;
  specialty: string;
  patientPhone: string;
  patientName: string;
  patientSambaId: string;
  reason: string;
  urgency: ReferralUrgency;
  note: string;
  status: ReferralStatus;
  createdAt: string;
  decidedAt: string | null;
  responseNote: string;
};

/** Only the fields the referral picker needs — no tokens or contact details. */
export type Colleague = {
  id: string;
  fullName: string;
  username: string;
  specialty: string;
  facility: string;
  city: string;
};

export type OpsSnapshot = {
  generatedAt: string;
  consents: OpsConsent[];
  logs: OpsLog[];
  ledger: { entries: OpsLedgerEntry[] };
};

export type ClinicLedgerEntry = {
  id: string;
  facility: string;
  date: string;
  type: string;
  category: string;
  description: string;
  method: string;
  counterparty: string;
  income: number;
  expense: number;
  createdBy: string;
  createdAt: string;
};

export type ClinicFinanceSnapshot = {
  generatedAt: string;
  facility: string;
  entries: ClinicLedgerEntry[];
  totals: { income: number; expense: number; net: number; count: number };
};
