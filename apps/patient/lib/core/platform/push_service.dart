import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

/// Firebase project settings supplied at build time:
///
///   flutter run --dart-define=FIREBASE_API_KEY=... \
///     --dart-define=FIREBASE_APP_ID=... \
///     --dart-define=FIREBASE_MESSAGING_SENDER_ID=... \
///     --dart-define=FIREBASE_PROJECT_ID=...
///
/// The values come from the Firebase console (Project settings > Your apps).
/// They are public client identifiers, not server secrets.
class PushConfig {
  const PushConfig({
    this.apiKey = '',
    this.appId = '',
    this.messagingSenderId = '',
    this.projectId = '',
    this.authDomain = '',
    this.storageBucket = '',
    this.iosBundleId = '',
    this.webVapidKey = '',
  });

  static const fromEnvironment = PushConfig(
    apiKey: String.fromEnvironment('FIREBASE_API_KEY'),
    appId: String.fromEnvironment('FIREBASE_APP_ID'),
    messagingSenderId: String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID'),
    projectId: String.fromEnvironment('FIREBASE_PROJECT_ID'),
    authDomain: String.fromEnvironment('FIREBASE_AUTH_DOMAIN'),
    storageBucket: String.fromEnvironment('FIREBASE_STORAGE_BUCKET'),
    iosBundleId: String.fromEnvironment('FIREBASE_IOS_BUNDLE_ID'),
    webVapidKey: String.fromEnvironment('FIREBASE_WEB_VAPID_KEY'),
  );

  final String apiKey;
  final String appId;
  final String messagingSenderId;
  final String projectId;
  final String authDomain;
  final String storageBucket;
  final String iosBundleId;
  final String webVapidKey;

  bool get isConfigured =>
      apiKey.isNotEmpty &&
      appId.isNotEmpty &&
      messagingSenderId.isNotEmpty &&
      projectId.isNotEmpty;

  FirebaseOptions get options => FirebaseOptions(
    apiKey: apiKey,
    appId: appId,
    messagingSenderId: messagingSenderId,
    projectId: projectId,
    authDomain: authDomain.isEmpty ? null : authDomain,
    storageBucket: storageBucket.isEmpty ? null : storageBucket,
    iosBundleId: iosBundleId.isEmpty ? null : iosBundleId,
  );
}

class PushCredentials {
  const PushCredentials({required this.token, required this.platform});

  final String token;
  final String platform;
}

/// Device push registration boundary, so the session logic is testable
/// without loading the Firebase plugins.
abstract class PushRegistrar {
  bool get isConfigured;
  Future<PushCredentials?> requestToken();
  Stream<PushCredentials> get onTokenRefresh;
  Future<void> dispose();
}

class FirebasePushRegistrar implements PushRegistrar {
  FirebasePushRegistrar({
    PushConfig config = PushConfig.fromEnvironment,
    this.requestPermission = true,
  }) : _config = config;

  final PushConfig _config;
  final bool requestPermission;
  final StreamController<PushCredentials> _refresh =
      StreamController<PushCredentials>.broadcast();
  StreamSubscription<String>? _refreshSub;
  Future<void>? _setup;
  bool _ready = false;

  @override
  bool get isConfigured {
    if (!_config.isConfigured) return false;
    // Web push also needs a service worker at web/firebase-messaging-sw.js.
    // The mobile apps register without that file.
    if (kIsWeb) return _config.webVapidKey.isNotEmpty;
    return defaultTargetPlatform == TargetPlatform.android ||
        defaultTargetPlatform == TargetPlatform.iOS;
  }

  String get _platformName {
    if (kIsWeb) return 'web';
    return defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
  }

  Future<void> _ensureReady() {
    return _setup ??= _setupFirebase();
  }

  Future<void> _setupFirebase() async {
    if (!isConfigured) return;
    if (Firebase.apps.isEmpty) {
      await Firebase.initializeApp(options: _config.options);
    }
    final messaging = FirebaseMessaging.instance;
    if (!kIsWeb &&
        (defaultTargetPlatform == TargetPlatform.iOS ||
            defaultTargetPlatform == TargetPlatform.macOS)) {
      await messaging.setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );
    }
    _refreshSub ??= messaging.onTokenRefresh.listen((token) {
      if (token.trim().isEmpty) return;
      _refresh.add(PushCredentials(token: token, platform: _platformName));
    });
    _ready = true;
  }

  Future<String?> _readToken(FirebaseMessaging messaging) async {
    final vapid = kIsWeb ? _config.webVapidKey : null;
    // iOS can return null until APNs registration finishes; retry briefly so
    // the first sign-in still stores a token.
    for (var attempt = 0; attempt < 4; attempt++) {
      final token = await messaging.getToken(vapidKey: vapid);
      if (token != null && token.trim().isNotEmpty) return token;
      await Future<void>.delayed(const Duration(seconds: 1));
    }
    return null;
  }

  @override
  Future<PushCredentials?> requestToken() async {
    if (!isConfigured) return null;
    try {
      await _ensureReady();
      if (!_ready) return null;
      final messaging = FirebaseMessaging.instance;
      if (requestPermission) {
        final settings = await messaging.requestPermission(
          alert: true,
          badge: true,
          sound: true,
        );
        if (settings.authorizationStatus == AuthorizationStatus.denied ||
            settings.authorizationStatus == AuthorizationStatus.notDetermined) {
          return null;
        }
      }
      final token = await _readToken(messaging);
      if (token == null || token.trim().isEmpty) return null;
      return PushCredentials(token: token.trim(), platform: _platformName);
    } catch (_) {
      // Missing Firebase project, no network, or the platform refused the
      // registration: the app still works, it just has no push device yet.
      return null;
    }
  }

  @override
  Stream<PushCredentials> get onTokenRefresh => _refresh.stream;

  @override
  Future<void> dispose() async {
    await _refreshSub?.cancel();
    _refreshSub = null;
    if (!_refresh.isClosed) await _refresh.close();
  }
}
