import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';

class BiometricService {
  BiometricService._();
  static final instance = BiometricService._();

  final _auth = LocalAuthentication();
  static const _enabledKey = 'samba.biometric_enabled';
  static const _identifierKey = 'samba.bio_identifier';
  static const _pinKey = 'samba.bio_pin';
  static const _secure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  Future<bool> get isAvailable async {
    if (kIsWeb) return false;
    try {
      final canCheck = await _auth.canCheckBiometrics;
      final isSupported = await _auth.isDeviceSupported();
      return canCheck || isSupported;
    } catch (_) {
      return false;
    }
  }

  Future<List<BiometricType>> get availableBiometrics async {
    if (kIsWeb) return [];
    try {
      return await _auth.getAvailableBiometrics();
    } catch (_) {
      return [];
    }
  }

  Future<bool> get isEnabled async {
    if (kIsWeb) return false;
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getBool(_enabledKey) ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> enable({
    required String identifier,
    required String pin,
  }) async {
    await _secure.write(key: _identifierKey, value: identifier);
    await _secure.write(key: _pinKey, value: pin);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_enabledKey, true);
  }

  Future<void> disable() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_enabledKey, false);
    try {
      await _secure.delete(key: _identifierKey);
      await _secure.delete(key: _pinKey);
    } catch (_) {}
  }

  Future<({String identifier, String pin})?> authenticate({
    required String reason,
  }) async {
    if (kIsWeb) return null;
    try {
      final ok = await _auth.authenticate(
        localizedReason: reason,
        options: const AuthenticationOptions(
          stickyAuth: true,
          biometricOnly: true,
        ),
      );
      if (!ok) return null;
      final identifier = await _secure.read(key: _identifierKey);
      final pin = await _secure.read(key: _pinKey);
      if (identifier == null || pin == null) return null;
      return (identifier: identifier, pin: pin);
    } catch (_) {
      return null;
    }
  }
}
