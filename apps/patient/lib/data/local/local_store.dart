import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

class LocalStore {
  LocalStore._(this._prefs, this._secureCache);

  final SharedPreferences _prefs;

  // In-memory cache of values from secure storage, loaded at open().
  final Map<String, String> _secureCache;

  static const sessionKey = 'samba.session';
  static const walletKey = 'samba.wallet';
  static const apiKey = 'samba.api';
  static const tokenKey = 'samba.token';

  static const _secureKeys = {sessionKey, tokenKey};

  static const _secure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  static Future<LocalStore> open() async {
    final prefs = await SharedPreferences.getInstance();
    final cache = <String, String>{};

    if (!kIsWeb) {
      for (final key in _secureKeys) {
        // Migrate plaintext values from SharedPreferences on first run.
        final legacy = prefs.getString(key);
        if (legacy != null) {
          try {
            await _secure.write(key: key, value: legacy);
            await prefs.remove(key);
          } catch (_) {
            cache[key] = legacy;
            continue;
          }
        }
        try {
          final value = await _secure.read(key: key);
          if (value != null) cache[key] = value;
        } catch (_) {}
      }
    } else {
      // Web: FlutterSecureStorage falls back to localStorage anyway,
      // so just keep using SharedPreferences there.
      for (final key in _secureKeys) {
        final value = prefs.getString(key);
        if (value != null) cache[key] = value;
      }
    }

    return LocalStore._(prefs, cache);
  }

  String? get(String key) {
    if (_secureKeys.contains(key)) return _secureCache[key];
    return _prefs.getString(key);
  }

  Future<void> set(String key, String value) async {
    if (_secureKeys.contains(key)) {
      _secureCache[key] = value;
      if (!kIsWeb) {
        await _secure.write(key: key, value: value);
        return;
      }
    }
    await _prefs.setString(key, value);
  }

  Future<void> remove(String key) async {
    if (_secureKeys.contains(key)) {
      _secureCache.remove(key);
      if (!kIsWeb) {
        await _secure.delete(key: key);
        return;
      }
    }
    await _prefs.remove(key);
  }
}
