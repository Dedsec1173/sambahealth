import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/core/l10n/l10n_ext.dart';
import 'package:samba_health/core/state/session.dart';
import 'package:samba_health/data/api/samba_api.dart';
import 'package:samba_health/data/local/local_store.dart';
import 'package:samba_health/features/auth/verify_sheet.dart';

import 'test_utils.dart';

void main() {
  // LocalStore.open() reads secure storage; inside testWidgets the plugin
  // channel never replies, so give it an in-memory implementation.
  FlutterSecureStorage.setMockInitialValues({});

  group('VerificationStatus.fromJson', () {
    test('parses verified phone and email with timestamps', () {
      final status = VerificationStatus.fromJson({
        'phone': {'verified': true, 'at': '2026-10-07T16:35:46.909Z'},
        'email': {'verified': true, 'at': '2026-10-07T16:38:45.705Z'},
        'canVerifyPhone': false,
        'canVerifyEmail': false,
        'required': true,
      });

      expect(status.phoneVerified, isTrue);
      expect(status.emailVerified, isTrue);
      expect(status.needsAttention, isFalse);
      expect(status.required, isTrue);
    });

    test('treats missing or malformed blocks as unverified', () {
      final status = VerificationStatus.fromJson({});

      expect(status.phoneVerified, isFalse);
      expect(status.emailVerified, isFalse);
      expect(status.needsAttention, isTrue);
      expect(status.required, isFalse);
    });

    test('ignores non-boolean verified flags', () {
      final status = VerificationStatus.fromJson({
        'phone': {'verified': 'true'},
        'email': {'verified': 1},
      });

      expect(status.phoneVerified, isFalse);
      expect(status.emailVerified, isFalse);
    });

    test('surfaces provider availability and required flag', () {
      final status = VerificationStatus.fromJson({
        'phone': {'verified': false},
        'email': {'verified': false},
        'canVerifyPhone': true,
        'canVerifyEmail': false,
        'required': false,
      });

      expect(status.canVerifyPhone, isTrue);
      expect(status.canVerifyEmail, isFalse);
    });
  });

  group('VerificationSheet', () {
    testWidgets('shows the error state when the code request fails',
        (tester) async {
      GoogleFonts.config.allowRuntimeFetching = false;
      SharedPreferences.setMockInitialValues({});
      await initializeDateFormatting('en');
      final store = await LocalStore.open();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [localStoreProvider.overrideWithValue(store)],
          child: const MaterialApp(
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            home: Scaffold(
              body: VerificationSheet(channel: 'phone'),
            ),
          ),
        ),
      );

      // The sheet requests a code on open. In the test environment all HTTP
      // requests fail, so the sheet must surface a readable error instead of
      // hanging or throwing.
      await tester.pumpAndSettle();

      expect(find.textContaining('API'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await settleFontLoads(tester);
    });

    testWidgets('rejects a malformed code before calling the API',
        (tester) async {
      GoogleFonts.config.allowRuntimeFetching = false;
      SharedPreferences.setMockInitialValues({});
      await initializeDateFormatting('en');
      final store = await LocalStore.open();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [localStoreProvider.overrideWithValue(store)],
          child: const MaterialApp(
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            home: Scaffold(
              body: VerificationSheet(channel: 'phone'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '12');
      await tester.tap(find.text('Confirm code'));
      await tester.pump();

      expect(find.text('Enter the 6-digit code you received.'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await settleFontLoads(tester);
    });
  });
}
