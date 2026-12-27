import 'care_network.dart';

export 'care_network.dart';

enum RecordKind { visit, prescription, lab, radiology, vaccine }

enum ConsentStatus { active, expired, revoked }

class FieldCertification {
  const FieldCertification({
    required this.clinicianId,
    required this.clinicianName,
    required this.facility,
    required this.certifiedAt,
    required this.value,
  });

  final String clinicianId;
  final String clinicianName;
  final String facility;
  final DateTime certifiedAt;
  final String value;

  Map<String, dynamic> toJson() => {
        'clinicianId': clinicianId,
        'clinicianName': clinicianName,
        'facility': facility,
        'certifiedAt': certifiedAt.toIso8601String(),
        'value': value,
      };
}

class PatientProfile {
  const PatientProfile({
    required this.sambaId,
    required this.fullName,
    required this.phone,
    required this.birthDate,
    required this.city,
    required this.bloodType,
    required this.allergies,
    required this.conditions,
    this.username = '',
    this.email = '',
    this.heightCm,
    this.weightKg,
    this.sex = 'unspecified',
    this.emergencyContactName = '',
    this.emergencyContactPhone = '',
    this.photoUrl = '',
    this.certifications = const {},
  });

  final String sambaId;
  final String fullName;
  final String username;
  final String phone;
  final String email;
  final DateTime birthDate;
  final String city;
  final String bloodType;
  final double? heightCm;
  final double? weightKg;
  final List<String> allergies;
  final List<String> conditions;
  final String sex;
  final String emergencyContactName;
  final String emergencyContactPhone;
  final String photoUrl;
  final Map<String, FieldCertification> certifications;

  FieldCertification? certificationFor(String field) => certifications[field];

  bool isCertified(String field) {
    final stamp = certifications[field];
    if (stamp == null) return false;
    final current = switch (field) {
      'bloodType' => bloodType,
      'heightCm' => heightCm == null ? '' : _trimNum(heightCm!),
      'weightKg' => weightKg == null ? '' : _trimNum(weightKg!),
      _ => '',
    };
    return current.isNotEmpty && stamp.value == current;
  }

  static String _trimNum(double value) {
    if (value == value.roundToDouble()) return '${value.round()}';
    return value.toString();
  }

  Map<String, dynamic> toJson() => {
        'sambaId': sambaId,
        'fullName': fullName,
        'username': username,
        'phone': phone,
        'email': email,
        'birthDate': birthDate.toIso8601String(),
        'city': city,
        'bloodType': bloodType,
        'heightCm': heightCm,
        'weightKg': weightKg,
        'allergies': allergies,
        'conditions': conditions,
        'sex': sex,
        'emergencyContactName': emergencyContactName,
        'emergencyContactPhone': emergencyContactPhone,
        'photoUrl': photoUrl,
        'certifications': {
          for (final entry in certifications.entries) entry.key: entry.value.toJson(),
        },
      };
}

class HealthEvent {
  const HealthEvent({
    required this.id,
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.facility,
    required this.actor,
    required this.date,
    required this.summary,
    this.hash = '',
    this.details = const <String, String>{},
  });

  final String id;
  final RecordKind kind;
  final String title;
  final String subtitle;
  final String facility;
  final String actor;
  final DateTime date;
  final String summary;
  final String hash;
  final Map<String, String> details;

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind.name,
        'title': title,
        'subtitle': subtitle,
        'facility': facility,
        'actor': actor,
        'date': date.toIso8601String(),
        'summary': summary,
        'hash': hash,
        'details': details,
      };
}

class AccessGrant {
  const AccessGrant({
    required this.id,
    required this.providerName,
    required this.role,
    required this.status,
    required this.scope,
    required this.grantedAt,
    required this.expiresAt,
    this.shareCode = '',
  });

  final String id;
  final String providerName;
  final String role;
  final ConsentStatus status;
  final String scope;
  final DateTime grantedAt;
  final DateTime expiresAt;
  final String shareCode;

  AccessGrant copyWith({
    ConsentStatus? status,
    DateTime? grantedAt,
    DateTime? expiresAt,
    String? shareCode,
  }) {
    return AccessGrant(
      id: id,
      providerName: providerName,
      role: role,
      status: status ?? this.status,
      scope: scope,
      grantedAt: grantedAt ?? this.grantedAt,
      expiresAt: expiresAt ?? this.expiresAt,
      shareCode: shareCode ?? this.shareCode,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'providerName': providerName,
        'role': role,
        'status': status.name,
        'scope': scope,
        'grantedAt': grantedAt.toIso8601String(),
        'expiresAt': expiresAt.toIso8601String(),
        'shareCode': shareCode,
      };
}

class AccessLog {
  const AccessLog({
    required this.id,
    required this.actor,
    required this.action,
    required this.at,
    this.pending = false,
  });

  final String id;
  final String actor;
  final String action;
  final DateTime at;
  final bool pending;

  Map<String, dynamic> toJson() => {
        'id': id,
        'actor': actor,
        'action': action,
        'at': at.toIso8601String(),
        'pending': pending,
      };
}

class SyncItem {
  const SyncItem({
    required this.id,
    required this.label,
    required this.queuedAt,
    this.kind = '',
    this.payload = const <String, dynamic>{},
    this.idempotencyKey = '',
  });

  final String id;
  final String label;
  final DateTime queuedAt;
  final String kind;
  final Map<String, dynamic> payload;
  /// Stable key reused for every replay of this item. The server keeps the
  /// first response for 24h, so a retry after a dropped response is a replay
  /// rather than a duplicate consent.
  final String idempotencyKey;

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'queuedAt': queuedAt.toIso8601String(),
        'kind': kind,
        'payload': payload,
        'idempotencyKey': idempotencyKey,
      };

  factory SyncItem.fromJson(Map<String, dynamic> json) {
    final raw = json['payload'];
    return SyncItem(
      id: json['id'] as String,
      label: json['label'] as String,
      queuedAt: DateTime.parse(json['queuedAt'] as String),
      kind: json['kind'] as String? ?? '',
      payload: raw is Map<String, dynamic> ? raw : const <String, dynamic>{},
      idempotencyKey:
          json['idempotencyKey'] as String? ?? json['id'] as String? ?? '',
    );
  }
}

class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.fromPatient,
    required this.text,
    required this.sentAt,
    this.actions = const <CompanionAction>[],
  });

  final String id;
  final bool fromPatient;
  final String text;
  final DateTime sentAt;

  /// What the assistant did during this turn (booking, reminder, refill...).
  final List<CompanionAction> actions;
}

/// One persisted turn of the AI companion conversation (WS-3).
class CompanionThreadMessage {
  const CompanionThreadMessage({
    required this.role,
    required this.text,
    required this.at,
    this.actions = const <CompanionAction>[],
  });

  final String role; // 'user' | 'assistant'
  final String text;
  final DateTime at;
  final List<CompanionAction> actions;

  bool get fromPatient => role == 'user';

  factory CompanionThreadMessage.fromJson(Map<String, dynamic> json) {
    return CompanionThreadMessage(
      role: json['role'] as String? ?? 'assistant',
      text: json['text'] as String? ?? '',
      at: DateTime.tryParse(json['at'] as String? ?? '') ?? DateTime.now(),
      actions: CompanionAction.listFrom(json['actions']),
    );
  }
}

/// Result of one live companion turn.
///
/// [engine] is the honest marker: `llm` when the answer was generated by the
/// model, null when the assistant could not answer. The UI must never present a
/// non-live answer as if the assistant had written it.
class CompanionReply {
  const CompanionReply({
    required this.reply,
    this.engine,
    this.language = 'en',
    this.emergency = const <String>[],
    this.toolsUsed = const <String>[],
    this.model = '',
    this.actions = const <CompanionAction>[],
  });

  final String reply;
  final String? engine;
  final String language;
  final List<String> emergency;
  final List<String> toolsUsed;
  final String model;
  final List<CompanionAction> actions;

  bool get isLive => engine == 'llm';

  factory CompanionReply.fromJson(Map<String, dynamic> json) {
    return CompanionReply(
      reply: json['reply'] as String? ?? '',
      engine: json['engine'] as String?,
      language: json['language'] as String? ?? 'en',
      emergency: [
        for (final item in json['emergency'] as List<dynamic>? ?? const [])
          '$item',
      ],
      toolsUsed: [
        for (final item in json['toolsUsed'] as List<dynamic>? ?? const [])
          '$item',
      ],
      model: json['model'] as String? ?? '',
      actions: CompanionAction.listFrom(json['actions']),
    );
  }
}

/// Snapshot of the server-side companion thread (`GET /v1/companion/thread`).
class CompanionThread {
  const CompanionThread({
    this.messages = const <CompanionThreadMessage>[],
    this.configured = false,
    this.model = '',
  });

  final List<CompanionThreadMessage> messages;
  final bool configured;
  final String model;

  factory CompanionThread.fromJson(Map<String, dynamic> json) {
    return CompanionThread(
      configured: json['configured'] == true,
      model: json['model'] as String? ?? '',
      messages: [
        for (final item in json['messages'] as List<dynamic>? ?? const [])
          CompanionThreadMessage.fromJson(
            (item as Map).cast<String, dynamic>(),
          ),
      ],
    );
  }
}

class AppointmentSlot {
  const AppointmentSlot({
    required this.id,
    required this.facility,
    required this.clinician,
    required this.when,
    required this.reason,
    this.clinicianId = '',
    this.specialty = '',
    this.city = '',
    this.status = '',
    this.threadId = '',
    this.declineReason = '',
    this.proposedBy = '',
  });

  final String id;
  final String facility;
  final String clinician;
  final DateTime when;
  final String reason;
  final String clinicianId;
  final String specialty;
  final String city;
  final String status;
  final String threadId;
  final String declineReason;

  /// Who proposed the current time: "clinician" or "patient". Empty on older
  /// requests, which the patient opened.
  final String proposedBy;

  bool get isNegotiating => status == 'negotiating';
  bool get isApproved => status == 'approved';
  bool get isDeclined => status == 'declined';

  Map<String, dynamic> toJson() => {
        'id': id,
        'facility': facility,
        'clinician': clinician,
        'when': when.toIso8601String(),
        'reason': reason,
        'clinicianId': clinicianId,
        'specialty': specialty,
        'city': city,
        'status': status,
        'threadId': threadId,
        'declineReason': declineReason,
        'proposedBy': proposedBy,
      };
}

/// True when the wallet slot is a future request the doctor declined. It is
/// no longer an upcoming visit, but it stays visible so the patient sees the
/// refusal and its reason instead of it vanishing from Home and Visits.
bool appointmentIsDeclined(AppointmentSlot slot, {DateTime? now}) {
  if (slot.id == 'none' || slot.reason.toLowerCase().contains('no appointment')) {
    return false;
  }
  if (slot.status.toLowerCase() != 'declined') return false;
  return slot.when.isAfter(now ?? DateTime.now());
}

/// True when the wallet slot is a real visit still ahead of [now]. A past
/// visit, a declined or cancelled request, and the empty placeholder are not
/// an upcoming appointment.
bool appointmentIsUpcoming(AppointmentSlot slot, {DateTime? now}) {
  if (slot.id == 'none') return false;
  if (slot.reason.toLowerCase().contains('no appointment')) return false;
  final status = slot.status.toLowerCase();
  if (status == 'declined' || status == 'cancelled' || status == 'none') {
    return false;
  }
  return slot.when.isAfter(now ?? DateTime.now());
}

class ClinicianProfile {
  const ClinicianProfile({
    required this.id,
    required this.username,
    required this.fullName,
    required this.title,
    required this.role,
    required this.specialty,
    required this.facility,
    required this.city,
    required this.yearsExperience,
    required this.languages,
    required this.bio,
    this.relationship = '',
    this.source = '',
  });

  final String id;
  final String username;
  final String fullName;
  final String title;
  final String role;
  final String specialty;
  final String facility;
  final String city;
  final int yearsExperience;
  final List<String> languages;
  final String bio;
  final String relationship;
  final String source;

  String get displayName {
    final named = fullName.trim();
    final prefix = title.trim();
    if (prefix.isEmpty) return named;
    if (named.toLowerCase().startsWith(prefix.toLowerCase())) return named;
    return '$prefix $named'.trim();
  }
}

class CareReminder {
  const CareReminder({
    required this.id,
    required this.kind,
    required this.title,
    required this.body,
    required this.when,
    this.route = '',
  });

  final String id;
  final String kind;
  final String title;
  final String body;
  final DateTime when;
  final String route;
}

class RefillRequest {
  const RefillRequest({
    required this.id,
    required this.recordId,
    required this.medication,
    required this.dose,
    required this.status,
    required this.requestedAt,
    this.facility = '',
    this.prescribedBy = '',
    this.note = '',
    this.pharmacyId = '',
    this.pharmacyName = '',
    this.delivery = false,
  });

  final String id;
  final String recordId;
  final String medication;
  final String dose;
  final String status;
  final DateTime requestedAt;
  final String facility;
  final String prescribedBy;
  final String note;

  /// The pharmacy the patient picked near them ('' when no preference).
  final String pharmacyId;
  final String pharmacyName;
  final bool delivery;

  bool get isPending => status == 'pending';
}

/// A test a clinician ordered from the provider portal. The patient only sees
/// orders addressed to their own wallet; pending ones come first.
class LabOrder {
  const LabOrder({
    required this.id,
    required this.test,
    required this.status,
    required this.createdAt,
    this.reason = '',
    this.priority = 'routine',
    this.clinicianName = '',
    this.facility = '',
    this.closedAt,
  });

  final String id;
  final String test;
  final String reason;
  final String priority;
  final String status;
  final String clinicianName;
  final String facility;
  final DateTime createdAt;
  final DateTime? closedAt;

  bool get isOpen => status == 'pending';
  bool get isUrgent => priority == 'urgent';
}

class CareFacility {
  const CareFacility({
    required this.id,
    required this.name,
    required this.kind,
    required this.specialty,
    required this.city,
    required this.address,
    required this.phone,
    required this.hours,
    required this.waitMinutes,
    required this.acceptsWalkIn,
    this.distanceKm,
  });

  final String id;
  final String name;
  final String kind;
  final String specialty;
  final String city;
  final String address;
  final String phone;
  final String hours;
  final int waitMinutes;
  final bool acceptsWalkIn;
  final double? distanceKm;
}

class ThreadMessage {
  const ThreadMessage({
    required this.id,
    required this.sender,
    required this.body,
    required this.createdAt,
    this.kind = 'chat',
    this.meta = const <String, dynamic>{},
  });

  final String id;
  final String sender;
  final String body;
  final DateTime createdAt;
  final String kind;
  final Map<String, dynamic> meta;

  bool get fromPatient => sender == 'patient';
  bool get isAvailability => kind == 'availability';
  bool get isSurvey => kind == 'survey';
  bool get isSurveyResponse => kind == 'survey_response';

  /// Automatic appointment reminder (14 days, 7 days, 1 day, 2 hours before)
  /// with Confirm / Propose another time actions.
  bool get isReminder => kind == 'reminder';
  String get reminderResponse => meta['response'] as String? ?? '';
  /// open, cancelled, moved or past (sent by the server when the thread loads).
  String get reminderState => meta['state'] as String? ?? 'open';
  bool get reminderCancelled => meta['cancelled'] == true;
  bool get reminderOpen {
    if (!isReminder || reminderResponse.isNotEmpty || reminderCancelled) {
      return false;
    }
    if (reminderState != 'open') return false;
    final actions = meta['actions'];
    if (actions is! List || actions.isEmpty) return false;
    // A reminder for a visit whose time has already passed is stale: hide the
    // Confirm / Propose buttons instead of letting them fail on tap.
    final when = DateTime.tryParse('${meta['when'] ?? ''}');
    if (when != null && !when.isAfter(DateTime.now())) return false;
    return true;
  }
  bool get surveyPending =>
      isSurvey && (meta['status'] as String? ?? 'pending') != 'completed';
}

class MessageThread {
  const MessageThread({
    required this.id,
    required this.clinicianId,
    required this.patientPhone,
    required this.patientName,
    required this.clinicianName,
    required this.clinicianSpecialty,
    required this.clinicianFacility,
    required this.unreadCount,
    this.clinicianPhotoUrl = '',
    this.patientPhotoUrl = '',
    this.lastMessage,
    this.updatedAt,
  });

  final String id;
  final String clinicianId;
  final String patientPhone;
  final String patientName;
  final String clinicianName;
  final String clinicianPhotoUrl;
  final String patientPhotoUrl;
  final String clinicianSpecialty;
  final String clinicianFacility;
  final int unreadCount;
  final ThreadMessage? lastMessage;
  final DateTime? updatedAt;
}

class BillingCharge {
  const BillingCharge({
    required this.id,
    required this.label,
    required this.amount,
  });

  final String id;
  final String label;
  final double amount;
}

class BillingAccount {
  const BillingAccount({
    required this.id,
    required this.visitLabel,
    required this.facility,
    required this.serviceDate,
    required this.statementDate,
    required this.dueDate,
    required this.guarantorName,
    required this.status,
    required this.charges,
    required this.chargesTotal,
    required this.insurancePaid,
    required this.adjustments,
    required this.paid,
    required this.balance,
    required this.overdue,
  });

  final String id;
  final String visitLabel;
  final String facility;
  final String serviceDate;
  final String statementDate;
  final String dueDate;
  final String guarantorName;
  final String status;
  final List<BillingCharge> charges;
  final double chargesTotal;
  final double insurancePaid;
  final double adjustments;
  final double paid;
  final double balance;
  final bool overdue;
}

class BillingStatement {
  const BillingStatement({
    required this.id,
    required this.accountId,
    required this.visitLabel,
    required this.facility,
    required this.statementDate,
    required this.dueDate,
    required this.balance,
    required this.status,
    required this.overdue,
  });

  final String id;
  final String accountId;
  final String visitLabel;
  final String facility;
  final String statementDate;
  final String dueDate;
  final double balance;
  final String status;
  final bool overdue;
}

class BillingPayment {
  const BillingPayment({
    required this.id,
    required this.accountId,
    required this.visitLabel,
    required this.facility,
    required this.amount,
    required this.currency,
    required this.method,
    required this.last4,
    required this.status,
    required this.paidAt,
    required this.confirmation,
  });

  final String id;
  final String accountId;
  final String visitLabel;
  final String facility;
  final double amount;
  final String currency;
  final String method;
  final String last4;
  final String status;
  final DateTime paidAt;
  final String confirmation;
}

class BillingPreferences {
  const BillingPreferences({
    required this.paperless,
    required this.autopay,
  });

  final bool paperless;
  final bool autopay;
}

class BillingSummary {
  const BillingSummary({
    required this.currency,
    required this.totalBalance,
    required this.overdueBalance,
    required this.openAccounts,
    required this.accounts,
    required this.statements,
    required this.payments,
    required this.preferences,
    required this.policy,
  });

  final String currency;
  final double totalBalance;
  final double overdueBalance;
  final int openAccounts;
  final List<BillingAccount> accounts;
  final List<BillingStatement> statements;
  final List<BillingPayment> payments;
  final BillingPreferences preferences;
  final String policy;
}
