function apiBase() {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (typeof window === "undefined") return "http://localhost:8080";
  const { protocol, hostname, port } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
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
};

export type CarePatient = {
  linkId: string;
  relationship: string;
  linkedAt: string;
  shareCode: string;
  patientPhone: string;
  sambaId: string;
  fullName: string;
  phone: string;
  city: string;
  bloodType: string;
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
  myPatients: () => request("/v1/care/patients"),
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
    request(`/v1/provider/patient?phone=${encodeURIComponent(phone)}`),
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
  declineRefill: (id: string) =>
    request(`/v1/provider/refills/${encodeURIComponent(id)}/decline`, {
      method: "POST",
      body: "{}",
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
  negotiateAppointment: (
    appointmentId: string,
    payload: { action: "propose" | "confirm" | "decline"; when?: string; note?: string },
  ) =>
    request(`/v1/appointments/${encodeURIComponent(appointmentId)}/negotiate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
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
  clinicianName: string;
  clinicianSpecialty: string;
  clinicianFacility: string;
  unreadCount: number;
  lastMessage?: ThreadMessage | null;
  updatedAt?: string | null;
};
