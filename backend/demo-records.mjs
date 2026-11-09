'use strict';

/** Demo clinical history used only when SEED_DEMO is explicitly enabled. */
export function demoClinicalRecords() {
  return [
    {
      id: 'v-1',
      kind: 'visit',
      title: 'Follow-up consultation',
      subtitle: 'Hypertension',
      facility: 'Deido Health Centre',
      actor: 'Dr. Samuel Nkomo',
      date: '2026-08-12T10:15:00.000Z',
      summary:
        'Blood pressure 148/92. Continue amlodipine. Reduce salt and return in 14 days.',
      hash: '0x8f3a…c21b',
      details: {
        Reason: 'HTN follow-up',
        'Blood pressure': '148/92 mmHg',
        Weight: '71 kg',
        Plan: 'Continue amlodipine 5 mg',
      },
    },
    {
      id: 'p-1',
      kind: 'prescription',
      title: 'Amlodipine 5 mg',
      subtitle: '1 tablet in the morning, 30 days',
      facility: 'Deido Health Centre',
      actor: 'Dr. Samuel Nkomo',
      date: '2026-08-12T10:40:00.000Z',
      summary:
        'Antihypertensive. Take every morning, with or without food. Do not stop without clinical advice.',
      hash: '0x91c2…aa04',
      details: {
        Dose: '5 mg once daily',
        Duration: '30 days',
        Refill: 'Once',
        Status: 'Active',
      },
    },
    {
      id: 'l-1',
      kind: 'lab',
      title: 'Renal panel and electrolytes',
      subtitle: 'Creatinine within range',
      facility: 'Bonanjo Laboratory',
      actor: 'Bonanjo Lab',
      date: '2026-08-13T08:20:00.000Z',
      summary:
        'Creatinine and potassium are within expected values. Current treatment can continue.',
      hash: '0xb77e…19d0',
      details: {
        Creatinine: '78 umol/L (range 45-90)',
        Potassium: '4.1 mmol/L',
        Sodium: '139 mmol/L',
      },
    },
    {
      id: 'rad-1',
      kind: 'radiology',
      title: 'Chest X-ray',
      subtitle: 'No acute cardiopulmonary process',
      facility: 'Deido Imaging Centre',
      actor: 'Dr. Paul Essomba',
      date: '2026-08-14T11:10:00.000Z',
      summary:
        'PA chest radiograph shows clear lungs and a normal cardiac silhouette. No fracture or pleural effusion.',
      hash: '0xc91a…44e2',
      details: {
        Modality: 'XR',
        Region: 'Chest',
        Impression: 'Normal study',
      },
    },
    {
      id: 'vx-1',
      kind: 'vaccine',
      title: 'Tetanus toxoid booster',
      subtitle: 'Booster dose',
      facility: 'Deido Health Centre',
      actor: 'Nurse Grace Ewane',
      date: '2026-05-09T14:00:00.000Z',
      summary: 'Booster given with no incident. Next dose per national schedule.',
      hash: '0x22d1…f80a',
      details: {
        Vaccine: 'Tetanus toxoid',
        Dose: 'Booster',
      },
    },
  ];
}
