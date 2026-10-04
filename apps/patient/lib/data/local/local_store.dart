import 'package:shared_preferences/shared_preferences.dart';

class LocalStore {
  LocalStore(this._prefs);

  final SharedPreferences _prefs;

  static const sessionKey = 'samba.session';
  static const walletKey = 'samba.wallet';
  static const apiKey = 'samba.api';
  static const tokenKey = 'samba.token';

  static Future<LocalStore> open() async {
    return LocalStore(await SharedPreferences.getInstance());
  }

  String? get(String key) => _prefs.getString(key);

  Future<void> set(String key, String value) => _prefs.setString(key, value);

  Future<void> remove(String key) => _prefs.remove(key);
}
