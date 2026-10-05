enum RecordKind { visit, prescription, lab, vaccine }

enum ConsentStatus { active, expired, revoked }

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
    this.sex = 'unspecified',
    this.emergencyContactName = '',
    this.emergencyContactPhone = '',
  });

  final String sambaId;
  final String fullName;
  final String phone;
  final DateTime birthDate;
  final String city;
  final String bloodType;
  final List<String> allergies;
  final List<String> conditions;
  final String sex;
  final String emergencyContactName;
  final String emergencyContactPhone;

  Map<String, dynamic> toJson() => {
        'sambaId': sambaId,
        'fullName': fullName,
        'phone': phone,
        'birthDate': birthDate.toIso8601String(),
        'city': city,
        'bloodType': bloodType,
        'allergies': allergies,
        'conditions': conditions,
        'sex': sex,
        'emergencyContactName': emergencyContactName,
        'emergencyContactPhone': emergencyContactPhone,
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
  });

  final String id;
  final String label;
  final DateTime queuedAt;
  final String kind;
  final Map<String, dynamic> payload;

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'queuedAt': queuedAt.toIso8601String(),
        'kind': kind,
        'payload': payload,
      };

  factory SyncItem.fromJson(Map<String, dynamic> json) {
    final raw = json['payload'];
    return SyncItem(
      id: json['id'] as String,
      label: json['label'] as String,
      queuedAt: DateTime.parse(json['queuedAt'] as String),
      kind: json['kind'] as String? ?? '',
      payload: raw is Map<String, dynamic> ? raw : const <String, dynamic>{},
    );
  }
}

class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.fromPatient,
    required this.text,
    required this.sentAt,
  });

  final String id;
  final bool fromPatient;
  final String text;
  final DateTime sentAt;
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
  });

  final String id;
  final String facility;
  final String clinician;
  final DateTime when;
  final String reason;
  final String clinicianId;
  final String specialty;
  final String city;

  Map<String, dynamic> toJson() => {
        'id': id,
        'facility': facility,
        'clinician': clinician,
        'when': when.toIso8601String(),
        'reason': reason,
        'clinicianId': clinicianId,
        'specialty': specialty,
        'city': city,
      };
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

  bool get isPending => status == 'pending';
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
}

class ThreadMessage {
  const ThreadMessage({
    required this.id,
    required this.sender,
    required this.body,
    required this.createdAt,
  });

  final String id;
  final String sender;
  final String body;
  final DateTime createdAt;

  bool get fromPatient => sender == 'patient';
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
    this.lastMessage,
    this.updatedAt,
  });

  final String id;
  final String clinicianId;
  final String patientPhone;
  final String patientName;
  final String clinicianName;
  final String clinicianSpecialty;
  final String clinicianFacility;
  final int unreadCount;
  final ThreadMessage? lastMessage;
  final DateTime? updatedAt;
}
