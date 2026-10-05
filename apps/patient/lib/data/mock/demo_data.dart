import '../models/models.dart';

abstract final class DemoData {
  static final patient = PatientProfile(
    sambaId: 'SH-CM-2026-004821',
    fullName: 'Amina Fouda',
    phone: '+237 6 77 12 44 08',
    birthDate: DateTime(1992, 3, 18),
    city: 'Douala',
    bloodType: 'O+',
    heightCm: 165,
    weightKg: 71,
    allergies: const ['Penicillin'],
    conditions: const ['Hypertension'],
    certifications: {
      'bloodType': FieldCertification(
        clinicianId: 'clin-nkomo',
        clinicianName: 'Dr. Samuel Nkomo',
        facility: 'Deido Health Centre',
        certifiedAt: DateTime(2026, 8, 12, 10, 20),
        value: 'O+',
      ),
      'heightCm': FieldCertification(
        clinicianId: 'clin-nkomo',
        clinicianName: 'Dr. Samuel Nkomo',
        facility: 'Deido Health Centre',
        certifiedAt: DateTime(2026, 8, 12, 10, 20),
        value: '165',
      ),
      'weightKg': FieldCertification(
        clinicianId: 'clin-nkomo',
        clinicianName: 'Dr. Samuel Nkomo',
        facility: 'Deido Health Centre',
        certifiedAt: DateTime(2026, 8, 12, 10, 20),
        value: '71',
      ),
    },
  );

  static final appointment = AppointmentSlot(
    id: 'rdv-1',
    facility: 'Deido Health Centre',
    clinician: 'Dr. Samuel Nkomo',
    when: DateTime(2026, 8, 26, 9, 30),
    reason: 'Blood pressure follow-up',
  );

  static final events = <HealthEvent>[
    HealthEvent(
      id: 'v-1',
      kind: RecordKind.visit,
      title: 'Follow-up consultation',
      subtitle: 'Hypertension',
      facility: 'Deido Health Centre',
      actor: 'Dr. Samuel Nkomo',
      date: DateTime(2026, 8, 12, 10, 15),
      summary:
          'Blood pressure 148/92. Continue amlodipine. Reduce salt and return in 14 days.',
      hash: '0x8f3a…c21b',
      details: const {
        'Reason': 'HTN follow-up',
        'Blood pressure': '148/92 mmHg',
        'Weight': '71 kg',
        'Plan': 'Continue amlodipine 5 mg',
      },
    ),
    HealthEvent(
      id: 'p-1',
      kind: RecordKind.prescription,
      title: 'Amlodipine 5 mg',
      subtitle: '1 tablet in the morning, 30 days',
      facility: 'Deido Health Centre',
      actor: 'Dr. Samuel Nkomo',
      date: DateTime(2026, 8, 12, 10, 40),
      summary:
          'Antihypertensive. Take every morning, with or without food. Do not stop without clinical advice.',
      hash: '0x91c2…aa04',
      details: const {
        'Dose': '5 mg once daily',
        'Duration': '30 days',
        'Refill': 'Once',
      },
    ),
    HealthEvent(
      id: 'l-1',
      kind: RecordKind.lab,
      title: 'Renal panel and electrolytes',
      subtitle: 'Creatinine within range',
      facility: 'Bonanjo Laboratory',
      actor: 'Bonanjo Lab',
      date: DateTime(2026, 8, 13, 8, 20),
      summary:
          'Creatinine and potassium are within expected values. Current treatment can continue.',
      hash: '0xb77e…19d0',
      details: const {
        'Creatinine': '78 umol/L (range 45-90)',
        'Potassium': '4.1 mmol/L',
        'Sodium': '139 mmol/L',
      },
    ),
    HealthEvent(
      id: 'rad-1',
      kind: RecordKind.radiology,
      title: 'Chest X-ray',
      subtitle: 'No acute cardiopulmonary process',
      facility: 'Deido Imaging Centre',
      actor: 'Dr. Paul Essomba',
      date: DateTime(2026, 8, 14, 11, 10),
      summary:
          'PA chest radiograph shows clear lungs and a normal cardiac silhouette. No fracture or pleural effusion.',
      hash: '0xc91a…44e2',
      details: const {
        'Modality': 'XR',
        'Region': 'Chest',
        'Impression': 'Normal study',
      },
    ),
    HealthEvent(
      id: 'vx-1',
      kind: RecordKind.vaccine,
      title: 'Tetanus toxoid booster',
      subtitle: 'Booster dose',
      facility: 'Deido Health Centre',
      actor: 'Nurse Grace Ewane',
      date: DateTime(2026, 5, 9, 14, 0),
      summary: 'Booster given with no incident. Next dose per national schedule.',
      hash: '0x22d1…f80a',
    ),
  ];

  static final consents = <AccessGrant>[
    AccessGrant(
      id: 'c-1',
      providerName: 'Dr. Samuel Nkomo',
      role: 'Doctor',
      status: ConsentStatus.active,
      scope: 'Record, prescriptions, labs',
      grantedAt: DateTime(2026, 8, 12, 9, 50),
      expiresAt: DateTime(2026, 11, 12),
      shareCode: 'SH-GRANT-NKOM',
    ),
    AccessGrant(
      id: 'c-2',
      providerName: 'Deido Pharmacy',
      role: 'Pharmacist',
      status: ConsentStatus.active,
      scope: 'Current prescriptions',
      grantedAt: DateTime(2026, 8, 12, 16, 5),
      expiresAt: DateTime(2026, 9, 12),
      shareCode: 'SH-GRANT-DEID',
    ),
    AccessGrant(
      id: 'c-3',
      providerName: 'Bonanjo Laboratory',
      role: 'Laboratory',
      status: ConsentStatus.expired,
      scope: 'Lab requests',
      grantedAt: DateTime(2026, 7, 2),
      expiresAt: DateTime(2026, 8, 2),
      shareCode: 'SH-GRANT-BONA',
    ),
  ];

  static final logs = <AccessLog>[
    AccessLog(
      id: 'l-1',
      actor: 'Dr. Samuel Nkomo',
      action: 'Read visit summary',
      at: DateTime(2026, 8, 12, 10, 16),
    ),
    AccessLog(
      id: 'l-2',
      actor: 'Deido Pharmacy',
      action: 'Read Amlodipine prescription',
      at: DateTime(2026, 8, 12, 16, 12),
    ),
  ];

  static String explain(String prompt) {
    final q = prompt.toLowerCase();
    if (q.contains('amlodipine') || q.contains('medicine') || q.contains('prescription') || q.contains('medication')) {
      return 'Amlodipine helps blood vessels relax, which lowers blood pressure. '
          'In your record, the dose is 5 mg, one tablet in the morning. '
          'Possible effects include swollen ankles or headache. '
          'This is not a new prescription. If you feel unwell, talk to your doctor or pharmacist.';
    }
    if (q.contains('pressure') || q.contains('hypertension') || q.contains('diagnos') || q.contains('tension')) {
      return 'Hypertension means the pressure of blood in your arteries is too high too often. '
          'At the visit on 12 August, it was 148/92. '
          'That is not an emergency on its own, but it needs follow-up. '
          'Less salt, walking, and the morning tablet help. '
          'The companion explains. It does not replace Dr. Nkomo.';
    }
    if (q.contains('lab') || q.contains('creatinine') || q.contains('result') || q.contains('analys')) {
      return 'Creatinine tells us how the kidneys are working. '
          'Your result (78 umol/L) sits in the usual range. '
          'Potassium is also in range. '
          'This is reassuring for continuing the current treatment, under your clinician.';
    }
    return 'I can explain a diagnosis, a prescription or a lab result in plain language. '
        'I use your Samba Health record. '
        'I do not diagnose and I do not replace a health professional. '
        'Ask about your blood pressure, amlodipine or your lab results.';
  }
}
