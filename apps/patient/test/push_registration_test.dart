import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/core/platform/push_service.dart';
import 'package:samba_health/core/state/session.dart';
import 'package:samba_health/data/api/samba_api.dart';
import 'package:samba_health/data/local/local_store.dart';
import 'package:samba_health/data/models/models.dart';

class _FakeApi extends SambaApi {
  _FakeApi() : super(baseUrl: 'http://127.0.0.1:1');

  final registered = <String>[];
  final removed = <String>[];

  @override
  Future<bool> ping() async => false;

  @override
  Future<void> logout() async {}

  @override
  Future<void> registerPushToken({
    required String token,
    required String platform,
  }) async {
    registered.add('$platform:$token');
  }

  @override
  Future<void> removePushToken(String token) async {
    removed.add(token);
  }

  WalletPayload _payload() {
    final patient = PatientProfile(
      sambaId: 'SH-TEST',
      fullName: 'Test Patient',
      phone: '677000123',
      birthDate: DateTime(1990, 1, 1),
      city: 'Douala',
      bloodType: 'O+',
      allergies: const [],
      conditions: const [],
    );
    return WalletPayload(
      records: const [],
      grants: const [],
      logs: const [],
      appointment: AppointmentSlot(
        id: 'none',
        facility: '',
        clinician: '',
        when: DateTime.utc(2026, 1, 1),
        reason: '',
        status: 'none',
      ),
      patient: patient,
    );
  }

  @override
  Future<WalletPayload> fetchWallet() async => _payload();

  @override
  Future<AuthResult> login({
    required String identifier,
    required String pin,
  }) async {
    final wallet = _payload();
    return AuthResult(token: 'tok-1', patient: wallet.patient!, wallet: wallet);
  }
}

class _FakePush implements PushRegistrar {
  _FakePush(this.credentials);

  PushCredentials? credentials;
  final _refresh = StreamController<PushCredentials>.broadcast();

  @override
  bool get isConfigured => true;

  @override
  Future<PushCredentials?> requestToken() async => credentials;

  @override
  Stream<PushCredentials> get onTokenRefresh => _refresh.stream;

  void emit(PushCredentials next) {
    credentials = next;
    _refresh.add(next);
  }

  @override
  Future<void> dispose() async {
    if (!_refresh.isClosed) await _refresh.close();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});

  Future<(SessionNotifier, _FakeApi, _FakePush)> buildSession() async {
    SharedPreferences.setMockInitialValues({});
    final store = await LocalStore.open();
    final api = _FakeApi();
    final wallet = WalletController(store: store, api: api);
    final push = _FakePush(
      const PushCredentials(token: 'fcm-token-1234567890', platform: 'android'),
    );
    final session = SessionNotifier(wallet, store, push: push);
    await Future<void>.delayed(Duration.zero);
    return (session, api, push);
  }

  test('sign-in registers the device token and sign-out removes it', () async {
    final (session, api, push) = await buildSession();

    await session.signIn(identifier: '677000123', pin: '123456');
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(api.registered, ['android:fcm-token-1234567890']);

    push.emit(
      const PushCredentials(
        token: 'fcm-token-refreshed-999',
        platform: 'android',
      ),
    );
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(api.removed, ['fcm-token-1234567890']);
    expect(api.registered.last, 'android:fcm-token-refreshed-999');

    session.signOut();
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(api.removed.last, 'fcm-token-refreshed-999');
    expect(session.state.signedIn, isFalse);
    session.dispose();
  });

  test('a restored session registers the device token too', () async {
    SharedPreferences.setMockInitialValues({
      LocalStore.tokenKey: 'tok-123',
      LocalStore.sessionKey: jsonEncode({
        'onboarded': true,
        'registered': true,
        'signedIn': true,
        'offline': false,
        'fullName': 'Test Patient',
        'phone': '677000123',
        'token': 'tok-123',
      }),
    });
    final store = await LocalStore.open();
    final api = _FakeApi();
    final wallet = WalletController(store: store, api: api);
    final push = _FakePush(
      const PushCredentials(token: 'fcm-token-restored-123', platform: 'ios'),
    );
    final session = SessionNotifier(wallet, store, push: push);
    await Future<void>.delayed(const Duration(milliseconds: 40));

    expect(session.state.signedIn, isTrue);
    expect(api.registered, ['ios:fcm-token-restored-123']);

    session.signOut();
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(api.removed, contains('fcm-token-restored-123'));
    expect(session.state.token, isEmpty);
    session.dispose();
  });
}
