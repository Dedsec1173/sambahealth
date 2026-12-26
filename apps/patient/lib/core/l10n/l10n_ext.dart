import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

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

const Map<String, String> _resultWordsFr = {
  'negative': 'Négatif',
  'positive': 'Positif',
  'not detected': 'Non détecté',
  'detected': 'Détecté',
  'non-reactive': 'Non réactif',
  'reactive': 'Réactif',
  'indeterminate': 'Indéterminé',
  'normal': 'Normal',
  'abnormal': 'Anormal',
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
      case 'laboratory':
      case 'lab':
        return roleLaboratory;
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
    return resultText(recordSubtitle(raw));
  }

  /// Stored lab summaries and single values can be English ("Negative").
  String resultText(String raw) {
    if (!isFrench) return raw;
    final text = raw.trim();
    if (text.isEmpty) return raw;
    final exact = _resultWordsFr[text.toLowerCase()];
    if (exact != null) return exact;
    var out = text;
    // A stored subtitle can carry the English exam name before the value,
    // e.g. "Malaria test (thick smear or rapid test) Negative".
    final exams = _examNamesFr.keys.toList()
      ..sort((a, b) => b.length.compareTo(a.length));
    for (final key in exams) {
      out = out.replaceAllMapped(
        RegExp(RegExp.escape(key), caseSensitive: false),
        (match) => _examNamesFr[key]!,
      );
    }
    for (final key in const [
      'not detected',
      'non-reactive',
      'indeterminate',
      'negative',
      'positive',
      'detected',
      'reactive',
      'abnormal',
      'normal',
    ]) {
      out = out.replaceAllMapped(
        RegExp('\\b${RegExp.escape(key)}\\b', caseSensitive: false),
        (match) {
          final word = match.group(0) ?? '';
          final fr = _resultWordsFr[key]!;
          final capitalised =
              word.isNotEmpty && word[0] == word[0].toUpperCase();
          return capitalised ? fr : fr.toLowerCase();
        },
      );
    }
    return out;
  }

  /// Billing rows seeded by the server still carry English service names.
  String billingServiceLabel(String raw) {
    if (!isFrench) return raw;
    switch (raw.trim()) {
      case 'Consultation - blood pressure follow-up':
        return 'Consultation – suivi de la tension artérielle';
      case 'Laboratory panel':
        return 'Bilan de laboratoire';
      case 'Consultation fee':
        return 'Frais de consultation';
      case 'Nursing vital signs':
        return 'Soins – signes vitaux';
      case 'Creatinine and electrolytes':
        return 'Créatinine et électrolytes';
      case 'Lab draw fee':
        return 'Frais de prélèvement';
    }
    return raw;
  }

  String billingMethodLabel(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'card':
        return payMethodCard;
      case 'mobile_money':
      case 'mobile money':
        return payMethodMobileMoney;
      case 'cash':
        return payMethodCash;
    }
    return raw;
  }

  /// Stored access-log lines carry UTC instants; show them on the Douala
  /// clock (UTC+1) in the patient's language.
  String _logWhen(String raw) {
    final text = raw.trim();
    final parsed = DateTime.tryParse(text);
    if (parsed == null || !text.contains('T')) return raw;
    final douala = parsed.toUtc().add(const Duration(hours: 1));
    return DateFormat('d MMM yyyy, HH:mm', isFrench ? 'fr' : 'en').format(douala);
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
    if (booked != null) {
      final rest = booked.group(1)!;
      final at = rest.lastIndexOf(' at ');
      if (at > 0) {
        final exams = rest
            .substring(0, at)
            .split(', ')
            .map(_examNameFr)
            .join(', ');
        final place = rest.substring(at + 4);
        return 'Réservation : $exams chez $place';
      }
      return 'Réservation : ${rest.split(', ').map(_examNameFr).join(', ')}';
    }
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
    final named = <(RegExp, String Function(String))>[
      (
        RegExp(r'^Opened availability chat with (.+)$'),
        (v) => 'Discussion de disponibilité ouverte avec $v',
      ),
      (
        RegExp(r'^Proposed visit time (.+)$'),
        (v) => 'Horaire de visite proposé : ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Confirmed visit for (.+)$'),
        (v) => 'Visite confirmée pour ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Accepted visit time (.+)$'),
        (v) => 'Horaire de visite accepté : ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Declined visit request for (.+)$'),
        (v) => 'Demande de visite refusée pour ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Cancelled visit for (.+)$'),
        (v) => 'Visite annulée pour ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Confirmed attendance for (.+)$'),
        (v) => 'Présence confirmée pour ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Asked to move visit to (.+)$'),
        (v) => 'Demande de report de visite au ${_logWhen(v)}',
      ),
      (
        RegExp(r'^Requested refill for (.+)$'),
        (v) {
          final at = v.lastIndexOf(' at ');
          if (at > 0) {
            return 'Renouvellement demandé pour ${v.substring(0, at)} chez ${v.substring(at + 4)}';
          }
          return 'Renouvellement demandé pour $v';
        },
      ),
      (
        RegExp(r'^Declined refill for (.+)$'),
        (v) {
          final split = v.indexOf(': ');
          if (split > 0) {
            return 'Renouvellement refusé pour ${v.substring(0, split)} : ${v.substring(split + 2)}';
          }
          return 'Renouvellement refusé pour $v';
        },
      ),
      (
        RegExp(r'^Fulfilled refill for (.+)$'),
        (v) => 'Renouvellement délivré pour $v',
      ),
      (
        RegExp(r'^Withdrew refill request for (.+)$'),
        (v) => 'Renouvellement retiré pour $v',
      ),
      (
        RegExp(r'^Uploaded (.+)$'),
        (v) => v == 'visit summary'
            ? 'Compte rendu de visite téléversé'
            : 'Résultat téléversé : $v',
      ),
      (RegExp(r'^Prescribed (.+)$'), (v) => 'Ordonnance : $v'),
      (
        RegExp(r'^Updated prescription (.+)$'),
        (v) => 'Ordonnance modifiée : $v',
      ),
      (
        RegExp(r'^Stopped prescription (.+)$'),
        (v) => 'Ordonnance arrêtée : $v',
      ),
      (
        RegExp(r'^Deleted prescription (.+)$'),
        (v) => 'Ordonnance supprimée : $v',
      ),
      (RegExp(r'^Ordered lab test: (.+)$'), (v) => 'Examen prescrit : $v'),
      (
        RegExp(r'^Recorded lab result: (.+)$'),
        (v) => 'Résultat enregistré : $v',
      ),
      (RegExp(r'^Dispensed (.+)$'), (v) => 'Délivré : $v'),
      (
        RegExp(r'^Verification code sent to (.+)$'),
        (v) => 'Code de vérification envoyé à $v',
      ),
      (RegExp(r'^Account (.+) verified$'), (v) => 'Compte $v vérifié'),
    ];
    for (final (pattern, build) in named) {
      final match = pattern.firstMatch(text);
      if (match != null) return build(match.group(1) ?? '');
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
