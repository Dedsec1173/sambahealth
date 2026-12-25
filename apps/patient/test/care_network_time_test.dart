import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:samba_health/data/api/samba_api.dart';
import 'package:samba_health/data/models/care_network.dart';
import 'package:samba_health/data/models/models.dart';

AppointmentSlot _slot({
  String id = 'a-1',
  required DateTime when,
  String status = 'approved',
  String reason = 'Consultation',
}) =>
    AppointmentSlot(
      id: id,
      facility: 'Clinic',
      clinician: 'Dr Test',
      when: when,
      reason: reason,
      status: status,
    );

void main() {
  test('Douala wall-clock booking time becomes the UTC instant sent to the API', () {
    final picked = DateTime(2026, 12, 24, 14, 0);
    expect(
      doualaWallClockToUtc(picked),
      DateTime.utc(2026, 12, 24, 13, 0),
    );
  });

  test('server instants display in Douala time and clinic slots keep Douala fields', () {
    final instant = DateTime.utc(2026, 12, 24, 13, 0);
    final shown = doualaDisplay(instant);
    expect(shown.hour, 14);
    expect(shown.minute, 0);

    final naive = parseClinicWallClock('2026-12-24T14:00');
    expect(naive, isNotNull);
    expect(naive!.hour, 14);
    expect(naive.minute, 0);

    final utcSlot = parseClinicWallClock('2026-12-24T13:00:00.000Z');
    expect(utcSlot, isNotNull);
    expect(utcSlot!.hour, 14);
    expect(utcSlot.minute, 0);
  });

  test('a past, cancelled or empty visit is not an upcoming appointment', () {
    final now = DateTime.utc(2026, 12, 21, 10, 0);

    expect(
      appointmentIsUpcoming(
        _slot(when: DateTime.utc(2026, 12, 14, 9, 0)),
        now: now,
      ),
      isFalse,
      reason: 'a past visit must not show as the next appointment',
    );
    expect(
      appointmentIsUpcoming(
        _slot(
          when: DateTime.utc(2026, 12, 24, 13, 0),
          status: 'cancelled',
        ),
        now: now,
      ),
      isFalse,
    );
    expect(
      appointmentIsUpcoming(
        _slot(
          when: DateTime.utc(2026, 12, 24, 13, 0),
          status: 'declined',
        ),
        now: now,
      ),
      isFalse,
    );
    expect(
      appointmentIsUpcoming(
        _slot(
          id: 'none',
          when: DateTime.utc(2026, 12, 24, 13, 0),
          status: 'none',
          reason: 'No appointment booked',
        ),
        now: now,
      ),
      isFalse,
    );
  });

  test('a future declined request stays visible but is not an upcoming visit', () {
    final now = DateTime.utc(2026, 12, 21, 10, 0);
    final slot = AppointmentSlot(
      id: 'a-declined',
      facility: 'Clinic',
      clinician: 'Dr Test',
      when: DateTime.utc(2026, 12, 28, 9, 0),
      reason: 'Consultation',
      status: 'declined',
      declineReason: 'Doctor is away',
    );
    expect(appointmentIsUpcoming(slot, now: now), isFalse);
    expect(appointmentIsDeclined(slot, now: now), isTrue);
    expect(slot.isDeclined, isTrue);
  });

  test('a lab booking keeps the server UTC instant and shows Douala time', () {
    final booking = LabBooking.fromJson({
      'id': 'b-1',
      'labId': 'lab-1',
      'labName': 'Test Lab',
      'when': '2026-12-24T06:00:00.000Z',
    });
    expect(booking.when, isNotNull);
    expect(booking.when!.isUtc, isTrue);
    final shown = doualaDisplay(booking.when!);
    expect(shown.day, 24);
    expect(shown.hour, 7);
    expect(shown.minute, 0);
  });

  test('a future negotiating visit stays upcoming and waiting', () {
    final now = DateTime.utc(2026, 12, 21, 10, 0);
    final slot = _slot(
      when: DateTime.utc(2026, 12, 24, 13, 0),
      status: 'negotiating',
    );
    expect(appointmentIsUpcoming(slot, now: now), isTrue);
    expect(slot.isNegotiating, isTrue);
  });

  test('the API sends Douala booking time as UTC, accepts a proposal and cancels', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final calls = <Map<String, dynamic>>[];
    server.listen((request) async {
      final raw = await utf8.decoder.bind(request).join();
      final body = raw.isEmpty
          ? <String, dynamic>{}
          : jsonDecode(raw) as Map<String, dynamic>;
      calls.add({
        'method': request.method,
        'path': request.uri.path,
        'body': body,
      });
      final cancelled = request.uri.path.endsWith('/cancel');
      request.response.headers.contentType = ContentType.json;
      request.response.write(
        jsonEncode({
          'appointment': {
            'id': 'a-1',
            'facility': 'Clinic',
            'clinician': 'Dr Test',
            'when': '2026-12-24T13:00:00.000Z',
            'reason': 'Consultation',
            'status': cancelled ? 'cancelled' : 'negotiating',
          },
          'threadId': 'th-677000876-clin-test',
          'policy': '',
        }),
      );
      await request.response.close();
    });
    try {
      final api = SambaApi(
        baseUrl: 'http://127.0.0.1:${server.port}',
        token: 'tok-1',
      );
      await api.bookAppointment(
        clinicianId: 'clin-test',
        when: DateTime(2026, 12, 24, 14, 0),
        reason: 'Consultation',
      );
      expect(calls.last['body']['when'], '2026-12-24T13:00:00.000Z');

      await api.negotiateAppointment(appointmentId: 'a-1', action: 'confirm');
      expect(calls.last['path'], '/v1/appointments/a-1/negotiate');
      expect(calls.last['body']['action'], 'confirm');

      final cancelled = await api.cancelAppointment('a-1');
      expect(calls.last['method'], 'POST');
      expect(calls.last['path'], '/v1/appointments/a-1/cancel');
      expect(cancelled.status, 'cancelled');
    } finally {
      await server.close(force: true);
    }
  });
}
