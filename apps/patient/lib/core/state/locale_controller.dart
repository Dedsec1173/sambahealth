import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';

import '../../data/local/local_store.dart';

const localePrefKey = 'samba.locale';

class LocaleController extends StateNotifier<Locale> {
  LocaleController(
    this._store,
    Locale initial, {
    Future<void> Function(String code)? onChanged,
  })  : _onChanged = onChanged,
        super(initial);

  final LocalStore _store;

  /// Reports the chosen code to the API so server-sent messages match it.
  /// Optional: the app works offline and in tests without a backend.
  final Future<void> Function(String code)? _onChanged;

  static Locale resolveStored(LocalStore store) {
    final raw = store.get(localePrefKey)?.trim().toLowerCase();
    if (raw == 'fr') return const Locale('fr');
    if (raw == 'en') return const Locale('en');
    // Samba Health is French-first: with no saved choice the app opens in
    // French, whatever the browser or phone language. English stays one tap
    // away and is remembered once chosen.
    return const Locale('fr');
  }

  Future<void> setLocale(Locale locale) async {
    final code = locale.languageCode.toLowerCase() == 'fr' ? 'fr' : 'en';
    final next = Locale(code);
    if (state == next) return;
    await initializeDateFormatting(code);
    await _store.set(localePrefKey, code);
    state = next;
    // Fire and forget: switching language must never wait on the network.
    final report = _onChanged;
    if (report != null) unawaited(report(code));
  }

  Future<void> toggle() async {
    await setLocale(
      state.languageCode == 'fr' ? const Locale('en') : const Locale('fr'),
    );
  }
}

final localeControllerProvider =
    StateNotifierProvider<LocaleController, Locale>((ref) {
  throw UnimplementedError('localeControllerProvider must be overridden');
});
