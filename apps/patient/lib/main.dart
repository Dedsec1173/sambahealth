import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_web_plugins/url_strategy.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'app.dart';
import 'core/state/locale_controller.dart';
import 'core/state/session.dart';
import 'data/local/local_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  usePathUrlStrategy();
  final store = await LocalStore.open();
  final locale = LocaleController.resolveStored(store);
  await initializeDateFormatting(locale.languageCode);
  runApp(
    ProviderScope(
      overrides: [
        localStoreProvider.overrideWithValue(store),
        localeControllerProvider.overrideWith(
          (ref) => LocaleController(store, locale),
        ),
      ],
      child: const SambaApp(),
    ),
  );
}
