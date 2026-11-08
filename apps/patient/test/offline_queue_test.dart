import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:samba_health/core/state/session.dart';
import 'package:samba_health/data/api/samba_api.dart';
import 'package:samba_health/data/local/local_store.dart';
import 'package:samba_health/data/models/models.dart';

class _QueuedApi extends SambaApi {
  _QueuedApi() : super(baseUrl: 'http://127.0.0.1:1');

  final sent = <Map<String, dynamic>>[];

  @override
  Future<bool> ping() async => false;

  @override
  Future<WalletPayload> fetchWallet() async => WalletPayload.fromJson({});

  @override
  Future<WalletPayload> updateProfile({
    required String fullName,
    required DateTime birthDate,
    required String city,
    required String bloodType,
    required String sex,
    required List<String> allergies,
    required List<String> conditions,
    required String emergencyContactName,
    required String emergencyContactPhone,
    String? photoBase64,
    bool clearPhoto = false,
    String? idempotencyKey,
  }) async {
    sent.add({
      'kind': 'profile',
      'key': idempotencyKey,
      'fullName': fullName,
      'allergies': allergies,
    });
    return WalletPayload.fromJson({
      'patient': {'fullName': fullName},
      'records': [],
      'consents': [],
      'logs': [],
    });
  }

  @override
  Future<ThreadMessage> sendMessage({
    required String body,
    String? clinicianId,
    String? threadId,
    String? patientPhone,
    String? idempotencyKey,
  }) async {
    sent.add({'kind': 'message', 'key': idempotencyKey, 'body': body});
    return ThreadMessage(
      id: 'm-1',
      sender: 'patient',
      body: body,
      createdAt: DateTime(2026, 1, 1),
    );
  }

  @override
  Future<BookAppointmentResult> bookAppointment({
    required String clinicianId,
    required DateTime when,
    required String reason,
    String? idempotencyKey,
  }) async {
    sent.add({'kind': 'appointment', 'key': idempotencyKey});
    return BookAppointmentResult(
      appointment: AppointmentSlot(
        id: 'a-1',
        facility: 'Clinic',
        clinician: 'Dr Test',
        when: when,
        reason: reason,
      ),
      threadId: 't-1',
      policy: 'Sent',
    );
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<(LocalStore, _QueuedApi, WalletController)> buildWallet() async {
    SharedPreferences.setMockInitialValues({
      LocalStore.tokenKey: 'tok-123',
      LocalStore.sessionKey: jsonEncode({
        'onboarded': true,
        'registered': true,
        'signedIn': true,
        'offline': false,
        'fullName': 'Awa Nkeng',
        'phone': '677000123',
        'token': 'tok-123',
      }),
    });
    final store = await LocalStore.open();
    final api = _QueuedApi();
    final wallet = WalletController(store: store, api: api);
    await Future<void>.delayed(Duration.zero);
    return (store, api, wallet);
  }

  test('an unreachable API queues a message and returns a pending copy', () async {
    final (_, api, wallet) = await buildWallet();

    final message = await wallet.sendMessage(
      body: 'Hello doctor',
      clinicianId: 'c-1',
    );

    expect(message.meta['pending'], true);
    expect(message.body, 'Hello doctor');
    expect(wallet.state.queue.single.kind, 'message');
    expect(api.sent, isEmpty);
  });

  test('a profile edit is applied locally and queued', () async {
    final (_, api, wallet) = await buildWallet();

    final patient = await wallet.updateProfileOnApi(
      fullName: 'Awa Nkeng M.',
      birthDate: DateTime(1990, 1, 2),
      city: 'Douala',
      bloodType: 'O+',
      sex: 'female',
      allergies: const ['Penicillin'],
      conditions: const [],
      emergencyContactName: 'Paul',
      emergencyContactPhone: '677000999',
    );

    expect(patient.fullName, 'Awa Nkeng M.');
    expect(wallet.state.patient?.fullName, 'Awa Nkeng M.');
    expect(wallet.state.patient?.allergies, ['Penicillin']);
    final item = wallet.state.queue.single;
    expect(item.kind, 'profile');
    expect(item.payload['allergies'], ['Penicillin']);
    expect(item.payload['birthDate'], startsWith('1990-01-02'));
    expect(api.sent, isEmpty);
  });

  test('an appointment request is queued as pending, not confirmed', () async {
    final (_, api, wallet) = await buildWallet();
    final when = DateTime(2026, 12, 1, 10, 30);

    final result = await wallet.bookAppointment(
      clinicianId: 'c-1',
      when: when,
      reason: 'Checkup',
      clinicianName: 'Dr Awa',
    );

    expect(result.appointment.status, 'pending');
    expect(result.appointment.clinician, 'Dr Awa');
    expect(result.appointment.when, when);
    expect(result.threadId, isEmpty);
    expect(wallet.state.queue.single.kind, 'appointment');
    expect(api.sent, isEmpty);
  });

  test('a plain refresh keeps queued items', () async {
    final (_, _, wallet) = await buildWallet();
    await wallet.sendMessage(body: 'Hello', clinicianId: 'c-1');

    await wallet.refreshFromApi();

    expect(wallet.state.queue, hasLength(1));
  });

  test('replay sends each queued write with its stored key and clears it', () async {
    final (_, api, wallet) = await buildWallet();
    await wallet.sendMessage(body: 'Hello', clinicianId: 'c-1');
    await wallet.updateProfileOnApi(
      fullName: 'Awa Nkeng M.',
      birthDate: DateTime(1990, 1, 2),
      city: 'Douala',
      bloodType: 'O+',
      sex: 'female',
      allergies: const ['Penicillin'],
      conditions: const [],
      emergencyContactName: 'Paul',
      emergencyContactPhone: '677000999',
    );
    final keys = [for (final item in wallet.state.queue) item.idempotencyKey];
    expect(keys, hasLength(2));

    await wallet.replayAndRefresh();

    expect([for (final call in api.sent) call['kind']], ['message', 'profile']);
    expect([for (final call in api.sent) call['key']], keys);
    expect(wallet.state.queue, isEmpty);
  });
}
