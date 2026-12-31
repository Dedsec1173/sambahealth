import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../models/models.dart';

String _ymd(DateTime value) {
  final y = value.year.toString().padLeft(4, '0');
  final m = value.month.toString().padLeft(2, '0');
  final d = value.day.toString().padLeft(2, '0');
  return '$y-$m-$d';
}

bool _isLocalHost(String host) {
  return host.isEmpty ||
      host == 'localhost' ||
      host == '127.0.0.1' ||
      host.endsWith('.local') ||
      host == '10.0.2.2';
}

String defaultApiBaseUrl() {
  const fromEnv = String.fromEnvironment('SAMBA_API', defaultValue: '');
  if (fromEnv.isNotEmpty) return fromEnv;
  if (kIsWeb) {
    final base = Uri.base;
    if (_isLocalHost(base.host)) {
      if (base.hasPort && base.port == 8080) {
        return '${base.scheme}://${base.host}:${base.port}';
      }
      return 'http://localhost:8080';
    }
    // Railway / production: API is same origin as the patient web app.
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
  final value = (saved?.trim() ?? '');
  final cleaned = value.endsWith('/')
      ? value.substring(0, value.length - 1)
      : value;
  if (cleaned.isEmpty) return defaultApiBaseUrl();

  final savedUri = Uri.tryParse(cleaned);

  // Reject non-HTTPS URLs in production (allow localhost for dev).
  if (savedUri != null &&
      savedUri.scheme == 'http' &&
      !_isLocalHost(savedUri.host)) {
    return defaultApiBaseUrl();
  }

  // Ignore stale local URLs when the app is opened on the live Railway site.
  if (kIsWeb) {
    final page = Uri.base;
    if (!_isLocalHost(page.host) &&
        savedUri != null &&
        _isLocalHost(savedUri.host)) {
      return defaultApiBaseUrl();
    }
  }
  return cleaned;
}

class AuthResult {
  const AuthResult({
    required this.token,
    required this.patient,
    required this.wallet,
  });

  final String token;
  final PatientProfile patient;
  final WalletPayload wallet;
}

/// A full patient export returned by the API, ready to save or copy.
class PatientExportFile {
  const PatientExportFile({
    required this.body,
    required this.filename,
    required this.contentType,
  });

  final String body;
  final String filename;
  final String contentType;
}

/// Phone/email verification state for the signed-in account (WS-1).
class VerificationStatus {
  const VerificationStatus({
    required this.phoneVerified,
    required this.emailVerified,
    this.canVerifyPhone = false,
    this.canVerifyEmail = false,
    this.required = false,
  });

  final bool phoneVerified;
  final bool emailVerified;
  final bool canVerifyPhone;
  final bool canVerifyEmail;
  final bool required;

  bool get needsAttention => !phoneVerified && !emailVerified;

  /// Signed-out / not yet loaded state.
  const VerificationStatus.unverified()
    : phoneVerified = false,
      emailVerified = false,
      canVerifyPhone = false,
      canVerifyEmail = false,
      required = false;

  factory VerificationStatus.fromJson(Map<String, dynamic> json) {
    final phone = json['phone'];
    final email = json['email'];
    return VerificationStatus(
      phoneVerified: phone is Map && phone['verified'] == true,
      emailVerified: email is Map && email['verified'] == true,
      canVerifyPhone: json['canVerifyPhone'] == true,
      canVerifyEmail: json['canVerifyEmail'] == true,
      required: json['required'] == true,
    );
  }
}

class SambaApi {
  SambaApi({String? baseUrl, String? token})
    : baseUrl = resolveApiBaseUrl(baseUrl),
      token = token ?? '';

  String baseUrl;
  String token;

  /// Last body and validator per revalidatable path (P1-03). Cleared whenever
  /// the account or server changes so one patient never sees another's wallet.
  final Map<String, _RevalidatedGet> _revalidatedGets = {};

  void updateBaseUrl(String? next) {
    final resolved = resolveApiBaseUrl(next);
    if (resolved != baseUrl) _revalidatedGets.clear();
    baseUrl = resolved;
  }

  void updateToken(String? next) {
    final value = next?.trim() ?? '';
    if (value != token) _revalidatedGets.clear();
    token = value;
  }

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    if (token.isNotEmpty) 'Authorization': 'Bearer $token',
  };

  Future<Map<String, dynamic>> _get(String path) async {
    final response = await http
        .get(Uri.parse('$baseUrl$path'), headers: _headers)
        .timeout(const Duration(seconds: 20));
    return _decode(response);
  }

  /// GET a path the server can revalidate with an ETag. A `304` reuses the
  /// body from the last `200` instead of downloading it again (P1-03).
  Future<Map<String, dynamic>> _getRevalidated(String path) async {
    final cached = _revalidatedGets[path];
    final response = await http
        .get(
          Uri.parse('$baseUrl$path'),
          headers: {
            ..._headers,
            if (cached != null) 'If-None-Match': cached.etag,
          },
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode == 304) {
      if (cached != null) return cached.body;
      // No snapshot to reuse (fresh process): ask for the full body once.
      return _get(path);
    }
    final json = _decode(response);
    final etag = response.headers['etag'] ?? '';
    if (etag.isEmpty) {
      _revalidatedGets.remove(path);
    } else {
      _revalidatedGets[path] = _RevalidatedGet(etag: etag, body: json);
    }
    return json;
  }

  Future<Map<String, dynamic>> _post(
    String path,
    Map<String, dynamic> body, {
    String? idempotencyKey,
    Duration timeout = const Duration(seconds: 20),
  }) async {
    final key = idempotencyKey?.trim() ?? '';
    final response = await http
        .post(
          Uri.parse('$baseUrl$path'),
          headers: {..._headers, if (key.isNotEmpty) 'Idempotency-Key': key},
          body: jsonEncode(body),
        )
        .timeout(timeout);
    return _decode(response);
  }

  Future<Map<String, dynamic>> _delete(String path, {Object? body}) async {
    final response = await http
        .delete(Uri.parse('$baseUrl$path'), headers: _headers, body: body)
        .timeout(const Duration(seconds: 20));
    return _decode(response);
  }

  Future<Map<String, dynamic>> _put(
    String path,
    Map<String, dynamic> body, {
    String? idempotencyKey,
  }) async {
    final key = idempotencyKey?.trim() ?? '';
    final response = await http
        .put(
          Uri.parse('$baseUrl$path'),
          headers: {..._headers, if (key.isNotEmpty) 'Idempotency-Key': key},
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 45));
    return _decode(response);
  }

  /// JSON GET with optional query parameters, for feature extensions such as
  /// `care_network_api.dart` that live outside this file.
  Future<Map<String, dynamic>> getJson(
    String path, [
    Map<String, String>? query,
  ]) async {
    final uri = Uri.parse(
      '$baseUrl$path',
    ).replace(queryParameters: query == null || query.isEmpty ? null : query);
    final response = await http
        .get(uri, headers: _headers)
        .timeout(const Duration(seconds: 20));
    return _decode(response);
  }

  Future<Map<String, dynamic>> postJson(
    String path,
    Map<String, dynamic> body, {
    String? idempotencyKey,
  }) => _post(path, body, idempotencyKey: idempotencyKey);

  Future<Map<String, dynamic>> putJson(
    String path,
    Map<String, dynamic> body,
  ) => _put(path, body);

  Future<Map<String, dynamic>> deleteJson(String path) => _delete(path);

  Future<bool> ping() async {
    try {
      final response = await http
          .get(Uri.parse('$baseUrl/health'), headers: _headers)
          .timeout(const Duration(seconds: 12));
      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  /// Register this device's push token for visit and lab notifications.
  Future<void> registerPushToken({
    required String token,
    required String platform,
  }) async {
    await _post('/v1/patient/push-tokens', {
      'token': token,
      'platform': platform,
    });
  }

  /// Remove this device's push token when the patient signs out.
  Future<void> removePushToken(String token) async {
    await _delete(
      '/v1/patient/push-tokens',
      body: jsonEncode({'token': token}),
    );
  }

  /// Request a verification code for the signed-in account (WS-1).
  Future<OtpChallenge> requestVerification({required String channel}) async {
    final json = await _post('/v1/auth/verify/request', {'channel': channel});
    return OtpChallenge.fromJson(json);
  }

  /// Confirm a verification code for the signed-in account (WS-1).
  Future<VerificationStatus> confirmVerification({
    required String channel,
    required String code,
  }) async {
    final json = await _post('/v1/auth/verify/confirm', {
      'channel': channel,
      'code': code,
    });
    final verification = json['verification'];
    if (verification is Map<String, dynamic>) {
      return VerificationStatus.fromJson(verification);
    }
    return const VerificationStatus.unverified();
  }

  Map<String, dynamic> _decode(http.Response response) {
    final body = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body);
    if (response.statusCode >= 400) {
      final message = body is Map && body['error'] != null
          ? '${body['error']}'
          : 'API ${response.statusCode}';
      throw Exception(message);
    }
    return body as Map<String, dynamic>;
  }

  Future<AuthResult> register({
    required String fullName,
    required String phone,
    required String pin,
    required DateTime birthDate,
    required String bloodType,
    String username = '',
    String email = '',
    String city = 'Douala',
    String sex = 'unspecified',
    List<String> allergies = const [],
    List<String> conditions = const [],
    String emergencyContactName = '',
    String emergencyContactPhone = '',
  }) async {
    final json = await _post('/v1/auth/register', {
      'fullName': fullName,
      'username': username,
      'phone': phone,
      'email': email,
      'pin': pin,
      'city': city,
      'birthDate': _ymd(birthDate),
      'bloodType': bloodType,
      'sex': sex,
      'allergies': allergies,
      'conditions': conditions,
      'emergencyContactName': emergencyContactName,
      'emergencyContactPhone': emergencyContactPhone,
    });
    return _authResult(json);
  }

  Future<AuthResult> login({
    required String identifier,
    required String pin,
  }) async {
    final json = await _post('/v1/auth/patient', {
      'identifier': identifier,
      'phone': identifier,
      'pin': pin,
    });
    return _authResult(json);
  }

  Future<OtpChallenge> requestOtp({
    required String identifier,
    String purpose = 'login',
    String? channel,
  }) async {
    final json = await _post('/v1/auth/otp/request', {
      'identifier': identifier,
      'audience': 'patient',
      'purpose': purpose,
      if (channel != null && channel.isNotEmpty) 'channel': channel,
    });
    return OtpChallenge.fromJson(json);
  }

  Future<AuthResult> verifyOtpLogin({
    required String identifier,
    required String code,
  }) async {
    final json = await _post('/v1/auth/otp/verify', {
      'identifier': identifier,
      'code': code,
      'audience': 'patient',
      'purpose': 'login',
    });
    return _authResult(json);
  }

  Future<String> verifyOtpReset({
    required String identifier,
    required String code,
  }) async {
    final json = await _post('/v1/auth/otp/verify', {
      'identifier': identifier,
      'code': code,
      'audience': 'patient',
      'purpose': 'reset',
    });
    final ticket = '${json['resetTicket'] ?? ''}';
    if (ticket.isEmpty) {
      throw Exception('Reset session missing. Request a new code.');
    }
    return ticket;
  }

  Future<AuthResult> resetPin({
    required String resetTicket,
    required String newPin,
  }) async {
    final json = await _post('/v1/auth/pin/reset', {
      'resetTicket': resetTicket,
      'newPin': newPin,
    });
    return _authResult(json);
  }

  AuthResult _authResult(Map<String, dynamic> json) {
    final token = '${json['token'] ?? ''}';
    if (token.isEmpty) {
      throw Exception('Missing auth token.');
    }
    updateToken(token);
    return AuthResult(
      token: token,
      patient: patientFromJson(json['patient'] as Map<String, dynamic>),
      wallet: WalletPayload.fromJson(json),
    );
  }

  Future<WalletPayload> fetchWallet() async {
    final json = await _getRevalidated('/v1/wallet');
    return WalletPayload.fromJson(json);
  }

  /// Download every record the signed-in patient owns (P0-16).
  Future<PatientExportFile> fetchPatientExport({String format = 'json'}) async {
    final normalized = format == 'text' ? 'text' : 'json';
    final response = await http
        .get(
          Uri.parse('$baseUrl/v1/patient/export?format=$normalized'),
          headers: _headers,
        )
        .timeout(const Duration(seconds: 45));
    if (response.statusCode >= 400) {
      // Errors are JSON; let the shared decoder surface the API message.
      _decode(response);
    }
    final disposition = response.headers['content-disposition'] ?? '';
    final filename =
        RegExp(r'filename="([^"]+)"').firstMatch(disposition)?.group(1) ??
        'samba-health-export.${normalized == 'text' ? 'txt' : 'json'}';
    return PatientExportFile(
      body: response.body,
      filename: filename,
      contentType: normalized == 'text'
          ? 'text/plain; charset=utf-8'
          : 'application/json; charset=utf-8',
    );
  }

  /// Permanently delete the signed-in patient's account (P0-16).
  Future<void> deleteAccount({required String pin}) async {
    await _delete(
      '/v1/patient/account',
      body: jsonEncode({'confirm': 'DELETE', 'pin': pin}),
    );
  }

  /// Revoke the current session on the server (L-13).
  Future<void> logout() async {
    await _post('/v1/auth/logout', {});
  }

  /// Revoke every session for this account, including other devices (L-13).
  Future<void> revokeAllSessions() async {
    await _post('/v1/auth/sessions/revoke-all', {});
  }

  Future<AccessGrant> createConsent({
    required String providerName,
    required String role,
    required String scope,
    required int days,
    String? idempotencyKey,
  }) async {
    final json = await _post('/v1/consents', {
      'providerName': providerName,
      'role': role,
      'scope': scope,
      'days': days,
    }, idempotencyKey: idempotencyKey);
    return accessGrantFromJson(json);
  }

  Future<void> revokeConsent(String id, {String? idempotencyKey}) async {
    await _post('/v1/consents/$id/revoke', {}, idempotencyKey: idempotencyKey);
  }

  Future<void> renewConsent(String id, {String? idempotencyKey}) async {
    await _post('/v1/consents/$id/renew', {}, idempotencyKey: idempotencyKey);
  }

  /// Ask the live AI companion (WS-3). The server assembles the patient's own
  /// record server-side; the client only sends the question. Throws when the
  /// assistant is unavailable so the UI can show that honestly instead of a
  /// canned answer.
  /// One companion turn. [lat]/[lng] (when location is already allowed) let
  /// the assistant sort labs and pharmacies by distance.
  Future<CompanionReply> askCompanion(
    String prompt, {
    double? lat,
    double? lng,
    String? lang,
    String? idempotencyKey,
  }) async {
    final json = await _post('/v1/companion', {
      'prompt': prompt,
      if (lang != null && lang.isNotEmpty) 'lang': lang,
      if (lat != null && lng != null) 'lat': lat,
      if (lat != null && lng != null) 'lng': lng,
    }, idempotencyKey: idempotencyKey, timeout: const Duration(seconds: 90));
    return CompanionReply.fromJson(json);
  }

  /// The persisted companion conversation for the signed-in patient.
  Future<CompanionThread> companionThread() async {
    final json = await _get('/v1/companion/thread');
    return CompanionThread.fromJson(json);
  }

  /// Clear the persisted companion conversation.
  Future<void> resetCompanionThread() async {
    await _delete('/v1/companion/thread');
  }

  Future<List<ClinicianProfile>> listClinicians({
    String query = '',
    String role = 'doctor',
  }) async {
    final params = <String, String>{
      if (query.trim().isNotEmpty) 'q': query.trim(),
      if (role.isNotEmpty) 'role': role,
    };
    final uri = Uri.parse(
      '$baseUrl/v1/clinicians',
    ).replace(queryParameters: params);
    final response = await http
        .get(uri, headers: _headers)
        .timeout(const Duration(seconds: 20));
    final json = _decode(response);
    return [
      for (final item in json['clinicians'] as List<dynamic>? ?? const [])
        clinicianFromJson(item as Map<String, dynamic>),
    ];
  }

  Future<BookAppointmentResult> bookAppointment({
    required String clinicianId,
    required DateTime when,
    required String reason,
    String? idempotencyKey,
  }) async {
    final json = await _post('/v1/appointments', {
      'clinicianId': clinicianId,
      'when': doualaWallClockToUtc(when).toIso8601String(),
      'reason': reason,
    }, idempotencyKey: idempotencyKey);
    return BookAppointmentResult(
      appointment: appointmentFromJson(
        json['appointment'] as Map<String, dynamic>,
      ),
      threadId: '${json['threadId'] ?? ''}',
      policy: '${json['policy'] ?? ''}',
    );
  }

  Future<NegotiateAppointmentResult> negotiateAppointment({
    required String appointmentId,
    required String action,
    DateTime? when,
    String note = '',
    String? idempotencyKey,
  }) async {
    final json = await _post('/v1/appointments/$appointmentId/negotiate', {
      'action': action,
      if (when != null) 'when': doualaWallClockToUtc(when).toIso8601String(),
      if (note.isNotEmpty) 'note': note,
    }, idempotencyKey: idempotencyKey);
    return NegotiateAppointmentResult(
      appointment: appointmentFromJson(
        json['appointment'] as Map<String, dynamic>,
      ),
      threadId: '${json['threadId'] ?? ''}',
      message: json['message'] is Map<String, dynamic>
          ? threadMessageFromJson(json['message'] as Map<String, dynamic>)
          : null,
    );
  }

  Future<AppointmentSlot> cancelAppointment(
    String appointmentId, {
    String? idempotencyKey,
  }) async {
    final json = await _post(
      '/v1/appointments/${Uri.encodeComponent(appointmentId)}/cancel',
      const <String, dynamic>{},
      idempotencyKey: idempotencyKey,
    );
    return appointmentFromJson(json['appointment'] as Map<String, dynamic>);
  }

  Future<List<ClinicianProfile>> careTeam() async {
    final json = await _get('/v1/wallet/care-team');
    return [
      for (final item in json['careTeam'] as List<dynamic>? ?? const [])
        clinicianFromJson(item as Map<String, dynamic>),
    ];
  }

  Future<List<CareFacility>> listFacilities({
    String query = '',
    String kind = '',
    double? lat,
    double? lng,
  }) async {
    final params = <String, String>{
      if (query.trim().isNotEmpty) 'q': query.trim(),
      if (kind.trim().isNotEmpty) 'kind': kind.trim(),
      if (lat != null) 'lat': lat.toStringAsFixed(6),
      if (lng != null) 'lng': lng.toStringAsFixed(6),
    };
    final uri = Uri.parse(
      '$baseUrl/v1/care/facilities',
    ).replace(queryParameters: params.isEmpty ? null : params);
    final response = await http
        .get(uri, headers: _headers)
        .timeout(const Duration(seconds: 20));
    final json = _decode(response);
    return [
      for (final item in json['facilities'] as List<dynamic>? ?? const [])
        careFacilityFromJson(item as Map<String, dynamic>),
    ];
  }

  Future<RefillRequest> requestRefill({
    required String recordId,
    String note = '',
  }) async {
    final json = await _post('/v1/refills', {
      'recordId': recordId,
      if (note.trim().isNotEmpty) 'note': note.trim(),
    });
    return refillRequestFromJson(json['refillRequest'] as Map<String, dynamic>);
  }

  /// Persist the app's UI language so anything the server sends outside the
  /// app (renewal reminders) arrives in the language the patient reads.
  Future<String> updateLanguage(String code) async {
    final json = await _put('/v1/patient/language', {'language': code});
    return '${json['language'] ?? code}';
  }

  Future<List<RefillRequest>> listRefills() async {
    final json = await _get('/v1/refills');
    return [
      for (final item in json['refillRequests'] as List<dynamic>? ?? const [])
        refillRequestFromJson(item as Map<String, dynamic>),
    ];
  }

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
    String? username,
  }) async {
    final json = await _put('/v1/patient/profile', {
      'fullName': fullName,
      'birthDate': _ymd(birthDate),
      'city': city,
      'bloodType': bloodType,
      'sex': sex,
      'allergies': allergies,
      'conditions': conditions,
      'emergencyContactName': emergencyContactName,
      'emergencyContactPhone': emergencyContactPhone,
      'photoBase64': ?photoBase64,
      if (clearPhoto) 'clearPhoto': true,
      if (username != null) 'username': username,
    }, idempotencyKey: idempotencyKey);
    return WalletPayload.fromJson(json);
  }

  Future<Map<String, dynamic>> requestPhoneChange({required String newPhone}) async {
    return _post('/v1/patient/change-phone/request', {'newPhone': newPhone});
  }

  Future<WalletPayload> confirmPhoneChange({required String newPhone, required String code}) async {
    final json = await _post('/v1/patient/change-phone/confirm', {'newPhone': newPhone, 'code': code});
    return WalletPayload.fromJson(json);
  }

  Future<List<String>> doctorSlots({
    required String clinicianId,
    required DateTime day,
  }) async {
    final date =
        '${day.year.toString().padLeft(4, '0')}-${day.month.toString().padLeft(2, '0')}-${day.day.toString().padLeft(2, '0')}';
    final json = await _get(
      '/v1/clinicians/${Uri.encodeComponent(clinicianId)}/slots?date=$date',
    );
    return [
      for (final item in json['slots'] as List<dynamic>? ?? const [])
        '${(item as Map)['when'] ?? ''}',
    ].where((item) => item.isNotEmpty).toList();
  }

  Future<BillingSummary> fetchBillingSummary() async {
    final json = await _get('/v1/billing/summary');
    return billingSummaryFromJson(json);
  }

  Future<BillingPaymentResult> payBill({
    required String accountId,
    required double amount,
    required String method,
    required String last4,
  }) async {
    final json = await _post('/v1/billing/pay', {
      'accountId': accountId,
      'amount': amount,
      'method': method,
      'last4': last4,
    });
    return BillingPaymentResult(
      payment: billingPaymentFromJson(json['payment'] as Map<String, dynamic>),
      account: billingAccountFromJson(json['account'] as Map<String, dynamic>),
      summary: billingSummaryFromJson(json['summary'] as Map<String, dynamic>),
    );
  }

  Future<BillingSummary> updateBillingPreferences({
    bool? paperless,
    bool? autopay,
  }) async {
    final json = await _put('/v1/billing/preferences', {
      'paperless': ?paperless,
      'autopay': ?autopay,
    });
    return billingSummaryFromJson(json['summary'] as Map<String, dynamic>);
  }

  Future<List<MessageThread>> listMessageThreads() async {
    final json = await _get('/v1/messages/threads');
    return [
      for (final item in json['threads'] as List<dynamic>? ?? const [])
        messageThreadFromJson(item as Map<String, dynamic>),
    ];
  }

  Future<MessageThreadDetail> fetchMessageThread(String threadId) async {
    final json = await _get(
      '/v1/messages/threads/${Uri.encodeComponent(threadId)}',
    );
    final negotiation = json['negotiation'];
    return MessageThreadDetail(
      thread: messageThreadFromJson(json['thread'] as Map<String, dynamic>),
      messages: [
        for (final item in json['messages'] as List<dynamic>? ?? const [])
          threadMessageFromJson(item as Map<String, dynamic>),
      ],
      negotiation: negotiation is Map<String, dynamic>
          ? appointmentFromJson(negotiation)
          : null,
    );
  }

  Future<ThreadMessage> sendMessage({
    required String body,
    String? clinicianId,
    String? threadId,
    String? patientPhone,
    String? idempotencyKey,
  }) async {
    final json = await _post('/v1/messages', {
      'body': body,
      if (clinicianId != null && clinicianId.isNotEmpty)
        'clinicianId': clinicianId,
      if (threadId != null && threadId.isNotEmpty) 'threadId': threadId,
      if (patientPhone != null && patientPhone.isNotEmpty)
        'patientPhone': patientPhone,
    }, idempotencyKey: idempotencyKey);
    return threadMessageFromJson(json['message'] as Map<String, dynamic>);
  }

  Future<Map<String, dynamic>> shareConsentInThread({
    required String clinicianId,
  }) async {
    return _post('/v1/messages/share-consent', {
      'clinicianId': clinicianId,
    });
  }

  Future<ThreadMessage> submitSurvey({
    required String surveyMessageId,
    required Map<String, dynamic> answers,
  }) async {
    final json = await _post(
      '/v1/messages/surveys/${Uri.encodeComponent(surveyMessageId)}/submit',
      {'answers': answers},
    );
    return threadMessageFromJson(json['message'] as Map<String, dynamic>);
  }
}

class WalletPayload {
  const WalletPayload({
    required this.records,
    required this.grants,
    required this.logs,
    required this.appointment,
    this.patient,
    this.reminders = const [],
    this.careTeam = const [],
    this.refillRequests = const [],
    this.labOrders = const [],
    this.verification = const VerificationStatus.unverified(),
  });

  final List<HealthEvent> records;
  final List<AccessGrant> grants;
  final List<AccessLog> logs;
  final AppointmentSlot appointment;
  final PatientProfile? patient;
  final List<CareReminder> reminders;
  final List<ClinicianProfile> careTeam;
  final List<RefillRequest> refillRequests;
  final List<LabOrder> labOrders;
  final VerificationStatus verification;

  factory WalletPayload.fromJson(Map<String, dynamic> json) {
    final rawAppointment = json['appointment'];
    final rawPatient = json['patient'];
    final rawVerification = json['verification'];
    return WalletPayload(
      patient: rawPatient is Map<String, dynamic>
          ? patientFromJson(rawPatient)
          : null,
      verification: rawVerification is Map<String, dynamic>
          ? VerificationStatus.fromJson(rawVerification)
          : const VerificationStatus.unverified(),
      records: [
        for (final item in json['records'] as List<dynamic>? ?? const [])
          healthEventFromJson(item as Map<String, dynamic>),
      ],
      grants: [
        for (final item in json['consents'] as List<dynamic>? ?? const [])
          accessGrantFromJson(item as Map<String, dynamic>),
      ],
      logs: [
        for (final item in json['logs'] as List<dynamic>? ?? const [])
          accessLogFromJson(item as Map<String, dynamic>),
      ],
      appointment: rawAppointment is Map<String, dynamic>
          ? appointmentFromJson(rawAppointment)
          : AppointmentSlot(
              id: 'none',
              facility: 'Not scheduled',
              clinician: 'Your clinician',
              when: DateTime.now(),
              reason: 'No appointment scheduled',
            ),
      reminders: [
        for (final item in json['reminders'] as List<dynamic>? ?? const [])
          careReminderFromJson(item as Map<String, dynamic>),
      ],
      careTeam: [
        for (final item in json['careTeam'] as List<dynamic>? ?? const [])
          clinicianFromJson(item as Map<String, dynamic>),
      ],
      refillRequests: [
        for (final item in json['refillRequests'] as List<dynamic>? ?? const [])
          refillRequestFromJson(item as Map<String, dynamic>),
      ],
      labOrders: [
        for (final item in json['labOrders'] as List<dynamic>? ?? const [])
          labOrderFromJson(item as Map<String, dynamic>),
      ],
    );
  }
}

DateTime _date(dynamic value) => DateTime.parse(value as String);

/// A GET body kept for `If-None-Match` revalidation.
class _RevalidatedGet {
  const _RevalidatedGet({required this.etag, required this.body});

  final String etag;
  final Map<String, dynamic> body;
}

PatientProfile patientFromJson(Map<String, dynamic> json) {
  final allergies = json['allergies'];
  final conditions = json['conditions'];
  final rawCerts = json['certifications'];
  final certifications = <String, FieldCertification>{};
  if (rawCerts is Map) {
    for (final entry in rawCerts.entries) {
      final value = entry.value;
      if (value is! Map) continue;
      final map = Map<String, dynamic>.from(value);
      final at = DateTime.tryParse('${map['certifiedAt'] ?? ''}');
      if (at == null) continue;
      certifications['${entry.key}'] = FieldCertification(
        clinicianId: '${map['clinicianId'] ?? ''}',
        clinicianName: '${map['clinicianName'] ?? ''}',
        facility: '${map['facility'] ?? ''}',
        certifiedAt: at,
        value: '${map['value'] ?? ''}',
      );
    }
  }
  double? asDouble(dynamic value) {
    if (value == null || '$value'.trim().isEmpty) return null;
    return double.tryParse('$value');
  }

  return PatientProfile(
    sambaId: json['sambaId'] as String? ?? 'SH-NEW',
    fullName: json['fullName'] as String? ?? '',
    username: json['username'] as String? ?? '',
    phone: json['phone'] as String? ?? '',
    email: json['email'] as String? ?? '',
    birthDate: json['birthDate'] != null
        ? DateTime.tryParse('${json['birthDate']}') ?? DateTime(1990, 1, 1)
        : DateTime(1990, 1, 1),
    city: json['city'] as String? ?? '',
    bloodType: json['bloodType'] as String? ?? 'Unknown',
    heightCm: asDouble(json['heightCm']),
    weightKg: asDouble(json['weightKg']),
    allergies: allergies is List
        ? [for (final item in allergies) '$item']
        : const <String>[],
    conditions: conditions is List
        ? [for (final item in conditions) '$item']
        : const <String>[],
    sex: json['sex'] as String? ?? 'unspecified',
    emergencyContactName: json['emergencyContactName'] as String? ?? '',
    emergencyContactPhone: json['emergencyContactPhone'] as String? ?? '',
    photoUrl: json['photoUrl'] as String? ?? '',
    certifications: certifications,
  );
}

class OtpChallenge {
  const OtpChallenge({
    required this.channel,
    required this.maskedDest,
    required this.expiresInSec,
    required this.policy,
    this.devOtp = '',
    this.via = '',
  });

  final String channel;
  final String maskedDest;
  final int expiresInSec;
  final String policy;
  final String devOtp;
  final String via;

  factory OtpChallenge.fromJson(Map<String, dynamic> json) {
    return OtpChallenge(
      channel: '${json['channel'] ?? ''}',
      maskedDest: '${json['maskedDest'] ?? ''}',
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 600,
      policy: '${json['policy'] ?? ''}',
      devOtp: '${json['devOtp'] ?? ''}',
      via: '${json['via'] ?? ''}',
    );
  }
}

AppointmentSlot appointmentFromJson(Map<String, dynamic> json) {
  return AppointmentSlot(
    id: json['id'] as String? ?? 'none',
    facility: json['facility'] as String? ?? '',
    clinician: json['clinician'] as String? ?? '',
    when: _date(json['when']),
    reason: json['reason'] as String? ?? '',
    clinicianId: json['clinicianId'] as String? ?? '',
    specialty: json['specialty'] as String? ?? '',
    city: json['city'] as String? ?? '',
    status: json['status'] as String? ?? '',
    threadId: json['threadId'] as String? ?? '',
    declineReason: json['declineReason'] as String? ?? '',
    proposedBy: json['proposedBy'] as String? ?? '',
  );
}

class BookAppointmentResult {
  const BookAppointmentResult({
    required this.appointment,
    required this.threadId,
    required this.policy,
  });

  final AppointmentSlot appointment;
  final String threadId;
  final String policy;
}

class NegotiateAppointmentResult {
  const NegotiateAppointmentResult({
    required this.appointment,
    required this.threadId,
    this.message,
  });

  final AppointmentSlot appointment;
  final String threadId;
  final ThreadMessage? message;
}

ClinicianProfile clinicianFromJson(Map<String, dynamic> json) {
  final languages = json['languages'];
  return ClinicianProfile(
    id: json['id'] as String? ?? '',
    username: json['username'] as String? ?? '',
    fullName: json['fullName'] as String? ?? '',
    title: json['title'] as String? ?? '',
    role: json['role'] as String? ?? 'doctor',
    specialty: json['specialty'] as String? ?? '',
    facility: json['facility'] as String? ?? '',
    city: json['city'] as String? ?? '',
    yearsExperience: (json['yearsExperience'] as num?)?.toInt() ?? 0,
    languages: languages is List
        ? [for (final item in languages) '$item']
        : const <String>[],
    bio: json['bio'] as String? ?? '',
    relationship: json['relationship'] as String? ?? '',
    source: json['source'] as String? ?? '',
  );
}

CareReminder careReminderFromJson(Map<String, dynamic> json) {
  return CareReminder(
    id: json['id'] as String? ?? '',
    kind: json['kind'] as String? ?? '',
    title: json['title'] as String? ?? '',
    body: json['body'] as String? ?? '',
    when: _date(json['when'] ?? DateTime.now().toIso8601String()),
    route: json['route'] as String? ?? '',
  );
}

RefillRequest refillRequestFromJson(Map<String, dynamic> json) {
  return RefillRequest(
    id: json['id'] as String? ?? '',
    recordId: json['recordId'] as String? ?? '',
    medication: json['medication'] as String? ?? '',
    dose: json['dose'] as String? ?? '',
    status: json['status'] as String? ?? 'pending',
    requestedAt: _date(json['requestedAt'] ?? DateTime.now().toIso8601String()),
    facility: json['facility'] as String? ?? '',
    prescribedBy: json['prescribedBy'] as String? ?? '',
    note: json['note'] as String? ?? '',
    pharmacyId: json['pharmacyId'] as String? ?? '',
    pharmacyName: json['pharmacyName'] as String? ?? '',
    delivery: json['delivery'] == true,
  );
}

LabOrder labOrderFromJson(Map<String, dynamic> json) {
  final closed = json['closedAt'];
  return LabOrder(
    id: json['id'] as String? ?? '',
    test: json['test'] as String? ?? '',
    reason: json['reason'] as String? ?? '',
    priority: json['priority'] as String? ?? 'routine',
    status: json['status'] as String? ?? 'pending',
    clinicianName: json['clinicianName'] as String? ?? '',
    facility: json['facility'] as String? ?? '',
    createdAt: _date(json['createdAt'] ?? DateTime.now().toIso8601String()),
    closedAt: closed is String && closed.isNotEmpty
        ? DateTime.tryParse(closed)
        : null,
  );
}

CareFacility careFacilityFromJson(Map<String, dynamic> json) {
  return CareFacility(
    id: json['id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    kind: json['kind'] as String? ?? 'clinic',
    specialty: json['specialty'] as String? ?? '',
    city: json['city'] as String? ?? '',
    address: json['address'] as String? ?? '',
    phone: json['phone'] as String? ?? '',
    hours: json['hours'] as String? ?? '',
    waitMinutes: (json['waitMinutes'] as num?)?.toInt() ?? 0,
    acceptsWalkIn: json['acceptsWalkIn'] as bool? ?? false,
    distanceKm: (json['distanceKm'] as num?)?.toDouble(),
  );
}

MessageThread messageThreadFromJson(Map<String, dynamic> json) {
  final last = json['lastMessage'];
  return MessageThread(
    id: json['id'] as String? ?? '',
    clinicianId: json['clinicianId'] as String? ?? '',
    patientPhone: json['patientPhone'] as String? ?? '',
    patientName: json['patientName'] as String? ?? '',
    clinicianName: json['clinicianName'] as String? ?? '',
    clinicianPhotoUrl: json['clinicianPhotoUrl'] as String? ?? '',
    patientPhotoUrl: json['patientPhotoUrl'] as String? ?? '',
    clinicianSpecialty: json['clinicianSpecialty'] as String? ?? '',
    clinicianFacility: json['clinicianFacility'] as String? ?? '',
    unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
    lastMessage: last is Map<String, dynamic>
        ? threadMessageFromJson(last)
        : null,
    updatedAt: json['updatedAt'] != null ? _date(json['updatedAt']) : null,
  );
}

ThreadMessage threadMessageFromJson(Map<String, dynamic> json) {
  final meta = json['meta'];
  return ThreadMessage(
    id: json['id'] as String? ?? '',
    sender: json['sender'] as String? ?? '',
    body: json['body'] as String? ?? '',
    createdAt: _date(json['createdAt']),
    kind: json['kind'] as String? ?? 'chat',
    meta: meta is Map<String, dynamic>
        ? Map<String, dynamic>.from(meta)
        : const <String, dynamic>{},
  );
}

class MessageThreadDetail {
  const MessageThreadDetail({
    required this.thread,
    required this.messages,
    this.negotiation,
  });

  final MessageThread thread;
  final List<ThreadMessage> messages;
  final AppointmentSlot? negotiation;
}

double _asMoney(dynamic value) {
  if (value is num) return value.toDouble();
  return double.tryParse('$value') ?? 0;
}

BillingCharge billingChargeFromJson(Map<String, dynamic> json) {
  return BillingCharge(
    id: json['id'] as String? ?? '',
    label: json['label'] as String? ?? '',
    amount: _asMoney(json['amount']),
  );
}

BillingAccount billingAccountFromJson(Map<String, dynamic> json) {
  return BillingAccount(
    id: json['id'] as String? ?? '',
    visitLabel: json['visitLabel'] as String? ?? '',
    facility: json['facility'] as String? ?? '',
    serviceDate: json['serviceDate'] as String? ?? '',
    statementDate: json['statementDate'] as String? ?? '',
    dueDate: json['dueDate'] as String? ?? '',
    guarantorName: json['guarantorName'] as String? ?? '',
    status: json['status'] as String? ?? 'open',
    charges: [
      for (final item in json['charges'] as List<dynamic>? ?? const [])
        billingChargeFromJson(item as Map<String, dynamic>),
    ],
    chargesTotal: _asMoney(json['chargesTotal']),
    insurancePaid: _asMoney(json['insurancePaid']),
    adjustments: _asMoney(json['adjustments']),
    paid: _asMoney(json['paid']),
    balance: _asMoney(json['balance']),
    overdue: json['overdue'] == true,
  );
}

BillingStatement billingStatementFromJson(Map<String, dynamic> json) {
  return BillingStatement(
    id: json['id'] as String? ?? '',
    accountId: json['accountId'] as String? ?? '',
    visitLabel: json['visitLabel'] as String? ?? '',
    facility: json['facility'] as String? ?? '',
    statementDate: json['statementDate'] as String? ?? '',
    dueDate: json['dueDate'] as String? ?? '',
    balance: _asMoney(json['balance']),
    status: json['status'] as String? ?? 'open',
    overdue: json['overdue'] == true,
  );
}

BillingPayment billingPaymentFromJson(Map<String, dynamic> json) {
  return BillingPayment(
    id: json['id'] as String? ?? '',
    accountId: json['accountId'] as String? ?? '',
    visitLabel: json['visitLabel'] as String? ?? '',
    facility: json['facility'] as String? ?? '',
    amount: _asMoney(json['amount']),
    currency: json['currency'] as String? ?? 'XAF',
    method: json['method'] as String? ?? 'card',
    last4: json['last4'] as String? ?? '',
    status: json['status'] as String? ?? 'completed',
    paidAt: _date(json['paidAt']),
    confirmation: json['confirmation'] as String? ?? '',
  );
}

BillingPreferences billingPreferencesFromJson(Map<String, dynamic> json) {
  return BillingPreferences(
    paperless: json['paperless'] != false,
    autopay: json['autopay'] == true,
  );
}

BillingSummary billingSummaryFromJson(Map<String, dynamic> json) {
  return BillingSummary(
    currency: json['currency'] as String? ?? 'XAF',
    totalBalance: _asMoney(json['totalBalance']),
    overdueBalance: _asMoney(json['overdueBalance']),
    openAccounts: (json['openAccounts'] as num?)?.toInt() ?? 0,
    accounts: [
      for (final item in json['accounts'] as List<dynamic>? ?? const [])
        billingAccountFromJson(item as Map<String, dynamic>),
    ],
    statements: [
      for (final item in json['statements'] as List<dynamic>? ?? const [])
        billingStatementFromJson(item as Map<String, dynamic>),
    ],
    payments: [
      for (final item in json['payments'] as List<dynamic>? ?? const [])
        billingPaymentFromJson(item as Map<String, dynamic>),
    ],
    preferences: json['preferences'] is Map<String, dynamic>
        ? billingPreferencesFromJson(
            json['preferences'] as Map<String, dynamic>,
          )
        : const BillingPreferences(paperless: true, autopay: false),
    policy: json['policy'] as String? ?? '',
  );
}

class BillingPaymentResult {
  const BillingPaymentResult({
    required this.payment,
    required this.account,
    required this.summary,
  });

  final BillingPayment payment;
  final BillingAccount account;
  final BillingSummary summary;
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
