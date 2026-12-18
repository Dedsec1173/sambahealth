import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'package:samba_health/core/l10n/l10n_ext.dart';
import 'package:samba_health/features/profile/privacy_policy_screen.dart';

import 'test_utils.dart';

Widget _app(Locale locale) {
  return MaterialApp(
    locale: locale,
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    supportedLocales: AppLocalizations.supportedLocales,
    home: const PrivacyPolicyScreen(),
  );
}

void main() {
  setUp(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  testWidgets('privacy policy renders the English policy', (tester) async {
    await initializeDateFormatting('en');
    await tester.pumpWidget(_app(const Locale('en')));
    // The background drifts forever, so settle on a fixed duration instead.
    await tester.pump(const Duration(milliseconds: 600));

    expect(find.text('Privacy policy'), findsOneWidget);
    expect(find.text('Who we are'), findsOneWidget);
    expect(find.text('Last updated: 7 November 2026'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await settleFontLoads(tester);
  });

  testWidgets('privacy policy renders the French policy', (tester) async {
    await initializeDateFormatting('fr');
    await tester.pumpWidget(_app(const Locale('fr')));
    await tester.pump(const Duration(milliseconds: 600));

    expect(find.text('Politique de confidentialité'), findsOneWidget);
    expect(find.text('Qui nous sommes'), findsOneWidget);
    expect(find.text('Dernière mise à jour : 7 novembre 2026'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await settleFontLoads(tester);
  });
}
