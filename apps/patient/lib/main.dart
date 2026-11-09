import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_web_plugins/url_strategy.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'app.dart';
import 'core/state/locale_controller.dart';
import 'core/state/session.dart';
import 'data/api/samba_api.dart';
import 'data/local/local_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Fonts ship in assets/fonts. A missing weight is a build error, not a
  // runtime request to fonts.googleapis.com (and a CSP/connectivity failure).
  GoogleFonts.config.allowRuntimeFetching = false;
  usePathUrlStrategy();
  final store = await LocalStore.open();
  final locale = LocaleController.resolveStored(store);
  await initializeDateFormatting(locale.languageCode);
  // A signed-in patient who never touches the toggle still gets server-sent
  // messages in the language the app opened in. Best effort, never blocking.
  unawaited(_reportStoredLanguage(store, locale.languageCode));
  runApp(
    ProviderScope(
      overrides: [
        localStoreProvider.overrideWithValue(store),
        localeControllerProvider.overrideWith(
          (ref) => LocaleController(
            store,
            locale,
            // Keep the API's copy of the language in step, so a renewal
            // reminder arrives in the language the patient reads.
            onChanged: (code) => ref.read(sessionProvider.notifier).saveLanguage(code),
          ),
        ),
      ],
      child: const SambaApp(),
    ),
  );
}

Future<void> _reportStoredLanguage(LocalStore store, String code) async {
  final token = store.get(LocalStore.tokenKey) ?? '';
  if (token.isEmpty) return;
  try {
    await SambaApi(baseUrl: store.get(LocalStore.apiKey), token: token)
        .updateLanguage(code);
  } catch (_) {
    // Offline, or an older API: the local choice still applies.
  }
}
