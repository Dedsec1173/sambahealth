import 'package:flutter_test/flutter_test.dart';

import 'package:samba_health/data/models/care_network.dart';
import 'package:samba_health/features/companion/companion_table.dart';

LabBooking _booking({
  required String id,
  required String status,
  DateTime? when,
}) =>
    LabBooking(
      id: id,
      labId: 'lab-1',
      labName: 'QA Lab',
      labAddress: 'Rue 1',
      labPhone: '677000000',
      exams: const [],
      status: status,
      when: when,
    );

void main() {
  test('markdown pipe rows become table cells instead of raw text', () {
    expect(
      companionTableCells('| Pharmacy | Price | Hours |'),
      ['Pharmacy', 'Price', 'Hours'],
    );
    expect(companionTableCells('| Akwa Central | 5 500 FCFA | 08:00–20:00 |'), [
      'Akwa Central',
      '5 500 FCFA',
      '08:00–20:00',
    ]);
    expect(
      isCompanionTableSeparator(companionTableCells('|---|---|---|')!),
      isTrue,
    );
    expect(companionTableCells('A short sentence without pipes'), isNull);
  });

  test('the next upcoming active lab booking is shown on Home', () {
    final now = DateTime.utc(2026, 12, 25, 18, 0);
    final confirmed = _booking(
      id: 'later',
      status: 'confirmed',
      when: DateTime.utc(2026, 12, 26, 6, 0),
    );
    final cancelled = _booking(
      id: 'cancelled',
      status: 'cancelled',
      when: DateTime.utc(2026, 12, 26, 5, 0),
    );
    final past = _booking(
      id: 'past',
      status: 'confirmed',
      when: DateTime.utc(2026, 12, 24, 8, 0),
    );
    expect(
      nextUpcomingLabBooking([cancelled, past, confirmed], now: now)?.id,
      'later',
    );
    expect(
      nextUpcomingLabBooking([cancelled, past], now: now),
      isNull,
    );
  });
}
