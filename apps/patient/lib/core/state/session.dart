import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../data/api/care_network_api.dart';
import '../platform/location.dart';
import 'locale_controller.dart';
import '../platform/push_service.dart';
import '../../data/api/samba_api.dart';
import '../../data/local/local_store.dart';
import '../../data/models/models.dart';

class SessionState {
  const SessionState({
    required this.onboarded,
    required this.registered,
    required this.signedIn,
    required this.offline,
    this.fullName = '',
    this.phone = '',
    this.token = '',
  });

  final bool onboarded;
  final bool registered;
  final bool signedIn;
  final bool offline;
  final String fullName;
  final String phone;
  final String token;

  SessionState copyWith({
    bool? onboarded,
    bool? registered,
    bool? signedIn,
    bool? offline,
    String? fullName,
    String? phone,
    String? token,
  }) {
    return SessionState(
      onboarded: onboarded ?? this.onboarded,
      registered: registered ?? this.registered,
      signedIn: signedIn ?? this.signedIn,
      offline: offline ?? this.offline,
      fullName: fullName ?? this.fullName,
      phone: phone ?? this.phone,
      token: token ?? this.token,
    );
  }
}

class SessionNotifier extends StateNotifier<SessionState> {
  SessionNotifier(this._wallet, this._store, {PushRegistrar? push})
    : _push = push ?? FirebasePushRegistrar(),
      super(
        const SessionState(
          onboarded: false,
          registered: false,
          signedIn: false,
          offline: true,
        ),
      ) {
    _restore();
  }

  final WalletController _wallet;
  final LocalStore _store;
  final PushRegistrar _push;
  StreamSubscription<PushCredentials>? _pushSub;
  String? _pushToken;

  void _restore() {
    final raw = _store.get(LocalStore.sessionKey);
    if (raw == null) return;
    final json = jsonDecode(raw) as Map<String, dynamic>;
    final token = json['token'] as String? ?? '';
    var signedIn = json['signedIn'] as bool? ?? false;
    var registered = json['registered'] as bool? ?? false;
    var onboarded = json['onboarded'] as bool? ?? false;
    // Older builds omitted registered. A live token means the user is already in.
    if (token.isNotEmpty || signedIn) {
      signedIn = token.isNotEmpty ? true : signedIn;
      registered = true;
      onboarded = true;
    }
    state = SessionState(
      onboarded: onboarded,
      registered: registered,
      signedIn: signedIn,
      offline: json['offline'] as bool? ?? true,
      fullName: json['fullName'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      token: token,
    );
    if (state.token.isNotEmpty) {
      _wallet.setAuthToken(state.token);
    }
    if (state.signedIn) {
      Future<void>.microtask(() async {
        await _persist();
        await _validateRestoredSession();
      });
    }
  }

  Future<void> _validateRestoredSession() async {
    try {
      await _wallet.refreshFromApi();
      state = state.copyWith(offline: false);
      await _persist();
      unawaited(_syncPushToken());
    } catch (error) {
      final message = '$error';
      if (message.contains('Sign in required') ||
          message.contains('401') ||
          message.contains('Unauthorized')) {
        signOut();
      }
    }
  }

  Future<void> _persist() {
    return _store.set(
      LocalStore.sessionKey,
      jsonEncode({
        'onboarded': state.onboarded,
        'registered': state.registered,
        'signedIn': state.signedIn,
        'offline': state.offline,
        'fullName': state.fullName,
        'phone': state.phone,
        'token': state.token,
      }),
    );
  }

  void completeOnboarding() {
    state = state.copyWith(onboarded: true);
    _persist();
  }

  Future<void> register({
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
    final result = await _wallet.registerOnApi(
      fullName: fullName,
      phone: phone,
      username: username,
      email: email,
      pin: pin,
      city: city,
      birthDate: birthDate,
      bloodType: bloodType,
      sex: sex,
      allergies: allergies,
      conditions: conditions,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
    );
    state = state.copyWith(
      onboarded: true,
      registered: true,
      signedIn: true,
      offline: false,
      fullName: result.patient.fullName,
      phone: phone,
      token: result.token,
    );
    await _persist();
    unawaited(_syncPushToken());
  }

  /// Whether a push-provider configuration exists in this build.
  bool get pushConfigured => _push.isConfigured;

  /// Ask for a push token now (from the Notifications setting).
  Future<bool> enablePush() async {
    if (!_push.isConfigured) return false;
    await _syncPushToken();
    return _pushToken != null;
  }

  /// Ask Firebase for this device's FCM token and store it on the account.
  /// Best effort: missing Firebase config or a denied permission never blocks
  /// sign-in.
  Future<void> _syncPushToken() async {
    if (!_push.isConfigured) return;
    final authToken = state.token;
    if (!state.signedIn || authToken.isEmpty) return;
    try {
      final credentials = await _push.requestToken();
      if (credentials == null) return;
      if (!state.signedIn || state.token != authToken) return;
      await _wallet.registerPushToken(
        token: credentials.token,
        platform: credentials.platform,
      );
      if (!state.signedIn || state.token != authToken) return;
      _pushToken = credentials.token;
      _pushSub ??= _push.onTokenRefresh.listen(_onPushTokenRefresh);
    } catch (_) {
      // The app keeps working offline or when the push service is unavailable.
    }
  }

  Future<void> _onPushTokenRefresh(PushCredentials next) async {
    if (!state.signedIn || state.token.isEmpty) return;
    final previous = _pushToken;
    if (previous != null && previous != next.token) {
      try {
        await _wallet.removePushToken(previous);
      } catch (_) {
        // The old token may already be gone on the server.
      }
    }
    if (!state.signedIn || state.token.isEmpty) return;
    try {
      await _wallet.registerPushToken(
        token: next.token,
        platform: next.platform,
      );
      _pushToken = next.token;
    } catch (_) {
      // The next sign-in tries again with the new token.
    }
  }

  Future<void> _dropPushToken() async {
    final token = _pushToken;
    _pushToken = null;
    // Start the removal while the bearer token is still attached.
    final removal = token == null ? null : _wallet.removePushToken(token);
    await _pushSub?.cancel();
    _pushSub = null;
    if (removal == null) return;
    try {
      await removal;
    } catch (_) {
      // Signing out must still succeed offline.
    }
  }

  Future<void> signIn({required String identifier, required String pin}) async {
    final result = await _wallet.loginOnApi(identifier: identifier, pin: pin);
    state = state.copyWith(
      signedIn: true,
      onboarded: true,
      registered: true,
      offline: false,
      fullName: result.patient.fullName,
      phone: result.patient.phone,
      token: result.token,
    );
    await _persist();
    unawaited(_syncPushToken());
  }

  Future<OtpChallenge> requestLoginCode({
    required String identifier,
    String? channel,
  }) {
    return _wallet.requestOtp(
      identifier: identifier,
      purpose: 'login',
      channel: channel,
    );
  }

  Future<void> signInWithCode({
    required String identifier,
    required String code,
  }) async {
    final result = await _wallet.verifyOtpLogin(
      identifier: identifier,
      code: code,
    );
    state = state.copyWith(
      signedIn: true,
      onboarded: true,
      registered: true,
      offline: false,
      fullName: result.patient.fullName,
      phone: result.patient.phone,
      token: result.token,
    );
    await _persist();
    unawaited(_syncPushToken());
  }

  Future<OtpChallenge> requestResetCode({
    required String identifier,
    String? channel,
  }) {
    return _wallet.requestOtp(
      identifier: identifier,
      purpose: 'reset',
      channel: channel,
    );
  }

  Future<String> verifyResetCode({
    required String identifier,
    required String code,
  }) {
    return _wallet.verifyOtpReset(identifier: identifier, code: code);
  }

  Future<void> completePinReset({
    required String resetTicket,
    required String newPin,
  }) async {
    final result = await _wallet.resetPin(
      resetTicket: resetTicket,
      newPin: newPin,
    );
    state = state.copyWith(
      signedIn: true,
      onboarded: true,
      registered: true,
      offline: false,
      fullName: result.patient.fullName,
      phone: result.patient.phone,
      token: result.token,
    );
    await _persist();
    unawaited(_syncPushToken());
  }

  Future<void> updateProfile({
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
    String? username,
  }) async {
    final patient = await _wallet.updateProfileOnApi(
      fullName: fullName,
      birthDate: birthDate,
      city: city,
      bloodType: bloodType,
      sex: sex,
      allergies: allergies,
      conditions: conditions,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
      photoBase64: photoBase64,
      clearPhoto: clearPhoto,
      username: username,
    );
    state = state.copyWith(fullName: patient.fullName);
    await _persist();
  }

  /// Best-effort report of the patient's language choice to the API.
  Future<void> saveLanguage(String code) => _wallet.syncLanguage(code);

  void signOut({bool everywhere = false}) {
    // Fire the revoke and device removal before the local token is cleared:
    // both requests capture the current bearer token synchronously.
    unawaited(_dropPushToken());
    unawaited(_wallet.endSession(everywhere: everywhere));
    _wallet.clearAuthToken();
    state = state.copyWith(
      signedIn: false,
      token: '',
      phone: '',
      fullName: '',
    );
    _persist();
  }

  /// Delete the remote account, then remove every local trace of it.
  Future<void> deleteAccount({required String pin}) async {
    await _dropPushToken();
    await _wallet.deleteAccount(pin: pin);
    state = const SessionState(
      onboarded: true,
      registered: false,
      signedIn: false,
      offline: false,
    );
    await _persist();
  }

  void toggleOffline() {
    final goingOnline = state.offline;
    state = state.copyWith(offline: !state.offline);
    _persist();
    if (goingOnline) {
      _wallet.replayAndRefresh();
    }
  }

  @override
  void dispose() {
    _pushSub?.cancel();
    _pushSub = null;
    unawaited(_push.dispose());
    super.dispose();
  }
}

final localStoreProvider = Provider<LocalStore>((ref) {
  throw StateError('LocalStore must be provided in main.');
});

final walletProvider = StateNotifierProvider<WalletController, WalletSnapshot>((
  ref,
) {
  return WalletController(
    store: ref.watch(localStoreProvider),
    api: SambaApi(
      baseUrl: ref.watch(localStoreProvider).get(LocalStore.apiKey),
    ),
  );
});

final sessionProvider = StateNotifierProvider<SessionNotifier, SessionState>((
  ref,
) {
  return SessionNotifier(
    ref.read(walletProvider.notifier),
    ref.watch(localStoreProvider),
  );
});

final patientProvider = Provider<PatientProfile>((ref) {
  final wallet = ref.watch(walletProvider);
  final session = ref.watch(sessionProvider);
  if (wallet.patient != null) return wallet.patient!;
  return PatientProfile(
    sambaId: 'SH-NEW',
    fullName: session.fullName.isEmpty ? 'Patient' : session.fullName,
    phone: session.phone,
    birthDate: DateTime(1990, 1, 1),
    city: '',
    bloodType: 'Unknown',
    allergies: const [],
    conditions: const [],
  );
});

final eventsProvider = Provider<List<HealthEvent>>((ref) {
  return ref.watch(walletProvider).records;
});

class WalletSnapshot {
  const WalletSnapshot({
    required this.records,
    required this.grants,
    required this.logs,
    required this.queue,
    required this.appointment,
    required this.apiBaseUrl,
    this.patient,
    this.apiReachable = false,
    this.reminders = const [],
    this.careTeam = const [],
    this.refillRequests = const [],
    this.labOrders = const [],
    this.labBookings = const [],
    this.verification = const VerificationStatus.unverified(),
  });

  final List<HealthEvent> records;
  final List<AccessGrant> grants;
  final List<AccessLog> logs;
  final List<SyncItem> queue;
  final AppointmentSlot appointment;
  final String apiBaseUrl;
  final PatientProfile? patient;
  final bool apiReachable;
  final List<CareReminder> reminders;
  final List<ClinicianProfile> careTeam;
  final List<RefillRequest> refillRequests;
  final List<LabOrder> labOrders;
  final List<LabBooking> labBookings;
  final VerificationStatus verification;

  WalletSnapshot copyWith({
    List<HealthEvent>? records,
    List<AccessGrant>? grants,
    List<AccessLog>? logs,
    List<SyncItem>? queue,
    AppointmentSlot? appointment,
    String? apiBaseUrl,
    PatientProfile? patient,
    bool? apiReachable,
    bool clearPatient = false,
    List<CareReminder>? reminders,
    List<ClinicianProfile>? careTeam,
    List<RefillRequest>? refillRequests,
    List<LabOrder>? labOrders,
    List<LabBooking>? labBookings,
    VerificationStatus? verification,
  }) {
    return WalletSnapshot(
      records: records ?? this.records,
      grants: grants ?? this.grants,
      logs: logs ?? this.logs,
      queue: queue ?? this.queue,
      appointment: appointment ?? this.appointment,
      apiBaseUrl: apiBaseUrl ?? this.apiBaseUrl,
      patient: clearPatient ? null : (patient ?? this.patient),
      apiReachable: apiReachable ?? this.apiReachable,
      reminders: reminders ?? this.reminders,
      careTeam: careTeam ?? this.careTeam,
      refillRequests: refillRequests ?? this.refillRequests,
      labOrders: labOrders ?? this.labOrders,
      labBookings: labBookings ?? this.labBookings,
      verification: verification ?? this.verification,
    );
  }
}

class WalletController extends StateNotifier<WalletSnapshot> {
  WalletController({required LocalStore store, SambaApi? api})
    : _store = store,
      _api = api ?? SambaApi(baseUrl: store.get(LocalStore.apiKey)),
      super(_readCached(store)) {
    final token = store.get(LocalStore.tokenKey);
    if (token != null && token.isNotEmpty) {
      _api.updateToken(token);
    }
    // Drop stale localhost API settings when running on the live web host.
    final resolved = resolveApiBaseUrl(store.get(LocalStore.apiKey));
    if (resolved != _api.baseUrl) {
      _api.updateBaseUrl(resolved);
      _store.set(LocalStore.apiKey, resolved);
    }
    state = state.copyWith(apiBaseUrl: _api.baseUrl);
    Future<void>.microtask(probeApi);
  }

  final LocalStore _store;
  final SambaApi _api;
  static const _uuid = Uuid();

  String get apiBaseUrl => _api.baseUrl;

  SambaApi get apiForCompanion => _api;

  void setAuthToken(String token) {
    _api.updateToken(token);
    _store.set(LocalStore.tokenKey, token);
  }

  void clearAuthToken() {
    _api.updateToken('');
    _store.remove(LocalStore.tokenKey);
  }

  /// Revoke the session that opened the wallet, or every session when the
  /// patient chose "sign out everywhere". The call is deliberately best
  /// effort: signing out must still work offline, where the token simply
  /// expires server-side.
  Future<void> endSession({bool everywhere = false}) async {
    try {
      if (everywhere) {
        await _api.revokeAllSessions();
      } else {
        await _api.logout();
      }
    } catch (_) {
      // Local sign-out wins over a network failure.
    }
  }

  /// Fetch the signed-in patient's complete export without caching it locally.
  Future<PatientExportFile> exportPatientData({String format = 'json'}) =>
      _api.fetchPatientExport(format: format);

  /// Delete the server account and wipe the offline copy. The caller signs out.
  Future<void> deleteAccount({required String pin}) async {
    await _api.deleteAccount(pin: pin);
    clearAuthToken();
    await _store.remove(LocalStore.walletKey);
    await _store.remove(LocalStore.sessionKey);
    state = WalletSnapshot(
      records: const [],
      grants: const [],
      logs: const [],
      queue: const [],
      appointment: _emptyAppointment,
      apiBaseUrl: _api.baseUrl,
      apiReachable: true,
    );
  }

  /// Mirror the UI language to the API so server-sent messages (renewal
  /// reminders) match it. Best effort: offline or an older API must never
  /// break the local language switch.
  Future<void> registerPushToken({
    required String token,
    required String platform,
  }) => _api.registerPushToken(token: token, platform: platform);

  Future<void> removePushToken(String token) => _api.removePushToken(token);

  Future<void> syncLanguage(String code) async {
    final token = _store.get(LocalStore.tokenKey) ?? '';
    if (token.isEmpty) return;
    try {
      await _api.updateLanguage(code);
    } catch (_) {
      // The choice stays local; it is reported again on the next change.
    }
  }

  Future<void> setApiBaseUrl(String value) async {
    final next = resolveApiBaseUrl(value);
    _api.updateBaseUrl(next);
    await _store.set(LocalStore.apiKey, next);
    state = state.copyWith(apiBaseUrl: next);
    await probeApi();
    await refreshFromApi();
  }

  Future<void> probeApi() async {
    final ok = await _api.ping();
    _commit(state.copyWith(apiReachable: ok, apiBaseUrl: _api.baseUrl));
  }

  Future<AuthResult> registerOnApi({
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
    final result = await _api.register(
      fullName: fullName,
      phone: phone,
      username: username,
      email: email,
      pin: pin,
      city: city,
      birthDate: birthDate,
      bloodType: bloodType,
      sex: sex,
      allergies: allergies,
      conditions: conditions,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
    );
    setAuthToken(result.token);
    _applyAuthWallet(result);
    return result;
  }

  Future<AuthResult> loginOnApi({
    required String identifier,
    required String pin,
  }) async {
    final result = await _api.login(identifier: identifier, pin: pin);
    setAuthToken(result.token);
    _applyAuthWallet(result);
    return result;
  }

  Future<OtpChallenge> requestOtp({
    required String identifier,
    String purpose = 'login',
    String? channel,
  }) {
    return _api.requestOtp(
      identifier: identifier,
      purpose: purpose,
      channel: channel,
    );
  }

  Future<AuthResult> verifyOtpLogin({
    required String identifier,
    required String code,
  }) async {
    final result = await _api.verifyOtpLogin(
      identifier: identifier,
      code: code,
    );
    setAuthToken(result.token);
    _applyAuthWallet(result);
    return result;
  }

  Future<String> verifyOtpReset({
    required String identifier,
    required String code,
  }) {
    return _api.verifyOtpReset(identifier: identifier, code: code);
  }

  Future<AuthResult> resetPin({
    required String resetTicket,
    required String newPin,
  }) async {
    final result = await _api.resetPin(
      resetTicket: resetTicket,
      newPin: newPin,
    );
    setAuthToken(result.token);
    _applyAuthWallet(result);
    return result;
  }

  Future<PatientProfile> updateProfileOnApi({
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
    String? username,
  }) async {
    if (!state.apiReachable) {
      final local = _localProfile(
        fullName: fullName,
        birthDate: birthDate,
        city: city,
        bloodType: bloodType,
        sex: sex,
        allergies: allergies,
        conditions: conditions,
        emergencyContactName: emergencyContactName,
        emergencyContactPhone: emergencyContactPhone,
        clearPhoto: clearPhoto,
      );
      _commit(state.copyWith(patient: local));
      _enqueue(
        'Profile update',
        offline: true,
        kind: 'profile',
        payload: {
          'fullName': fullName,
          'birthDate': birthDate.toIso8601String(),
          'city': city,
          'bloodType': bloodType,
          'sex': sex,
          'allergies': allergies,
          'conditions': conditions,
          'emergencyContactName': emergencyContactName,
          'emergencyContactPhone': emergencyContactPhone,
          if (photoBase64 != null && photoBase64.isNotEmpty)
            'photoBase64': photoBase64,
          if (clearPhoto) 'clearPhoto': true,
          if (username != null) 'username': username,
        },
      );
      return local;
    }
    final payload = await _api.updateProfile(
      fullName: fullName,
      birthDate: birthDate,
      city: city,
      bloodType: bloodType,
      sex: sex,
      allergies: allergies,
      conditions: conditions,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
      photoBase64: photoBase64,
      clearPhoto: clearPhoto,
      idempotencyKey: _uuid.v4(),
      username: username,
    );
    _commit(
      state.copyWith(
        patient: payload.patient,
        records: payload.records,
        grants: payload.grants,
        logs: payload.logs,
        appointment: payload.appointment,
        apiReachable: true,
      ),
    );
    return payload.patient!;
  }

  Future<Map<String, dynamic>> requestPhoneChange({required String newPhone}) {
    return _api.requestPhoneChange(newPhone: newPhone);
  }

  Future<void> confirmPhoneChange({required String newPhone, required String code}) async {
    final payload = await _api.confirmPhoneChange(newPhone: newPhone, code: code);
    _commit(
      state.copyWith(
        patient: payload.patient,
        records: payload.records,
        grants: payload.grants,
        logs: payload.logs,
        apiReachable: true,
      ),
    );
  }

  /// The profile the patient sees while the write waits in the queue.
  PatientProfile _localProfile({
    required String fullName,
    required DateTime birthDate,
    required String city,
    required String bloodType,
    required String sex,
    required List<String> allergies,
    required List<String> conditions,
    required String emergencyContactName,
    required String emergencyContactPhone,
    required bool clearPhoto,
  }) {
    final current = state.patient;
    return PatientProfile(
      sambaId: current?.sambaId ?? 'SH-NEW',
      fullName: fullName,
      username: current?.username ?? '',
      phone: current?.phone ?? '',
      email: current?.email ?? '',
      birthDate: birthDate,
      city: city,
      bloodType: bloodType,
      heightCm: current?.heightCm,
      weightKg: current?.weightKg,
      allergies: allergies,
      conditions: conditions,
      sex: sex,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
      photoUrl: clearPhoto ? '' : (current?.photoUrl ?? ''),
      certifications: current?.certifications ?? const {},
    );
  }

  List<String> _stringList(Object? value) => [
    for (final item in value as List<dynamic>? ?? const []) '$item',
  ];

  void _applyAuthWallet(AuthResult result) {
    _commit(
      state.copyWith(
        patient: result.patient,
        records: result.wallet.records,
        grants: result.wallet.grants,
        logs: result.wallet.logs,
        appointment: result.wallet.appointment,
        verification: result.wallet.verification,
        queue: const [],
        apiReachable: true,
      ),
    );
  }

  static AppointmentSlot get _emptyAppointment => AppointmentSlot(
    id: 'none',
    facility: 'Not scheduled',
    clinician: 'Your clinician',
    when: DateTime.now(),
    reason: 'No appointment scheduled',
  );

  static WalletSnapshot _readCached(LocalStore store) {
    final apiBaseUrl = resolveApiBaseUrl(store.get(LocalStore.apiKey));
    final raw = store.get(LocalStore.walletKey);
    if (raw == null) {
      return WalletSnapshot(
        records: const [],
        grants: const [],
        logs: const [],
        queue: const [],
        appointment: _emptyAppointment,
        apiBaseUrl: apiBaseUrl,
      );
    }
    try {
      final json = jsonDecode(raw) as Map<String, dynamic>;
      final rawPatient = json['patient'];
      return WalletSnapshot(
        patient: rawPatient is Map<String, dynamic>
            ? patientFromJson(rawPatient)
            : null,
        records: [
          for (final item in json['records'] as List<dynamic>? ?? const [])
            healthEventFromJson(item as Map<String, dynamic>),
        ],
        grants: [
          for (final item in json['grants'] as List<dynamic>? ?? const [])
            accessGrantFromJson(item as Map<String, dynamic>),
        ],
        logs: [
          for (final item in json['logs'] as List<dynamic>? ?? const [])
            accessLogFromJson(item as Map<String, dynamic>),
        ],
        queue: [
          for (final item in json['queue'] as List<dynamic>? ?? const [])
            SyncItem.fromJson(item as Map<String, dynamic>),
        ],
        labOrders: [
          for (final item in json['labOrders'] as List<dynamic>? ?? const [])
            labOrderFromJson(item as Map<String, dynamic>),
        ],
        appointment: json['appointment'] is Map<String, dynamic>
            ? appointmentFromJson(json['appointment'] as Map<String, dynamic>)
            : _emptyAppointment,
        apiBaseUrl: apiBaseUrl,
        apiReachable: json['apiReachable'] as bool? ?? false,
      );
    } catch (_) {
      return WalletSnapshot(
        records: const [],
        grants: const [],
        logs: const [],
        queue: const [],
        appointment: _emptyAppointment,
        apiBaseUrl: apiBaseUrl,
      );
    }
  }

  bool get hasPending => state.queue.isNotEmpty;

  void _commit(WalletSnapshot next) {
    state = next;
    _store.set(
      LocalStore.walletKey,
      jsonEncode({
        'patient': next.patient?.toJson(),
        'records': [for (final item in next.records) item.toJson()],
        'grants': [for (final item in next.grants) item.toJson()],
        'logs': [for (final item in next.logs) item.toJson()],
        'queue': [for (final item in next.queue) item.toJson()],
        'labOrders': [
          for (final item in next.labOrders)
            {
              'id': item.id,
              'test': item.test,
              'reason': item.reason,
              'priority': item.priority,
              'status': item.status,
              'clinicianName': item.clinicianName,
              'facility': item.facility,
              'createdAt': item.createdAt.toIso8601String(),
              'closedAt': item.closedAt?.toIso8601String(),
            },
        ],
        'appointment': next.appointment.toJson(),
        'apiReachable': next.apiReachable,
      }),
    );
  }

  void _enqueue(
    String label, {
    required bool offline,
    required String kind,
    required Map<String, dynamic> payload,
  }) {
    if (!offline) return;
    final item = SyncItem(
      id: _uuid.v4(),
      label: label,
      queuedAt: DateTime.now(),
      kind: kind,
      payload: payload,
      idempotencyKey: _uuid.v4(),
    );
    _commit(state.copyWith(queue: [...state.queue, item]));
  }

  void _log(String actor, String action, {required bool pending}) {
    final entry = AccessLog(
      id: _uuid.v4(),
      actor: actor,
      action: action,
      at: DateTime.now(),
      pending: pending,
    );
    _commit(state.copyWith(logs: [entry, ...state.logs]));
  }

  Future<AccessGrant> grant({
    required String providerName,
    required String role,
    required String scope,
    required int days,
    required bool offline,
  }) async {
    final now = DateTime.now();
    final token = providerName.replaceAll(' ', '').toUpperCase();
    final prefix = token.length <= 4 ? token : token.substring(0, 4);
    final localCode =
        'SH-$prefix-${_uuid.v4().replaceAll('-', '').substring(0, 4).toUpperCase()}';
    var grant = AccessGrant(
      id: _uuid.v4(),
      providerName: providerName,
      role: role,
      status: ConsentStatus.active,
      scope: scope,
      grantedAt: now,
      expiresAt: now.add(Duration(days: days)),
      shareCode: localCode,
    );

    if (!offline) {
      try {
        grant = await _api.createConsent(
          providerName: providerName,
          role: role,
          scope: scope,
          days: days,
        );
        await refreshFromApi();
        final synced = state.grants
            .where((item) => item.shareCode == grant.shareCode)
            .firstOrNull;
        if (synced != null) grant = synced;
        _log(providerName, 'Consent granted ($days days)', pending: false);
        return grant;
      } catch (_) {
        _commit(state.copyWith(apiReachable: false));
      }
    }

    _commit(state.copyWith(grants: [grant, ...state.grants]));
    _log(
      providerName,
      'Consent granted ($days days)',
      pending: offline || !state.apiReachable,
    );
    _enqueue(
      'Consent ${grant.providerName}',
      offline: true,
      kind: 'consent',
      payload: {
        'providerName': providerName,
        'role': role,
        'scope': scope,
        'days': days,
      },
    );
    return grant;
  }

  void revoke(String id, {required bool offline}) {
    final target = state.grants.where((grant) => grant.id == id).firstOrNull;
    if (target == null) return;
    _commit(
      state.copyWith(
        grants: [
          for (final grant in state.grants)
            if (grant.id == id)
              grant.copyWith(status: ConsentStatus.revoked)
            else
              grant,
        ],
      ),
    );
    _log(target.providerName, 'Consent revoked', pending: offline);
    _enqueue(
      'Revocation ${target.providerName}',
      offline: offline,
      kind: 'revoke',
      payload: {'id': id},
    );
    if (!offline) {
      _api.revokeConsent(id).then((_) => refreshFromApi(), onError: (_) {});
    }
  }

  void renew(String id, {required bool offline}) {
    final now = DateTime.now();
    final target = state.grants.where((grant) => grant.id == id).firstOrNull;
    if (target == null) return;
    _commit(
      state.copyWith(
        grants: [
          for (final grant in state.grants)
            if (grant.id == id)
              grant.copyWith(
                status: ConsentStatus.active,
                grantedAt: now,
                expiresAt: now.add(const Duration(days: 90)),
              )
            else
              grant,
        ],
      ),
    );
    _log(target.providerName, 'Consent renewed for 90 days', pending: offline);
    _enqueue(
      'Renewal ${target.providerName}',
      offline: offline,
      kind: 'renew',
      payload: {'id': id},
    );
    if (!offline) {
      _api.renewConsent(id).then((_) => refreshFromApi(), onError: (_) {});
    }
  }

  Future<void> replayAndRefresh() async {
    final pending = List<SyncItem>.from(state.queue);
    final replayed = <String>{};
    for (final item in pending) {
      try {
        if (item.kind == 'consent') {
          await _api.createConsent(
            providerName: '${item.payload['providerName'] ?? 'Provider'}',
            role: '${item.payload['role'] ?? 'Doctor'}',
            scope: '${item.payload['scope'] ?? 'Record'}',
            days: int.tryParse('${item.payload['days']}') ?? 7,
            idempotencyKey: item.idempotencyKey,
          );
        } else if (item.kind == 'revoke') {
          await _api.revokeConsent(
            '${item.payload['id']}',
            idempotencyKey: item.idempotencyKey,
          );
        } else if (item.kind == 'renew') {
          await _api.renewConsent(
            '${item.payload['id']}',
            idempotencyKey: item.idempotencyKey,
          );
        } else if (item.kind == 'profile') {
          await _api.updateProfile(
            fullName: '${item.payload['fullName'] ?? ''}',
            birthDate:
                DateTime.tryParse('${item.payload['birthDate'] ?? ''}') ??
                DateTime(1990, 1, 1),
            city: '${item.payload['city'] ?? ''}',
            bloodType: '${item.payload['bloodType'] ?? 'Unknown'}',
            sex: '${item.payload['sex'] ?? 'unspecified'}',
            allergies: _stringList(item.payload['allergies']),
            conditions: _stringList(item.payload['conditions']),
            emergencyContactName:
                '${item.payload['emergencyContactName'] ?? ''}',
            emergencyContactPhone:
                '${item.payload['emergencyContactPhone'] ?? ''}',
            photoBase64: item.payload['photoBase64'] as String?,
            clearPhoto: item.payload['clearPhoto'] == true,
            idempotencyKey: item.idempotencyKey,
            username: item.payload['username'] as String?,
          );
        } else if (item.kind == 'message') {
          await _api.sendMessage(
            body: '${item.payload['body'] ?? ''}',
            clinicianId: item.payload['clinicianId'] as String?,
            threadId: item.payload['threadId'] as String?,
            idempotencyKey: item.idempotencyKey,
          );
        } else if (item.kind == 'appointment') {
          await _api.bookAppointment(
            clinicianId: '${item.payload['clinicianId'] ?? ''}',
            when:
                DateTime.tryParse('${item.payload['when'] ?? ''}') ??
                DateTime.now(),
            reason: '${item.payload['reason'] ?? ''}',
            idempotencyKey: item.idempotencyKey,
          );
        } else if (item.kind == 'negotiate') {
          await _api.negotiateAppointment(
            appointmentId: '${item.payload['appointmentId'] ?? ''}',
            action: '${item.payload['action'] ?? 'propose'}',
            when: DateTime.tryParse('${item.payload['when'] ?? ''}'),
            note: '${item.payload['note'] ?? ''}',
            idempotencyKey: item.idempotencyKey,
          );
        }
        replayed.add(item.id);
      } catch (_) {
        _commit(state.copyWith(apiReachable: false));
        break;
      }
    }
    if (replayed.isNotEmpty) {
      _commit(
        state.copyWith(
          queue: [
            for (final item in state.queue)
              if (!replayed.contains(item.id)) item,
          ],
        ),
      );
    }
    await refreshFromApi();
  }

  Future<List<ClinicianProfile>> searchDoctors({String query = ''}) {
    return _api.listClinicians(query: query, role: 'doctor');
  }

  Future<BookAppointmentResult> bookAppointment({
    required String clinicianId,
    required DateTime when,
    required String reason,
    String clinicianName = '',
  }) async {
    if (!state.apiReachable) {
      final slot = AppointmentSlot(
        id: 'pending-${_uuid.v4()}',
        facility: 'Requested offline',
        clinician: clinicianName.isEmpty ? clinicianId : clinicianName,
        when: when,
        reason: reason,
        clinicianId: clinicianId,
        status: 'pending',
      );
      _commit(state.copyWith(appointment: slot));
      _enqueue(
        'Appointment request',
        offline: true,
        kind: 'appointment',
        payload: {
          'clinicianId': clinicianId,
          'when': when.toIso8601String(),
          'reason': reason,
        },
      );
      return BookAppointmentResult(appointment: slot, threadId: '', policy: '');
    }
    final result = await _api.bookAppointment(
      clinicianId: clinicianId,
      when: when,
      reason: reason,
      idempotencyKey: _uuid.v4(),
    );
    _commit(
      state.copyWith(appointment: result.appointment, apiReachable: true),
    );
    await refreshFromApi();
    return result;
  }

  Future<NegotiateAppointmentResult> negotiateAppointment({
    required String appointmentId,
    required String action,
    DateTime? when,
    String note = '',
  }) async {
    if (!state.apiReachable) {
      _enqueue(
        'Appointment change',
        offline: true,
        kind: 'negotiate',
        payload: {
          'appointmentId': appointmentId,
          'action': action,
          if (when != null) 'when': when.toIso8601String(),
          if (note.isNotEmpty) 'note': note,
        },
      );
      return NegotiateAppointmentResult(
        appointment: state.appointment,
        threadId: state.appointment.threadId,
      );
    }
    final result = await _api.negotiateAppointment(
      appointmentId: appointmentId,
      action: action,
      when: when,
      note: note,
      idempotencyKey: _uuid.v4(),
    );
    await refreshFromApi();
    return result;
  }

  Future<void> cancelAppointment(String appointmentId) async {
    await _api.cancelAppointment(appointmentId, idempotencyKey: _uuid.v4());
    await refreshFromApi();
  }

  Future<List<DateTime>> doctorSlots({
    required String clinicianId,
    required DateTime day,
  }) async {
    final raw = await _api.doctorSlots(clinicianId: clinicianId, day: day);
    return [
      for (final item in raw) parseClinicWallClock(item),
    ].whereType<DateTime>().toList();
  }

  Future<List<MessageThread>> listMessageThreads() {
    return _api.listMessageThreads();
  }

  Future<MessageThreadDetail> fetchMessageThread(String threadId) {
    return _api.fetchMessageThread(threadId);
  }

  Future<ThreadMessage> sendMessage({
    required String body,
    String? clinicianId,
    String? threadId,
  }) async {
    if (!state.apiReachable) {
      _enqueue(
        'Message',
        offline: true,
        kind: 'message',
        payload: {
          'body': body,
          if (clinicianId != null && clinicianId.isNotEmpty)
            'clinicianId': clinicianId,
          if (threadId != null && threadId.isNotEmpty) 'threadId': threadId,
        },
      );
      return ThreadMessage(
        id: 'pending-${_uuid.v4()}',
        sender: 'patient',
        body: body,
        createdAt: DateTime.now(),
        meta: const {'pending': true},
      );
    }
    return _api.sendMessage(
      body: body,
      clinicianId: clinicianId,
      threadId: threadId,
      idempotencyKey: _uuid.v4(),
    );
  }

  Future<Map<String, dynamic>> shareConsentInThread({
    required String clinicianId,
  }) {
    return _api.shareConsentInThread(clinicianId: clinicianId);
  }

  Future<ThreadMessage> submitSurvey({
    required String surveyMessageId,
    required Map<String, dynamic> answers,
  }) {
    return _api.submitSurvey(
      surveyMessageId: surveyMessageId,
      answers: answers,
    );
  }

  Future<List<ClinicianProfile>> fetchCareTeam() {
    return _api.careTeam();
  }

  Future<List<CareFacility>> searchFacilities({
    String query = '',
    String kind = '',
    double? lat,
    double? lng,
  }) {
    return _api.listFacilities(query: query, kind: kind, lat: lat, lng: lng);
  }

  Future<RefillRequest> requestRefill({
    required String recordId,
    String note = '',
    String? pharmacyId,
    bool delivery = false,
  }) async {
    final request = await _api.requestRefillAt(
      recordId: recordId,
      note: note,
      pharmacyId: pharmacyId,
      delivery: delivery,
    );
    await refreshFromApi();
    return request;
  }

  Future<void> cancelRefill(String id) async {
    await _api.cancelRefill(id);
    await refreshFromApi();
  }

  Future<RefillRequest> withdrawRefill(String id) async {
    final request = await _api.cancelRefillAt(id);
    await refreshFromApi();
    return request;
  }

  Future<BillingSummary> fetchBillingSummary() {
    return _api.fetchBillingSummary();
  }

  Future<BillingPaymentResult> payBill({
    required String accountId,
    required double amount,
    required String method,
    required String last4,
  }) async {
    final result = await _api.payBill(
      accountId: accountId,
      amount: amount,
      method: method,
      last4: last4,
    );
    await refreshFromApi();
    return result;
  }

  Future<BillingSummary> updateBillingPreferences({
    bool? paperless,
    bool? autopay,
  }) async {
    final summary = await _api.updateBillingPreferences(
      paperless: paperless,
      autopay: autopay,
    );
    await refreshFromApi();
    return summary;
  }

  Future<void> refreshFromApi() async {
    try {
      final payload = await _api.fetchWallet();
      var bookings = state.labBookings;
      try {
        // Lab sample bookings live in their own endpoint; a failure here must
        // not hide the wallet data that did load.
        bookings = await _api.labBookings();
      } catch (_) {}
      _commit(
        state.copyWith(
          patient: payload.patient,
          records: payload.records,
          grants: payload.grants,
          logs: payload.logs,
          appointment: payload.appointment,
          reminders: payload.reminders,
          careTeam: payload.careTeam,
          refillRequests: payload.refillRequests,
          labOrders: payload.labOrders,
          labBookings: bookings,
          verification: payload.verification,
          apiReachable: true,
        ),
      );
    } catch (_) {
      _commit(state.copyWith(apiReachable: false));
    }
  }

  /// Request a verification code for [channel] ('phone' or 'email').
  Future<OtpChallenge> requestVerification({required String channel}) {
    return _api.requestVerification(channel: channel);
  }

  /// Confirm a verification code; updates local verification state.
  Future<VerificationStatus> confirmVerification({
    required String channel,
    required String code,
  }) async {
    final status = await _api.confirmVerification(channel: channel, code: code);
    _commit(state.copyWith(verification: status));
    return status;
  }
}

/// Whether the companion can currently generate live answers.
///
/// `unavailable` is an honest state: it means the server has no AI provider
/// configured (or the provider failed). The UI shows that plainly — it never
/// substitutes prewritten text for an answer.
enum CompanionEngine { live, unavailable, unknown }

class CompanionState {
  const CompanionState({
    this.messages = const <ChatMessage>[],
    this.engine = CompanionEngine.unknown,
    this.busy = false,
    this.error = '',
    this.model = '',
    this.nudges = const <CompanionNudge>[],
  });

  final List<ChatMessage> messages;
  final CompanionEngine engine;
  final bool busy;
  final String error;
  final String model;

  /// Proactive suggestions (upcoming visit, test not booked, new results...).
  final List<CompanionNudge> nudges;

  bool get live => engine == CompanionEngine.live;

  CompanionState copyWith({
    List<ChatMessage>? messages,
    CompanionEngine? engine,
    bool? busy,
    String? error,
    String? model,
    List<CompanionNudge>? nudges,
  }) {
    return CompanionState(
      messages: messages ?? this.messages,
      engine: engine ?? this.engine,
      busy: busy ?? this.busy,
      error: error ?? this.error,
      model: model ?? this.model,
      nudges: nudges ?? this.nudges,
    );
  }
}

/// Drives the AI companion chat (WS-3).
///
/// Every assistant answer comes from the live model on the server. There is no
/// local rule engine and no canned fallback: if the request fails, the state
/// flips to [CompanionEngine.unavailable] with the real error message.
class CompanionNotifier extends StateNotifier<CompanionState> {
  CompanionNotifier(this._ref) : super(const CompanionState());

  final Ref _ref;
  static const _uuid = Uuid();

  // Reuse the same idempotency key when the patient retries a failed question,
  // so a booking the server already made is not created twice.
  String _pendingPrompt = '';
  String _pendingKey = '';

  /// Load the persisted conversation and the engine status for this patient.
  Future<void> open() async {
    try {
      final thread = await _ref
          .read(walletProvider.notifier)
          .apiForCompanion
          .companionThread();
      state = state.copyWith(
        engine: thread.configured
            ? CompanionEngine.live
            : CompanionEngine.unavailable,
        model: thread.model,
        messages: [
          for (final turn in thread.messages)
            ChatMessage(
              id: 't-${turn.at.microsecondsSinceEpoch}-${turn.role}',
              fromPatient: turn.fromPatient,
              text: turn.text,
              sentAt: turn.at,
              actions: turn.actions,
            ),
        ],
        error: '',
      );
    } on Exception {
      // The thread is a convenience; a failure here must not block the chat.
      state = state.copyWith(engine: CompanionEngine.unavailable);
    }
    await loadNudges();
  }

  Future<void> _refreshAfterAction() async {
    try {
      await _ref.read(walletProvider.notifier).refreshFromApi();
    } catch (_) {
      // Cached wallet stays on screen.
    }
    await loadNudges();
  }

  /// Refresh the proactive suggestions. Best effort: they are optional.
  Future<void> loadNudges() async {
    try {
      final nudges = await _ref
          .read(walletProvider.notifier)
          .apiForCompanion
          .companionNudges();
      state = state.copyWith(nudges: nudges);
    } on Exception {
      // Keep whatever was shown before.
    }
  }

  Future<void> ask(String prompt) async {
    final trimmed = prompt.trim();
    if (trimmed.isEmpty || state.busy) return;
    final key = _pendingPrompt == trimmed && _pendingKey.isNotEmpty
        ? _pendingKey
        : _uuid.v4();
    final now = DateTime.now();
    state = state.copyWith(
      messages: [
        ...state.messages,
        ChatMessage(
          id: 'u-${now.microsecondsSinceEpoch}',
          fromPatient: true,
          text: trimmed,
          sentAt: now,
        ),
      ],
      busy: true,
      error: '',
    );
    try {
      // Location only if the patient already allowed it: never a prompt here.
      final position = await LocationService.current(prompt: false);
      final reply = await _ref
          .read(walletProvider.notifier)
          .apiForCompanion
          .askCompanion(
            trimmed,
            lat: position?.lat,
            lng: position?.lng,
            lang: _languageCode(),
            idempotencyKey: key,
          );
      _pendingPrompt = '';
      _pendingKey = '';
      final at = DateTime.now();
      state = state.copyWith(
        messages: [
          ...state.messages,
          ChatMessage(
            id: 'a-${at.microsecondsSinceEpoch}',
            fromPatient: false,
            text: reply.reply,
            sentAt: at,
            actions: reply.actions,
          ),
        ],
        engine: reply.isLive
            ? CompanionEngine.live
            : CompanionEngine.unavailable,
        model: reply.model.isEmpty ? state.model : reply.model,
        busy: false,
        error: '',
      );
      // The assistant changed something (booking, refill, reminder): refresh
      // the wallet and the suggestions so every screen shows it.
      if (reply.actions.any((action) => !action.isSuggestion)) {
        unawaited(_refreshAfterAction());
      }
    } on Exception catch (error) {
      // Honest failure path: surface the real reason, never fake an answer.
      // Only a server with no AI provider is "unavailable"; a busy or slow
      // provider is a temporary error and keeps the assistant live.
      _pendingPrompt = trimmed;
      _pendingKey = key;
      final message = _friendlyError(error);
      state = state.copyWith(
        busy: false,
        engine: message.toLowerCase().contains('not configured')
            ? CompanionEngine.unavailable
            : state.engine,
        error: message,
      );
    }
  }

  /// Clear the persisted conversation (the "new conversation" action).
  Future<void> reset() async {
    _pendingPrompt = '';
    _pendingKey = '';
    try {
      await _ref
          .read(walletProvider.notifier)
          .apiForCompanion
          .resetCompanionThread();
    } on Exception {
      // Clearing a remote thread is best-effort; the local list still clears.
    }
    state = CompanionState(
      engine: state.engine,
      model: state.model,
      nudges: state.nudges,
    );
  }

  /// Re-send the last question after a failure (the failed turn is discarded).
  Future<void> retry() async {
    if (state.busy) return;
    final index = state.messages.lastIndexWhere(
      (message) => message.fromPatient,
    );
    if (index < 0) return;
    final prompt = state.messages[index].text;
    state = state.copyWith(
      messages: state.messages.sublist(0, index),
      error: '',
    );
    await ask(prompt);
  }

  String _languageCode() {
    try {
      return _ref.read(localeControllerProvider).languageCode;
    } catch (_) {
      return 'en';
    }
  }

  String _friendlyError(Object error) {
    final fr = _languageCode() == 'fr';
    final raw = error.toString();
    if (error is TimeoutException || raw.contains('TimeoutException')) {
      return fr
          ? 'L’assistant met trop de temps à répondre. Vérifiez vos rendez-vous et renouvellements avant de réessayer.'
          : 'The assistant is taking too long to answer. Check your bookings and refills before trying again.';
    }
    final text = raw.replaceFirst('Exception: ', '').trim();
    if (text.isEmpty) {
      return fr
          ? 'L’assistant est temporairement indisponible. Réessayez.'
          : 'The assistant is temporarily unavailable. Please try again.';
    }
    return text;
  }
}

final companionProvider =
    StateNotifierProvider<CompanionNotifier, CompanionState>((ref) {
      return CompanionNotifier(ref);
    });
