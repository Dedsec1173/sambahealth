export type Role = "doctor" | "pharmacist" | "lab" | "admin";

export type ConsentStatus = "active" | "expired" | "revoked";

export type RecordKind = "visit" | "prescription" | "lab" | "radiology" | "vaccine";

export interface SessionUser {
  name: string;
  role: Role;
  facility: string;
  username?: string;
}

export interface Patient {
  sambaId: string;
  fullName: string;
  phone: string;
  birthDate: string;
  city: string;
  bloodType: string;
  heightCm?: number | null;
  weightKg?: number | null;
  allergies: string[];
  conditions: string[];
  sex?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  certifications?: Record<
    string,
    {
      clinicianId: string;
      clinicianName: string;
      facility: string;
      certifiedAt: string;
      value: string;
    }
  >;
}

export interface HealthEvent {
  id: string;
  kind: RecordKind;
  title: string;
  subtitle: string;
  facility: string;
  actor: string;
  date: string;
  summary: string;
  hash: string;
  details: Record<string, string>;
}

export interface AccessGrant {
  id: string;
  providerName: string;
  role: string;
  status: ConsentStatus;
  scope: string;
  expiresAt: string;
  shareCode: string;
}

export interface AccessLog {
  id: string;
  actor: string;
  action: string;
  at: string;
}

export const patient: Patient = {
  sambaId: "SH-CM-2026-004821",
  fullName: "Amina Fouda",
  phone: "+237 6 77 12 44 08",
  birthDate: "1992-03-18",
  city: "Douala",
  bloodType: "O+",
  heightCm: 165,
  weightKg: 71,
  allergies: ["Penicillin"],
  conditions: ["Hypertension"],
  certifications: {
    bloodType: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "O+",
    },
    heightCm: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "165",
    },
    weightKg: {
      clinicianId: "clin-nkomo",
      clinicianName: "Dr. Samuel Nkomo",
      facility: "Deido Health Centre",
      certifiedAt: "2026-08-12T10:20:00.000Z",
      value: "71",
    },
  },
};

export const events: HealthEvent[] = [
  {
    id: "v-1",
    kind: "visit",
    title: "Follow-up consultation",
    subtitle: "Hypertension",
    facility: "Deido Health Centre",
    actor: "Dr. Samuel Nkomo",
    date: "2026-08-12T10:15:00",
    summary:
      "Blood pressure 148/92. Continue amlodipine. Reduce salt and return in 14 days.",
    hash: "0x8f3a…c21b",
    details: {
      Reason: "HTN follow-up",
      "Blood pressure": "148/92 mmHg",
      Weight: "71 kg",
    },
  },
  {
    id: "p-1",
    kind: "prescription",
    title: "Amlodipine 5 mg",
    subtitle: "1 tablet in the morning, 30 days",
    facility: "Deido Health Centre",
    actor: "Dr. Samuel Nkomo",
    date: "2026-08-12T10:40:00",
    summary: "Antihypertensive. Take every morning, with or without food.",
    hash: "0x91c2…aa04",
    details: {
      Dose: "5 mg once daily",
      Duration: "30 days",
    },
  },
  {
    id: "l-1",
    kind: "lab",
    title: "Renal panel and electrolytes",
    subtitle: "Creatinine within range",
    facility: "Bonanjo Laboratory",
    actor: "Bonanjo Lab",
    date: "2026-08-13T08:20:00",
    summary: "Creatinine and potassium are within expected values.",
    hash: "0xb77e…19d0",
    details: {
      Creatinine: "78 umol/L",
      Potassium: "4.1 mmol/L",
    },
  },
  {
    id: "rad-1",
    kind: "radiology",
    title: "Chest X-ray",
    subtitle: "No acute cardiopulmonary process",
    facility: "Deido Imaging Centre",
    actor: "Dr. Paul Essomba",
    date: "2026-08-14T11:10:00",
    summary: "PA chest radiograph shows clear lungs and a normal cardiac silhouette.",
    hash: "0xc91a…44e2",
    details: {
      Modality: "XR",
      Region: "Chest",
      Impression: "Normal study",
    },
  },
];

export const grants: AccessGrant[] = [
  {
    id: "c-1",
    providerName: "Dr. Samuel Nkomo",
    role: "Doctor",
    status: "active",
    scope: "Record, prescriptions, labs",
    expiresAt: "2026-11-12",
    shareCode: "SH-GRANT-NKOM",
  },
  {
    id: "c-2",
    providerName: "Deido Pharmacy",
    role: "Pharmacist",
    status: "active",
    scope: "Current prescriptions",
    expiresAt: "2026-09-12",
    shareCode: "SH-GRANT-DEID",
  },
  {
    id: "c-3",
    providerName: "Bonanjo Laboratory",
    role: "Laboratory",
    status: "expired",
    scope: "Lab requests",
    expiresAt: "2026-08-02",
    shareCode: "SH-GRANT-BONA",
  },
];

export const logs: AccessLog[] = [
  {
    id: "l-1",
    actor: "Dr. Samuel Nkomo",
    action: "Read visit summary",
    at: "2026-08-12T10:16:00",
  },
  {
    id: "l-2",
    actor: "Deido Pharmacy",
    action: "Read Amlodipine prescription",
    at: "2026-08-12T16:12:00",
  },
];

export const accounts: Record<string, SessionUser> = {
  nkomo: {
    name: "Dr. Samuel Nkomo",
    role: "doctor",
    facility: "Deido Health Centre",
  },
  deido: {
    name: "Deido Pharmacy",
    role: "pharmacist",
    facility: "Deido Pharmacy",
  },
  bonanjo: {
    name: "Bonanjo Laboratory",
    role: "lab",
    facility: "Bonanjo Laboratory",
  },
  admin: {
    name: "Awa Mengue",
    role: "admin",
    facility: "Samba Health",
  },
};

export const pinByLogin: Record<string, string> = {
  nkomo: "123456",
  deido: "123456",
  bonanjo: "123456",
  admin: "123456",
};
