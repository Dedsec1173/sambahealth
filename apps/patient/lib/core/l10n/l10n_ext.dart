import 'package:flutter/widgets.dart';

import '../../l10n/app_localizations.dart';

export '../../l10n/app_localizations.dart';

extension AppLocalizationsX on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
}

extension SambaL10nHelpers on AppLocalizations {
  String specialtyLabel(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'internal medicine':
        return specialtyInternalMedicine;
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
