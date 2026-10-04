import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../models/models.dart';

String defaultApiBaseUrl() {
  const fromEnv = String.fromEnvironment('SAMBA_API', defaultValue: '');
  if (fromEnv.isNotEmpty) return fromEnv;
  if (kIsWeb) {
    final base = Uri.base;
    if (base.host.isEmpty) return 'http://localhost:8080';

    // Local / LAN API served with the web build
    if (base.host == 'localhost' ||
        base.host == '127.0.0.1' ||
        base.host.endsWith('.local')) {
      if (base.port == 8080) {
        return '${base.scheme}://${base.host}:${base.port}';
      }
      return '${base.scheme}://${base.host}:8080';
    }

    // Production static hosts (Netlify, etc.) need SAMBA_API at build time
    // or a URL saved in Profile. Keep a same-origin guess as last resort.
    if (base.hasPort && base.port != 80 && base.port != 443) {
      return '${base.scheme}://${base.host}:${base.port}';
    }
    return '${base.scheme}://${base.host}';
  }
  if (defaultTargetPlatform == TargetPlatform.android) {
    return 'http://10.0.2.2:8080';
  }
  return 'http://localhost:8080';
}

String resolveApiBaseUrl(String? saved) {
  final value = saved?.trim() ?? '';
  if (value.isEmpty) return defaultApiBaseUrl();
  return value.endsWith('/') ? value.substring(0, value.length - 1) : value;
}

class SambaApi {
  SambaApi({String? baseUrl}) : baseUrl = resolveApiBaseUrl(baseUrl);

  String baseUrl;

  void updateBaseUrl(String? next) {
    baseUrl = resolveApiBaseUrl(next);
  }

  Future<Map<String, dynamic>> _get(String path) async {
    final response = await http
        .get(Uri.parse('$baseUrl$path'))
        .timeout(const Duration(seconds: 4));
    if (response.statusCode >= 400) {
      throw Exception('API ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
    final response = await http
        .post(
          Uri.parse('$baseUrl$path'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 4));
    if (response.statusCode >= 400) {
      throw Exception('API ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<WalletPayload> fetchWallet() async {
    final json = await _get('/v1/wallet');
    return WalletPayload.fromJson(json);
  }

  Future<AccessGrant> createConsent({
    required String providerName,
    required String role,
    required String scope,
    required int days,
  }) async {
    final json = await _post('/v1/consents', {
      'providerName': providerName,
      'role': role,
      'scope': scope,
      'days': days,
    });
    return accessGrantFromJson(json);
  }

  Future<void> revokeConsent(String id) async {
    await _post('/v1/consents/$id/revoke', {});
  }

  Future<void> renewConsent(String id) async {
    await _post('/v1/consents/$id/renew', {});
  }

  Future<String> askCompanion(String prompt, {String context = ''}) async {
    final json = await _post('/v1/companion', {
      'prompt': prompt,
      'context': context,
    });
    return json['reply'] as String;
  }
}

class WalletPayload {
  const WalletPayload({
    required this.records,
    required this.grants,
    required this.logs,
    required this.appointment,
  });

  final List<HealthEvent> records;
  final List<AccessGrant> grants;
  final List<AccessLog> logs;
  final AppointmentSlot appointment;

  factory WalletPayload.fromJson(Map<String, dynamic> json) {
    final rawAppointment = json['appointment'];
    return WalletPayload(
      records: [
        for (final item in json['records'] as List<dynamic>)
          healthEventFromJson(item as Map<String, dynamic>),
      ],
      grants: [
        for (final item in json['consents'] as List<dynamic>)
          accessGrantFromJson(item as Map<String, dynamic>),
      ],
      logs: [
        for (final item in json['logs'] as List<dynamic>)
          accessLogFromJson(item as Map<String, dynamic>),
      ],
      appointment: rawAppointment is Map<String, dynamic>
          ? appointmentFromJson(rawAppointment)
          : AppointmentSlot(
              id: 'rdv-1',
              facility: 'Deido Health Centre',
              clinician: 'Dr. Samuel Nkomo',
              when: DateTime(2026, 8, 26, 9, 30),
              reason: 'Blood pressure follow-up',
            ),
    );
  }
}

DateTime _date(dynamic value) => DateTime.parse(value as String);

AppointmentSlot appointmentFromJson(Map<String, dynamic> json) {
  return AppointmentSlot(
    id: json['id'] as String? ?? 'rdv-1',
    facility: json['facility'] as String? ?? '',
    clinician: json['clinician'] as String? ?? '',
    when: _date(json['when']),
    reason: json['reason'] as String? ?? '',
  );
}

RecordKind _kind(String value) {
  return RecordKind.values.firstWhere(
    (item) => item.name == value,
    orElse: () => RecordKind.visit,
  );
}

ConsentStatus _status(String value) {
  return ConsentStatus.values.firstWhere(
    (item) => item.name == value,
    orElse: () => ConsentStatus.active,
  );
}

HealthEvent healthEventFromJson(Map<String, dynamic> json) {
  final details = json['details'];
  return HealthEvent(
    id: json['id'] as String,
    kind: _kind(json['kind'] as String),
    title: json['title'] as String,
    subtitle: json['subtitle'] as String,
    facility: json['facility'] as String,
    actor: json['actor'] as String,
    date: _date(json['date']),
    summary: json['summary'] as String,
    hash: json['hash'] as String? ?? '',
    details: details is Map
        ? details.map((key, value) => MapEntry('$key', '$value'))
        : const <String, String>{},
  );
}

AccessGrant accessGrantFromJson(Map<String, dynamic> json) {
  return AccessGrant(
    id: json['id'] as String,
    providerName: json['providerName'] as String,
    role: json['role'] as String,
    status: _status(json['status'] as String),
    scope: json['scope'] as String,
    grantedAt: _date(json['grantedAt']),
    expiresAt: _date(json['expiresAt']),
    shareCode: json['shareCode'] as String? ?? '',
  );
}

AccessLog accessLogFromJson(Map<String, dynamic> json) {
  return AccessLog(
    id: json['id'] as String,
    actor: json['actor'] as String,
    action: json['action'] as String,
    at: _date(json['at']),
    pending: json['pending'] as bool? ?? false,
  );
}
