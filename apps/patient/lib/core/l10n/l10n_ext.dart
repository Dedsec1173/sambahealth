import 'package:flutter/widgets.dart';

import '../../l10n/app_localizations.dart';

export '../../l10n/app_localizations.dart';

extension AppLocalizationsX on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
}

/// French names of laboratory exams whose English name may be stored in an
/// older wallet record.
const Map<String, String> _examNamesFr = {
  'full blood count (cbc)': 'Numération formule sanguine (NFS)',
  'fasting blood glucose': 'Glycémie à jeun',
  'hba1c (3-month sugar average)': 'Hémoglobine glyquée (HbA1c)',
  'malaria test (thick smear or rapid test)':
      'Paludisme (goutte épaisse ou TDR)',
  'typhoid serology (widal)': 'Sérodiagnostic de Widal (typhoïde)',
  'creatinine (kidney function)': 'Créatininémie (fonction rénale)',
  'electrolytes (sodium, potassium)': 'Ionogramme sanguin',
  'lipid profile (cholesterol)': 'Bilan lipidique (cholestérol)',
  'liver function (alt/ast)': 'Bilan hépatique (transaminases)',
  'c-reactive protein (crp)': 'Protéine C réactive (CRP)',
  'hiv test': 'Sérologie VIH',
  'hepatitis b (hbsag)': 'Hépatite B (Ag HBs)',
  'blood group (abo / rhesus)': 'Groupe sanguin (ABO / Rhésus)',
  'thyroid (tsh)': 'Thyroïde (TSH)',
  'prostate (psa)': 'Prostate (PSA)',
  'pregnancy test (beta-hcg)': 'Test de grossesse (bêta-hCG)',
  'urine culture and analysis (ecbu)':
      'Examen cytobactériologique des urines (ECBU)',
  'stool parasites': 'Examen parasitologique des selles (KAOP)',
  'covid-19 pcr': 'PCR COVID-19',
  'ultrasound scan': 'Échographie',
  'chest x-ray': 'Radiographie thoracique',
  'electrocardiogram (ecg)': 'Électrocardiogramme (ECG)',
  'laboratory result': 'Résultat de laboratoire',
  'result recorded by': 'Résultat enregistré par',
};

extension SambaL10nHelpers on AppLocalizations {
  bool get isFrench => localeName.toLowerCase().startsWith('fr');

  /// Hide a stale placeholder that older sign-ups could store as facility.
  String facilityLabel(String raw) {
    final text = raw.trim();
    if (text.toLowerCase().contains('set your facility')) return '';
    return text;
  }

  String specialtyLabel(String raw) {
    if (raw.toLowerCase().contains('set your facility')) {
      return isFrench ? 'Médecin' : 'Doctor';
    }
    switch (raw.trim().toLowerCase()) {
      case 'internal medicine':
        return specialtyInternalMedicine;
      case 'cardiology':
        return specialtyCardiology;
      case 'general practice':
      case 'general medicine':
        return specialtyGeneralPractice;
      case 'family medicine':
        return specialtyFamilyMedicine;
      case 'pediatrics':
      case 'paediatrics':
        return specialtyPediatrics;
      case 'obstetrics & gynecology':
      case 'obstetrics and gynecology':
      case 'gynaecology':
        return specialtyObstetricsGynecology;
      case 'emergency medicine':
        return specialtyEmergencyMedicine;
      case 'medical laboratory':
        return specialtyClinicalLaboratory;
      case 'other':
        return specialtyOther;
      case 'pharmacy':
        return specialtyPharmacy;
      case 'clinical laboratory':
        return specialtyClinicalLaboratory;
      case 'operations':
        return specialtyOperations;
      case 'primary care':
        return specialtyPrimaryCare;
      case 'community pharmacy':
        return specialtyCommunityPharmacy;
      case 'urgent care':
        return specialtyUrgentCare;
      case 'hospital':
        return specialtyHospital;
      default:
        return raw;
    }
  }

  String _examNameFr(String raw) {
    final key = raw.trim().toLowerCase();
    return _examNamesFr[key] ?? raw;
  }

  /// Older records stored the English title "Consultation note" and English
  /// exam names; show the patient's language when those appear.
  String recordTitle(String raw) {
    final trimmed = raw.trim();
    if (trimmed.toLowerCase() == 'consultation note') return consultationNote;
    if (!isFrench) return raw;
    return raw
        .split(', ')
        .map((part) => _examNameFr(part))
        .join(', ');
  }

  /// Stored subtitles such as "Result from X" or "Result recorded by X".
  String recordSubtitle(String raw) {
    if (!isFrench) return raw;
    final text = raw.trim();
    if (text.startsWith('Result from ')) {
      return 'Résultat de ${text.substring('Result from '.length)}';
    }
    if (text.startsWith('Result recorded by ')) {
      return 'Résultat enregistré par ${text.substring('Result recorded by '.length)}';
    }
    if (text.startsWith('PDF attached (')) {
      return 'PDF joint (${text.substring('PDF attached ('.length)}';
    }
    return raw;
  }

  /// Detail keys and values stored in English on older results.
  String detailLabel(String raw) {
    if (!isFrench) return raw;
    switch (raw.trim()) {
      case 'Report':
        return 'Rapport';
      case 'Status':
        return 'Statut';
      case 'Dose':
        return 'Dose';
      case 'Duration':
        return 'Durée';
      case 'Frequency':
        return 'Fréquence';
      case 'Instructions':
        return 'Instructions';
    }
    return _examNameFr(raw);
  }

  String detailValue(String raw) {
    if (!isFrench) return raw;
    return recordSubtitle(raw);
  }

  /// Access-log lines written by the server in English.
  String logAction(String raw) {
    if (!isFrench) return raw;
    final text = raw.trim();
    final days = RegExp(r'^Consent granted \((\d+) days?\)$').firstMatch(text);
    if (days != null) return 'Accès accordé (${days.group(1)} jours)';
    final renewed = RegExp(r'^Consent renewed for (\d+) days?$').firstMatch(text);
    if (renewed != null) return 'Accès renouvelé pour ${renewed.group(1)} jours';
    final opened = RegExp(r'^Care relationship opened \((.+)\)$').firstMatch(text);
    if (opened != null) return 'Relation de soins ouverte (${opened.group(1)})';
    final booked = RegExp(r'^Booked (.+)$').firstMatch(text);
    if (booked != null) return 'Réservation : ${booked.group(1)}';
    final cancelledLab = RegExp(r'^Cancelled lab booking at (.+)$').firstMatch(text);
    if (cancelledLab != null) {
      return 'Réservation de laboratoire annulée chez ${cancelledLab.group(1)}';
    }
    final labStatus = RegExp(r'^Lab booking (.+)$').firstMatch(text);
    if (labStatus != null) {
      switch (labStatus.group(1)) {
        case 'confirmed':
          return 'Prélèvement confirmé';
        case 'declined':
          return 'Prélèvement refusé';
        case 'sample received':
          return 'Échantillon reçu';
        case 'completed':
          return 'Résultats envoyés';
      }
    }
    final named = <RegExp, String>{
      RegExp(r'^Opened availability chat with (.+)$'):
          'Discussion de disponibilité ouverte avec \$1',
      RegExp(r'^Proposed visit time (.+)$'): 'Horaire de visite proposé : \$1',
      RegExp(r'^Confirmed visit for (.+)$'): 'Visite confirmée pour \$1',
      RegExp(r'^Accepted visit time (.+)$'): 'Horaire de visite accepté : \$1',
      RegExp(r'^Declined visit request for (.+)$'):
          'Demande de visite refusée pour \$1',
      RegExp(r'^Cancelled visit for (.+)$'): 'Visite annulée pour \$1',
      RegExp(r'^Requested refill for (.+)$'):
          'Renouvellement demandé pour \$1',
      RegExp(r'^Withdrew refill request for (.+)$'):
          'Renouvellement retiré pour \$1',
      RegExp(r'^Uploaded (.+)$'): 'Résultat téléversé : \$1',
      RegExp(r'^Prescribed (.+)$'): 'Ordonnance : \$1',
      RegExp(r'^Updated prescription (.+)$'): 'Ordonnance modifiée : \$1',
      RegExp(r'^Stopped prescription (.+)$'): 'Ordonnance arrêtée : \$1',
      RegExp(r'^Deleted prescription (.+)$'): 'Ordonnance supprimée : \$1',
      RegExp(r'^Ordered lab test: (.+)$'): 'Examen prescrit : \$1',
      RegExp(r'^Recorded lab result: (.+)$'): 'Résultat enregistré : \$1',
      RegExp(r'^Dispensed (.+)$'): 'Délivré : \$1',
      RegExp(r'^Verification code sent to (.+)$'): 'Code de vérification envoyé à \$1',
      RegExp(r'^Account (.+) verified$'): 'Compte \$1 vérifié',
    };
    for (final entry in named.entries) {
      final match = entry.key.firstMatch(text);
      if (match != null) {
        return text.replaceFirst(entry.key, entry.value);
      }
    }
    switch (text) {
      case 'Consent revoked':
        return 'Accès révoqué';
      case 'Consent revoked (care relationship ended)':
        return 'Accès révoqué (relation de soins terminée)';
      case 'Care relationship ended':
        return 'Relation de soins terminée';
      case 'Patient wallet created':
        return 'Portefeuille patient créé';
      case 'Patient profile updated':
        return 'Profil patient mis à jour';
      case 'Patient data exported':
        return 'Données patient exportées';
      case 'Notification preferences updated':
        return 'Préférences de notification mises à jour';
      case 'Read prescription':
        return 'Ordonnance consultée';
      case 'Opened lab request':
        return 'Demande de laboratoire ouverte';
      case 'Uploaded visit summary':
        return 'Compte rendu de visite téléversé';
      case 'Deleted visit note':
        return 'Note de visite supprimée';
      case 'Updated visit note':
        return 'Note de visite modifiée';
      case 'Downloaded a lab report':
        return 'Compte rendu de laboratoire téléchargé';
      case 'FHIR export Patient':
        return 'Export FHIR (Patient)';
    }
    return raw;
  }

  /// "Doctor" / "Pharmacist" / "Laboratory" arrive from stored grants in
  /// English; show them in the language the patient is reading.
  String roleLabel(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'doctor':
        return roleDoctor;
      case 'pharmacist':
        return rolePharmacist;
      case 'laboratory':
        return roleLaboratory;
      default:
        return raw.trim().isEmpty ? roleProvider : raw;
    }
  }

  String friendlyError(Object error) {
    final raw = '$error'.replaceFirst('Exception: ', '').trim();
    final lower = raw.toLowerCase();
    if (raw.isEmpty ||
        lower == 'bad request.' ||
        lower == 'bad request' ||
        lower.contains('something went wrong while handling')) {
      return genericRequestFailed;
    }
    return raw;
  }
}
