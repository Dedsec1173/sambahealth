// Care network endpoints: laboratories, lab bookings, pharmacies near the
// patient, personal reminders, answers to appointment reminders and the
// companion's proactive nudges.
import '../models/models.dart';
import 'samba_api.dart';

Map<String, String> _origin(double? lat, double? lng) => {
  if (lat != null && lng != null) 'lat': lat.toStringAsFixed(5),
  if (lat != null && lng != null) 'lng': lng.toStringAsFixed(5),
};

List<Map<String, dynamic>> _list(dynamic value) => [
  if (value is List)
    for (final item in value)
      if (item is Map) item.cast<String, dynamic>(),
];

extension CareNetworkApi on SambaApi {
  // ----- Laboratories -----

  Future<List<PatientLabOrder>> patientLabOrders() async {
    final json = await getJson('/v1/patient/lab-orders');
    return [
      for (final item in _list(json['labOrders'])) PatientLabOrder.fromJson(item),
    ];
  }

  Future<List<LabExam>> searchLabExams(String query) async {
    final json = await getJson('/v1/labs/exams', {
      if (query.trim().isNotEmpty) 'q': query.trim(),
    });
    return [for (final item in _list(json['exams'])) LabExam.fromJson(item)];
  }

  Future<LabSearchResult> searchLabs({
    List<String> exams = const [],
    String query = '',
    double? lat,
    double? lng,
    String lang = 'en',
  }) async {
    final json = await getJson('/v1/labs/directory', {
      if (exams.isNotEmpty) 'exams': exams.join(','),
      if (query.trim().isNotEmpty) 'q': query.trim(),
      ..._origin(lat, lng),
      'lang': lang,
    });
    final origin = json['origin'];
    return LabSearchResult(
      labs: [for (final item in _list(json['labs'])) LabPlace.fromJson(item)],
      exams: [for (final item in _list(json['exams'])) LabExam.fromJson(item)],
      originSource: origin is Map ? '${origin['source'] ?? ''}' : '',
    );
  }

  Future<LabPlace> labDetail(String id, {double? lat, double? lng}) async {
    final json = await getJson(
      '/v1/labs/directory/${Uri.encodeComponent(id)}',
      _origin(lat, lng),
    );
    return LabPlace.fromJson((json['lab'] as Map).cast<String, dynamic>());
  }

  /// Open collection slots on one day (YYYY-MM-DD), as server instants.
  Future<List<String>> labSlots(String id, String day) async {
    final json = await getJson(
      '/v1/labs/directory/${Uri.encodeComponent(id)}/slots',
      {'date': day},
    );
    return [for (final item in json['slots'] as List? ?? const []) '$item'];
  }

  Future<List<LabBooking>> labBookings() async {
    final json = await getJson('/v1/lab-bookings');
    return [for (final item in _list(json['bookings'])) LabBooking.fromJson(item)];
  }

  Future<LabBooking> bookLab({
    required String labId,
    required String when,
    List<String> exams = const [],
    String? labOrderId,
    String note = '',
    String? idempotencyKey,
  }) async {
    final json = await postJson('/v1/lab-bookings', {
      'labId': labId,
      'when': when,
      if (exams.isNotEmpty) 'exams': exams,
      if (labOrderId != null && labOrderId.isNotEmpty) 'labOrderId': labOrderId,
      if (note.trim().isNotEmpty) 'note': note.trim(),
    }, idempotencyKey: idempotencyKey);
    return LabBooking.fromJson((json['booking'] as Map).cast<String, dynamic>());
  }

  Future<LabBooking> cancelLabBooking(String id) async {
    final json = await postJson(
      '/v1/lab-bookings/${Uri.encodeComponent(id)}/cancel',
      const {},
    );
    return LabBooking.fromJson((json['booking'] as Map).cast<String, dynamic>());
  }

  // ----- Pharmacies and medicines -----

  Future<List<PharmacyOption>> pharmaciesNear({
    String medication = '',
    double? lat,
    double? lng,
    String lang = 'en',
  }) async {
    final json = await getJson('/v1/pharmacies', {
      if (medication.trim().isNotEmpty) 'medication': medication.trim(),
      ..._origin(lat, lng),
      'lang': lang,
    });
    return [
      for (final item in _list(json['pharmacies'])) PharmacyOption.fromJson(item),
    ];
  }

  Future<MedicationLookup> lookupMedication(String name) async {
    final json = await getJson('/v1/medications/lookup', {'q': name});
    return MedicationLookup.fromJson(json);
  }

  /// Renewal request sent to the pharmacy the patient picked near them.
  Future<RefillRequest> requestRefillAt({
    required String recordId,
    String? pharmacyId,
    bool delivery = false,
    String note = '',
    String? idempotencyKey,
  }) async {
    final json = await postJson('/v1/refills', {
      'recordId': recordId,
      if (pharmacyId != null && pharmacyId.isNotEmpty) 'pharmacyId': pharmacyId,
      if (delivery) 'delivery': true,
      if (note.trim().isNotEmpty) 'note': note.trim(),
    }, idempotencyKey: idempotencyKey);
    return refillRequestFromJson(
      (json['refillRequest'] as Map).cast<String, dynamic>(),
    );
  }

  /// Withdraw a refill request the pharmacy has not handled yet.
  Future<void> cancelRefill(String id) async {
    await postJson('/v1/refills/${Uri.encodeComponent(id)}/cancel', const {});
  }

  /// Patient withdraws a refill request and gets the updated request back.
  Future<RefillRequest> cancelRefillAt(String id) async {
    final json = await postJson(
      '/v1/refills/${Uri.encodeComponent(id)}/cancel',
      const {},
    );
    return refillRequestFromJson(
      (json['refillRequest'] as Map).cast<String, dynamic>(),
    );
  }

  /// Which visit reminders the patient wants: any of 14d, 7d, 1d, 2h.
  Future<List<String>> visitReminderLeads() async {
    final json = await getJson('/v1/patient/notification-preferences');
    final prefs = json['preferences'];
    if (prefs is! Map) return const ['14d', '7d', '1d', '2h'];
    if (prefs['appointmentReminders'] == false) return const [];
    return [for (final item in prefs['reminderLeads'] as List? ?? const []) '$item'];
  }

  Future<List<String>> saveVisitReminderLeads(List<String> leads) async {
    final json = await putJson('/v1/patient/notification-preferences', {
      'appointmentReminders': leads.isNotEmpty,
      if (leads.isNotEmpty) 'reminderLeads': leads,
    });
    final prefs = json['preferences'];
    if (prefs is! Map || prefs['appointmentReminders'] == false) return const [];
    return [for (final item in prefs['reminderLeads'] as List? ?? const []) '$item'];
  }

  // ----- In-app notifications (lab updates, refills, reminders) -----

  Future<NotificationFeed> notifications() async {
    final json = await getJson('/v1/patient/notifications');
    return NotificationFeed(
      items: [
        for (final item in _list(json['notifications']))
          PatientNotification.fromJson(item),
      ],
      unread: (json['unread'] as num?)?.toInt() ?? 0,
    );
  }

  Future<void> markNotificationsRead({String id = ''}) async {
    await postJson('/v1/patient/notifications/read', {
      if (id.isNotEmpty) 'id': id,
    });
  }

  // ----- Appointment reminder settings -----

  Future<NotificationPreferences> notificationPreferences() async {
    final json = await getJson('/v1/patient/notification-preferences');
    final prefs = json['preferences'];
    return NotificationPreferences.fromJson(
      prefs is Map ? prefs.cast<String, dynamic>() : const {},
    );
  }

  Future<NotificationPreferences> saveNotificationPreferences(
    NotificationPreferences prefs,
  ) async {
    final json = await putJson('/v1/patient/notification-preferences', {
      'appointmentReminders': prefs.appointmentReminders,
      'reminderLeads': prefs.reminderLeads,
      'quietStart': prefs.quietStart,
      'quietEnd': prefs.quietEnd,
    });
    final saved = json['preferences'];
    return NotificationPreferences.fromJson(
      saved is Map ? saved.cast<String, dynamic>() : const {},
    );
  }

  // ----- Personal reminders -----

  Future<List<PatientReminder>> reminders() async {
    final json = await getJson('/v1/reminders');
    return [
      for (final item in _list(json['reminders'])) PatientReminder.fromJson(item),
    ];
  }

  Future<PatientReminder> createReminder({
    required String text,
    required String time,
    String repeat = 'daily',
    String date = '',
    String kind = 'medication',
  }) async {
    final json = await postJson('/v1/reminders', {
      'text': text,
      'time': time,
      'repeat': repeat,
      if (date.isNotEmpty) 'date': date,
      'kind': kind,
    });
    return PatientReminder.fromJson(
      (json['reminder'] as Map).cast<String, dynamic>(),
    );
  }

  Future<void> deleteReminder(String id) async {
    await deleteJson('/v1/reminders/${Uri.encodeComponent(id)}');
  }

  // ----- Appointment reminders -----

  /// Answer a reminder: `confirm`, or `reschedule` with a Douala wall-clock
  /// time from [doualaWallClock].
  Future<void> respondToAppointment({
    required String appointmentId,
    required String action,
    String? when,
    String note = '',
  }) async {
    await postJson('/v1/appointments/${Uri.encodeComponent(appointmentId)}/respond', {
      'action': action,
      if (when != null && when.isNotEmpty) 'when': when,
      if (note.trim().isNotEmpty) 'note': note.trim(),
    });
  }

  // ----- Companion -----

  Future<List<CompanionNudge>> companionNudges() async {
    final json = await getJson('/v1/companion/nudges');
    return [
      for (final item in _list(json['nudges'])) CompanionNudge.fromJson(item),
    ];
  }
}
