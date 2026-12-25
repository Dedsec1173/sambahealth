import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/core/state/session.dart';
import 'package:samba_health/data/api/samba_api.dart';
import 'package:samba_health/data/local/local_store.dart';

class _RecordingApi extends SambaApi {
  _RecordingApi() : super(baseUrl: 'http://127.0.0.1:1');

  final calls = <String>[];
  final tokens = <String>[];

  @override
  Future<bool> ping() async => false;

  @override
  Future<void> logout() async {
    calls.add('logout');
    tokens.add(token);
  }

  @override
  Future<void> revokeAllSessions() async {
    calls.add('revoke-all');
    tokens.add(token);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  // LocalStore keeps the token in secure storage; without a mock the plugin
  // channel has no implementation in a plain Dart test.
  FlutterSecureStorage.setMockInitialValues({});

  Future<(LocalStore, _RecordingApi, WalletController)> buildWallet({
    bool signedIn = false,
  }) async {
    SharedPreferences.setMockInitialValues({
      LocalStore.tokenKey: 'tok-123',
      if (signedIn)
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
    final api = _RecordingApi();
    final wallet = WalletController(store: store, api: api);
    await Future<void>.delayed(Duration.zero);
    return (store, api, wallet);
  }

  test('endSession revokes only the current session by default', () async {
    final (_, api, wallet) = await buildWallet();

    await wallet.endSession();
    await wallet.endSession(everywhere: true);

    expect(api.calls, ['logout', 'revoke-all']);
    expect(api.tokens, ['tok-123', 'tok-123']);
  });

  test('signOut revokes with the live token, then clears local state', () async {
    final (store, api, wallet) = await buildWallet(signedIn: true);
    final session = SessionNotifier(wallet, store);
    await Future<void>.delayed(Duration.zero);

    session.signOut();
    await Future<void>.delayed(Duration.zero);

    expect(api.calls, ['logout']);
    expect(api.tokens, ['tok-123']);
    expect(store.get(LocalStore.tokenKey), isNull);
    expect(session.state.signedIn, isFalse);
    expect(session.state.token, isEmpty);
    expect(session.state.phone, isEmpty, reason: "another user must not see the previous phone on the PIN screen");
    expect(session.state.fullName, isEmpty);
  });

  test('signOut everywhere uses the revoke-all endpoint', () async {
    final (store, api, wallet) = await buildWallet(signedIn: true);
    final session = SessionNotifier(wallet, store);
    await Future<void>.delayed(Duration.zero);

    session.signOut(everywhere: true);
    await Future<void>.delayed(Duration.zero);

    expect(api.calls, ['revoke-all']);
    expect(store.get(LocalStore.tokenKey), isNull);
    expect(session.state.signedIn, isFalse);
  });
}
