// Models for the care network: laboratories, lab bookings, pharmacies near
// the patient, personal reminders and the AI companion's actions and nudges.
// Parsed leniently: a missing field never throws.

String _s(dynamic value) => value == null ? '' : '$value';

double? _d(dynamic value) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value);
  return null;
}

int? _i(dynamic value) {
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value);
  return null;
}

DateTime? _date(dynamic value) {
  if (value == null) return null;
  // Keep the server's UTC instant: callers shift it to Douala time once.
  // Calling toLocal() here showed visits in the device time zone instead.
  return DateTime.tryParse('$value');
}

Map<String, dynamic> _map(dynamic value) {
  if (value is Map<String, dynamic>) return value;
  if (value is Map) return value.cast<String, dynamic>();
  return const <String, dynamic>{};
}

List<Map<String, dynamic>> _maps(dynamic value) {
  if (value is! List) return const [];
  return [
    for (final item in value)
      if (item is Map) item.cast<String, dynamic>(),
  ];
}

/// Format an amount in CFA francs: 7000 -> "7 000 FCFA".
String formatFcfa(int? amount) {
  if (amount == null) return '';
  final digits = amount.abs().toString();
  final buffer = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buffer.write(' ');
    buffer.write(digits[i]);
  }
  return '${amount < 0 ? '-' : ''}$buffer FCFA';
}

String formatDistance(double? km) {
  if (km == null) return '';
  if (km < 1) return '${(km * 1000).round()} m';
  return '${km.toStringAsFixed(km < 10 ? 1 : 0)} km';
}

/// A catalog exam (NFS, glycémie...).
class LabExam {
  const LabExam({
    required this.code,
    required this.name,
    required this.nameFr,
    this.sample = '',
    this.fasting = false,
    this.price,
    this.turnaroundHours,
  });

  final String code;
  final String name;
  final String nameFr;
  final String sample;
  final bool fasting;
  final int? price;
  final int? turnaroundHours;

  String label(bool fr) => fr && nameFr.isNotEmpty ? nameFr : name;

  factory LabExam.fromJson(Map<String, dynamic> json) {
    return LabExam(
      code: _s(json['code']),
      name: _s(json['name']),
      nameFr: _s(json['nameFr']),
      sample: _s(json['sample']),
      fasting: json['fasting'] == true,
      price: _i(json['price']),
      turnaroundHours: _i(json['turnaroundHours']),
    );
  }
}

/// A laboratory in the directory, with its distance from the patient.
class LabPlace {
  const LabPlace({
    required this.id,
    required this.name,
    required this.bookable,
    required this.address,
    required this.city,
    required this.phone,
    required this.hoursLabel,
    required this.exams,
    this.lat,
    this.lng,
    this.distanceKm,
    this.homeCollection = false,
    this.covers = const <String>[],
    this.missing = const <String>[],
    this.totalPrice,
  });

  final String id;
  final String name;
  final bool bookable;
  final String address;
  final String city;
  final String phone;
  final String hoursLabel;
  final List<LabExam> exams;
  final double? lat;
  final double? lng;
  final double? distanceKm;
  final bool homeCollection;
  final List<String> covers;
  final List<String> missing;
  final int? totalPrice;

  bool get coversAll => missing.isEmpty;

  factory LabPlace.fromJson(Map<String, dynamic> json) {
    return LabPlace(
      id: _s(json['id']),
      name: _s(json['name']),
      bookable: json['bookable'] == true,
      address: _s(json['address']),
      city: _s(json['city']),
      phone: _s(json['phone']),
      hoursLabel: _s(json['hoursLabel']),
      exams: [for (final item in _maps(json['exams'])) LabExam.fromJson(item)],
      lat: _d(json['lat']),
      lng: _d(json['lng']),
      distanceKm: _d(json['distanceKm']),
      homeCollection: json['homeCollection'] == true,
      covers: [for (final item in json['covers'] as List? ?? const []) '$item'],
      missing: [
        for (final item in json['missing'] as List? ?? const []) '$item',
      ],
      totalPrice: _i(json['totalPrice']),
    );
  }
}

class LabSearchResult {
  const LabSearchResult({
    required this.labs,
    required this.exams,
    this.originSource = '',
  });

  final List<LabPlace> labs;
  final List<LabExam> exams;

  /// 'gps', 'city' or '' when the server could not place the patient.
  final String originSource;
}

/// A sample-collection booking at a laboratory.
class LabBooking {
  const LabBooking({
    required this.id,
    required this.labId,
    required this.labName,
    required this.labAddress,
    required this.labPhone,
    required this.exams,
    required this.status,
    this.when,
    this.totalPrice,
    this.labOrderId,
    this.prescriberName = '',
    this.resultRecordId,
    this.reportId,
  });

  final String id;
  final String labId;
  final String labName;
  final String labAddress;
  final String labPhone;
  final List<LabExam> exams;
  final String status;
  final DateTime? when;
  final int? totalPrice;
  final String? labOrderId;
  final String prescriberName;
  final String? resultRecordId;
  final String? reportId;

  bool get isActive =>
      status == 'requested' ||
      status == 'confirmed' ||
      status == 'sample_received';
  bool get canCancel => status == 'requested' || status == 'confirmed';

  factory LabBooking.fromJson(Map<String, dynamic> json) {
    final order = _s(json['labOrderId']);
    final record = _s(json['resultRecordId']);
    final report = _s(json['reportId']);
    return LabBooking(
      id: _s(json['id']),
      labId: _s(json['labId']),
      labName: _s(json['labName']),
      labAddress: _s(json['labAddress']),
      labPhone: _s(json['labPhone']),
      exams: [for (final item in _maps(json['exams'])) LabExam.fromJson(item)],
      status: _s(json['status']).isEmpty ? 'requested' : _s(json['status']),
      when: _date(json['when']),
      totalPrice: _i(json['totalPrice']),
      labOrderId: order.isEmpty ? null : order,
      prescriberName: _s(json['prescriberName']),
      resultRecordId: record.isEmpty ? null : record,
      reportId: report.isEmpty ? null : report,
    );
  }
}

/// The next active lab sample visit still ahead of [now], earliest first.
LabBooking? nextUpcomingLabBooking(
  Iterable<LabBooking> bookings, {
  DateTime? now,
}) {
  final at = (now ?? DateTime.now()).toUtc();
  final active = bookings.where((booking) {
    final when = booking.when;
    return when != null && booking.isActive && when.toUtc().isAfter(at);
  }).toList()
    ..sort((a, b) => a.when!.compareTo(b.when!));
  return active.isEmpty ? null : active.first;
}

/// A test the doctor ordered, as the patient sees it.
class PatientLabOrder {
  const PatientLabOrder({
    required this.id,
    required this.test,
    required this.status,
    required this.exams,
    this.reason = '',
    this.priority = 'routine',
    this.clinicianName = '',
    this.facility = '',
    this.createdAt,
    this.booking,
    this.resultRecordId,
  });

  final String id;
  final String test;
  final String status;
  final List<LabExam> exams;
  final String reason;
  final String priority;
  final String clinicianName;
  final String facility;
  final DateTime? createdAt;
  final LabBooking? booking;
  final String? resultRecordId;

  bool get isPending => status == 'pending';
  bool get needsBooking => isPending && (booking == null || !booking!.isActive);

  factory PatientLabOrder.fromJson(Map<String, dynamic> json) {
    final booking = json['booking'];
    final record = _s(json['resultRecordId']);
    return PatientLabOrder(
      id: _s(json['id']),
      test: _s(json['test']),
      status: _s(json['status']).isEmpty ? 'pending' : _s(json['status']),
      exams: [for (final item in _maps(json['exams'])) LabExam.fromJson(item)],
      reason: _s(json['reason']),
      priority: _s(json['priority']).isEmpty ? 'routine' : _s(json['priority']),
      clinicianName: _s(json['clinicianName']),
      facility: _s(json['facility']),
      createdAt: _date(json['createdAt']),
      booking: booking is Map ? LabBooking.fromJson(_map(booking)) : null,
      resultRecordId: record.isEmpty ? null : record,
    );
  }
}

/// A pharmacy near the patient with the stock of one medicine.
class PharmacyOption {
  const PharmacyOption({
    required this.id,
    required this.name,
    required this.address,
    required this.city,
    required this.phone,
    required this.hoursLabel,
    required this.availability,
    this.source = 'reference',
    this.onDuty = false,
    this.delivery = false,
    this.price,
    this.lat,
    this.lng,
    this.distanceKm,
    this.stockUpdatedAt,
  });

  final String id;
  final String name;
  final String address;
  final String city;
  final String phone;
  final String hoursLabel;

  /// in_stock | low | out | unknown
  final String availability;
  final String source;
  final bool onDuty;
  final bool delivery;
  final int? price;
  final double? lat;
  final double? lng;
  final double? distanceKm;
  final DateTime? stockUpdatedAt;

  bool get onSamba => source == 'samba';
  bool get hasMapPoint => lat != null && lng != null;

  factory PharmacyOption.fromJson(Map<String, dynamic> json) {
    return PharmacyOption(
      id: _s(json['id']),
      name: _s(json['name']),
      address: _s(json['address']),
      city: _s(json['city']),
      phone: _s(json['phone']),
      hoursLabel: _s(json['hoursLabel']),
      availability: _s(json['availability']).isEmpty
          ? 'unknown'
          : _s(json['availability']),
      source: _s(json['source']).isEmpty ? 'reference' : _s(json['source']),
      onDuty: json['onDuty'] == true,
      delivery: json['delivery'] == true,
      price: _i(json['price']),
      lat: _d(json['lat']),
      lng: _d(json['lng']),
      distanceKm: _d(json['distanceKm']),
      stockUpdatedAt: _date(json['stockUpdatedAt']),
    );
  }
}

/// What the medicine reference knows about a name the patient typed.
class MedicationLookup {
  const MedicationLookup({
    required this.inCatalog,
    this.generic = '',
    this.medicationClass = '',
    this.dose = '',
    this.warnings = const <String>[],
    this.closest = const <String>[],
    this.guidance = '',
  });

  final bool inCatalog;
  final String generic;
  final String medicationClass;
  final String dose;
  final List<String> warnings;
  final List<String> closest;
  final String guidance;

  factory MedicationLookup.fromJson(Map<String, dynamic> json) {
    final med = _map(json['medication']);
    return MedicationLookup(
      inCatalog: json['inCatalog'] == true,
      generic: _s(med['generic']),
      medicationClass: _s(med['class']),
      dose: _s(med['usualAdultDose']),
      warnings: [
        for (final item in med['warnings'] as List? ?? const []) '$item',
      ],
      closest: [
        for (final item in _maps(json['closestCatalogMatches']))
          _s(item['generic']),
      ],
      guidance: _s(json['guidance']),
    );
  }
}

/// A personal reminder (medicine, test, visit or anything else).
class PatientReminder {
  const PatientReminder({
    required this.id,
    required this.kind,
    required this.text,
    required this.time,
    required this.repeat,
    this.date = '',
    this.nextAt,
    this.createdBy = 'patient',
  });

  final String id;
  final String kind;
  final String text;
  final String time;

  /// daily | once
  final String repeat;
  final String date;
  final DateTime? nextAt;
  final String createdBy;

  bool get daily => repeat == 'daily';
  bool get fromCompanion => createdBy == 'companion';

  factory PatientReminder.fromJson(Map<String, dynamic> json) {
    return PatientReminder(
      id: _s(json['id']),
      kind: _s(json['kind']).isEmpty ? 'custom' : _s(json['kind']),
      text: _s(json['text']),
      time: _s(json['time']),
      repeat: _s(json['repeat']).isEmpty ? 'daily' : _s(json['repeat']),
      date: _s(json['date']),
      nextAt: _date(json['nextAt']),
      createdBy: _s(json['createdBy']).isEmpty
          ? 'patient'
          : _s(json['createdBy']),
    );
  }
}

/// Something the companion did for the patient ("Lab booked", "Reminder set").
class CompanionAction {
  const CompanionAction({
    required this.type,
    required this.label,
    required this.route,
    this.prompt = '',
  });

  final String type;
  final String label;

  /// Screen to open for something the assistant did.
  final String route;

  /// For an offer ("Refill at Deido Pharmacy"): the request sent to the
  /// assistant when the patient taps it.
  final String prompt;

  bool get isSuggestion => prompt.isNotEmpty;

  factory CompanionAction.fromJson(Map<String, dynamic> json) {
    return CompanionAction(
      type: _s(json['type']),
      label: _s(json['label']),
      route: _s(json['route']),
      prompt: _s(json['prompt']),
    );
  }

  static List<CompanionAction> listFrom(dynamic value) => [
    for (final item in _maps(value))
      if (_s(item['label']).isNotEmpty &&
          (_s(item['route']).startsWith('/') || _s(item['prompt']).isNotEmpty))
        CompanionAction.fromJson(item),
  ];
}

/// A proactive suggestion from the companion ("Have you done your test?").
class CompanionNudge {
  const CompanionNudge({
    required this.id,
    required this.kind,
    required this.title,
    required this.body,
    required this.route,
    required this.prompt,
  });

  final String id;
  final String kind;
  final String title;
  final String body;
  final String route;
  final String prompt;

  factory CompanionNudge.fromJson(Map<String, dynamic> json) {
    return CompanionNudge(
      id: _s(json['id']),
      kind: _s(json['kind']),
      title: _s(json['title']),
      body: _s(json['body']),
      route: _s(json['route']),
      prompt: _s(json['prompt']),
    );
  }
}

/// Douala wall-clock string the server reads as Africa/Douala time
/// ("2026-12-18T09:30"), whatever the phone's own time zone is.
String doualaWallClock(DateTime pickedLocal) {
  String two(int value) => value.toString().padLeft(2, '0');
  return '${pickedLocal.year.toString().padLeft(4, '0')}-'
      '${two(pickedLocal.month)}-${two(pickedLocal.day)}T'
      '${two(pickedLocal.hour)}:${two(pickedLocal.minute)}';
}

/// Show a server instant in Douala time (UTC+1, no daylight saving).
DateTime toDoualaTime(DateTime instant) =>
    instant.toUtc().add(const Duration(hours: 1));

/// The calendar day in Douala, as local-midnight fields, whatever the device
/// timezone is.
DateTime doualaToday() {
  final now = toDoualaTime(DateTime.now());
  return DateTime(now.year, now.month, now.day);
}

/// Convert a Douala wall-clock date and time picked by the patient into the
/// UTC instant sent to the API.
DateTime doualaWallClockToUtc(DateTime picked) => DateTime.utc(
  picked.year,
  picked.month,
  picked.day,
  picked.hour,
  picked.minute,
).subtract(const Duration(hours: 1));

/// Fields ready to print in Douala time: server instants are shifted to
/// Douala, while an already wall-clock local value is left untouched.
DateTime doualaDisplay(DateTime value) =>
    value.isUtc ? toDoualaTime(value) : value;

/// Read a clinic slot string in Douala wall-clock fields as a local DateTime.
/// Slots without an offset are Douala wall-clock; an instant is converted.
DateTime? parseClinicWallClock(String raw) {
  final parsed = DateTime.tryParse(raw.trim());
  if (parsed == null) return null;
  if (parsed.isUtc) {
    final wall = toDoualaTime(parsed);
    return DateTime(wall.year, wall.month, wall.day, wall.hour, wall.minute);
  }
  return parsed;
}

class PatientNotification {
  const PatientNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.kind,
    required this.createdAt,
    this.route = '',
    this.readAt,
  });

  final String id;
  final String title;
  final String body;
  final String kind;
  final DateTime createdAt;
  final String route;
  final DateTime? readAt;

  bool get unread => readAt == null;

  factory PatientNotification.fromJson(Map<String, dynamic> json) {
    final read = _s(json['readAt']);
    return PatientNotification(
      id: _s(json['id']),
      title: _s(json['title']),
      body: _s(json['body']),
      kind: _s(json['kind']).isEmpty ? 'info' : _s(json['kind']),
      createdAt: DateTime.tryParse(_s(json['createdAt'])) ?? DateTime.now(),
      route: _s(json['route']),
      readAt: read.isEmpty ? null : DateTime.tryParse(read),
    );
  }
}

class NotificationFeed {
  const NotificationFeed({this.items = const [], this.unread = 0});

  final List<PatientNotification> items;
  final int unread;
}

class NotificationPreferences {
  const NotificationPreferences({
    this.appointmentReminders = true,
    this.reminderLeads = const ['14d', '7d', '1d', '2h'],
    this.quietStart = '21:00',
    this.quietEnd = '08:00',
  });

  final bool appointmentReminders;
  final List<String> reminderLeads;
  final String quietStart;
  final String quietEnd;

  factory NotificationPreferences.fromJson(Map<String, dynamic> json) {
    final quiet = json['quietHours'];
    final leads = json['reminderLeads'];
    return NotificationPreferences(
      appointmentReminders: json['appointmentReminders'] != false,
      reminderLeads: leads is List
          ? [for (final item in leads) '$item']
          : const ['14d', '7d', '1d', '2h'],
      quietStart: quiet is Map ? _s(quiet['start']) : '21:00',
      quietEnd: quiet is Map ? _s(quiet['end']) : '08:00',
    );
  }
}
