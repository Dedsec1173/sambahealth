import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/core/state/locale_controller.dart';
import 'package:samba_health/data/local/local_store.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('switching language persists it and reports it to the API', () async {
    SharedPreferences.setMockInitialValues({});
    await initializeDateFormatting('fr');
    await initializeDateFormatting('en');
    final store = await LocalStore.open();
    final reported = <String>[];
    final controller = LocaleController(
      store,
      const Locale('en'),
      onChanged: (code) async => reported.add(code),
    );

    await controller.toggle();

    expect(controller.state.languageCode, 'fr');
    expect(store.get(localePrefKey), 'fr', reason: 'the choice survives a restart');
    expect(reported, ['fr'], reason: 'the API is told so reminders match');

    await controller.toggle();
    expect(reported, ['fr', 'en']);
  });

  test('the toggle still works when no API reporter is wired', () async {
    SharedPreferences.setMockInitialValues({});
    await initializeDateFormatting('fr');
    final store = await LocalStore.open();
    final controller = LocaleController(store, const Locale('en'));

    await controller.setLocale(const Locale('fr'));

    expect(controller.state.languageCode, 'fr');
    expect(store.get(localePrefKey), 'fr');
  });
}
