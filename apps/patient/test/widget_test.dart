import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/app.dart';
import 'package:samba_health/core/state/locale_controller.dart';
import 'package:samba_health/core/state/session.dart';
import 'package:samba_health/data/local/local_store.dart';

import 'test_utils.dart';

void main() {
  testWidgets('shows Samba Health on launch', (tester) async {
    GoogleFonts.config.allowRuntimeFetching = false;
    SharedPreferences.setMockInitialValues({});
    // The secure-storage channel never answers inside testWidgets' fake clock,
    // so LocalStore.open() used to wait forever. In-memory mock fixes that.
    FlutterSecureStorage.setMockInitialValues({});
    await initializeDateFormatting('en');
    final store = await LocalStore.open();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          localStoreProvider.overrideWithValue(store),
          localeControllerProvider.overrideWith(
            (ref) => LocaleController(store, const Locale('en')),
          ),
        ],
        child: const SambaApp(),
      ),
    );
    expect(find.text('Samba Health'), findsOneWidget);
    await tester.pump(const Duration(seconds: 2));
    await settleFontLoads(tester);
  });
}
