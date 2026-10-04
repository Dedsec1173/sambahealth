import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../data/api/samba_api.dart';
import '../../data/local/local_store.dart';
import '../../data/mock/demo_data.dart';
import '../../data/models/models.dart';

class SessionState {
  const SessionState({
    required this.onboarded,
    required this.registered,
    required this.signedIn,
    required this.offline,
    this.fullName = '',
    this.phone = '',
  });

  final bool onboarded;
  final bool registered;
  final bool signedIn;
  final bool offline;
  final String fullName;
  final String phone;

  SessionState copyWith({
    bool? onboarded,
    bool? registered,
    bool? signedIn,
    bool? offline,
    String? fullName,
    String? phone,
  }) {
    return SessionState(
      onboarded: onboarded ?? this.onboarded,
      registered: registered ?? this.registered,
      signedIn: signedIn ?? this.signedIn,
      offline: offline ?? this.offline,
      fullName: fullName ?? this.fullName,
      phone: phone ?? this.phone,
    );
  }
}

class SessionNotifier extends StateNotifier<SessionState> {
  SessionNotifier(this._wallet, this._store)
      : super(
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

  void _restore() {
    final raw = _store.get(LocalStore.sessionKey);
    if (raw == null) return;
    final json = jsonDecode(raw) as Map<String, dynamic>;
    state = SessionState(
      onboarded: json['onboarded'] as bool? ?? false,
      registered: json['registered'] as bool? ?? false,
      signedIn: json['signedIn'] as bool? ?? false,
      offline: json['offline'] as bool? ?? true,
      fullName: json['fullName'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
    );
    if (state.signedIn && !state.offline) {
      _wallet.replayAndRefresh();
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
      }),
    );
  }

  void completeOnboarding() {
    state = state.copyWith(onboarded: true);
    _persist();
  }

  void completeRegistration({required String fullName, required String phone}) {
    state = state.copyWith(
      registered: true,
      fullName: fullName,
      phone: phone,
    );
    _persist();
  }

  void signIn() {
    state = state.copyWith(signedIn: true, onboarded: true, offline: false);
    _persist();
    _wallet.replayAndRefresh();
  }

  void signOut() {
    state = state.copyWith(signedIn: false);
    _persist();
  }

  void toggleOffline() {
    final goingOnline = state.offline;
    state = state.copyWith(offline: !state.offline);
    _persist();
    if (goingOnline) {
      _wallet.replayAndRefresh();
    }
  }
}

final localStoreProvider = Provider<LocalStore>((ref) {
  throw StateError('LocalStore must be provided in main.');
});

final walletProvider =
    StateNotifierProvider<WalletController, WalletSnapshot>((ref) {
  return WalletController(
    store: ref.watch(localStoreProvider),
    api: SambaApi(baseUrl: ref.watch(localStoreProvider).get(LocalStore.apiKey)),
  );
});

final sessionProvider =
    StateNotifierProvider<SessionNotifier, SessionState>((ref) {
  return SessionNotifier(
    ref.read(walletProvider.notifier),
    ref.watch(localStoreProvider),
  );
});

final patientProvider = Provider<PatientProfile>((ref) => DemoData.patient);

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
    this.apiReachable = false,
  });

  final List<HealthEvent> records;
  final List<AccessGrant> grants;
  final List<AccessLog> logs;
  final List<SyncItem> queue;
  final AppointmentSlot appointment;
  final String apiBaseUrl;
  final bool apiReachable;

  WalletSnapshot copyWith({
    List<HealthEvent>? records,
    List<AccessGrant>? grants,
    List<AccessLog>? logs,
    List<SyncItem>? queue,
    AppointmentSlot? appointment,
    String? apiBaseUrl,
    bool? apiReachable,
  }) {
    return WalletSnapshot(
      records: records ?? this.records,
      grants: grants ?? this.grants,
      logs: logs ?? this.logs,
      queue: queue ?? this.queue,
      appointment: appointment ?? this.appointment,
      apiBaseUrl: apiBaseUrl ?? this.apiBaseUrl,
      apiReachable: apiReachable ?? this.apiReachable,
    );
  }
}

class WalletController extends StateNotifier<WalletSnapshot> {
  WalletController({required LocalStore store, SambaApi? api})
      : _store = store,
        _api = api ?? SambaApi(baseUrl: store.get(LocalStore.apiKey)),
        super(_readCached(store)) {
    state = state.copyWith(apiBaseUrl: _api.baseUrl);
  }

  final LocalStore _store;
  final SambaApi _api;
  static const _uuid = Uuid();

  String get apiBaseUrl => _api.baseUrl;

  Future<void> setApiBaseUrl(String value) async {
    final next = resolveApiBaseUrl(value);
    _api.updateBaseUrl(next);
    await _store.set(LocalStore.apiKey, next);
    state = state.copyWith(apiBaseUrl: next);
    await refreshFromApi();
  }

  static WalletSnapshot _readCached(LocalStore store) {
    final apiBaseUrl = resolveApiBaseUrl(store.get(LocalStore.apiKey));
    final raw = store.get(LocalStore.walletKey);
    if (raw == null) {
      return WalletSnapshot(
        records: List<HealthEvent>.from(DemoData.events),
        grants: List<AccessGrant>.from(DemoData.consents),
        logs: List<AccessLog>.from(DemoData.logs),
        queue: const [],
        appointment: DemoData.appointment,
        apiBaseUrl: apiBaseUrl,
      );
    }
    try {
      final json = jsonDecode(raw) as Map<String, dynamic>;
      return WalletSnapshot(
        records: [
          for (final item in json['records'] as List<dynamic>)
            healthEventFromJson(item as Map<String, dynamic>),
        ],
        grants: [
          for (final item in json['grants'] as List<dynamic>)
            accessGrantFromJson(item as Map<String, dynamic>),
        ],
        logs: [
          for (final item in json['logs'] as List<dynamic>)
            accessLogFromJson(item as Map<String, dynamic>),
        ],
        queue: [
          for (final item in json['queue'] as List<dynamic>? ?? const [])
            SyncItem.fromJson(item as Map<String, dynamic>),
        ],
        appointment: json['appointment'] is Map<String, dynamic>
            ? appointmentFromJson(json['appointment'] as Map<String, dynamic>)
            : DemoData.appointment,
        apiBaseUrl: apiBaseUrl,
        apiReachable: json['apiReachable'] as bool? ?? false,
      );
    } catch (_) {
      return WalletSnapshot(
        records: List<HealthEvent>.from(DemoData.events),
        grants: List<AccessGrant>.from(DemoData.consents),
        logs: List<AccessLog>.from(DemoData.logs),
        queue: const [],
        appointment: DemoData.appointment,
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
        'records': [for (final item in next.records) item.toJson()],
        'grants': [for (final item in next.grants) item.toJson()],
        'logs': [for (final item in next.logs) item.toJson()],
        'queue': [for (final item in next.queue) item.toJson()],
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

  AccessGrant grant({
    required String providerName,
    required String role,
    required String scope,
    required int days,
    required bool offline,
  }) {
    final now = DateTime.now();
    final token = providerName.replaceAll(' ', '').toUpperCase();
    final prefix = token.length <= 4 ? token : token.substring(0, 4);
    final grant = AccessGrant(
      id: _uuid.v4(),
      providerName: providerName,
      role: role,
      status: ConsentStatus.active,
      scope: scope,
      grantedAt: now,
      expiresAt: now.add(Duration(days: days)),
      shareCode: 'SH-GRANT-$prefix',
    );
    _commit(state.copyWith(grants: [grant, ...state.grants]));
    _log(providerName, 'Consent granted ($days days)', pending: offline);
    _enqueue(
      'Consent ${grant.providerName}',
      offline: offline,
      kind: 'consent',
      payload: {
        'providerName': providerName,
        'role': role,
        'scope': scope,
        'days': days,
      },
    );
    if (!offline) {
      _api
          .createConsent(
            providerName: providerName,
            role: role,
            scope: scope,
            days: days,
          )
          .then((_) => refreshFromApi(), onError: (_) {});
    }
    return grant;
  }

  void revoke(String id, {required bool offline}) {
    final target = state.grants.where((grant) => grant.id == id).firstOrNull;
    if (target == null) return;
    _commit(
      state.copyWith(
        grants: [
          for (final grant in state.grants)
            if (grant.id == id) grant.copyWith(status: ConsentStatus.revoked) else grant,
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
    for (final item in List<SyncItem>.from(state.queue)) {
      try {
        if (item.kind == 'consent') {
          await _api.createConsent(
            providerName: '${item.payload['providerName'] ?? 'Provider'}',
            role: '${item.payload['role'] ?? 'Doctor'}',
            scope: '${item.payload['scope'] ?? 'Record'}',
            days: int.tryParse('${item.payload['days']}') ?? 7,
          );
        } else if (item.kind == 'revoke') {
          await _api.revokeConsent('${item.payload['id']}');
        } else if (item.kind == 'renew') {
          await _api.renewConsent('${item.payload['id']}');
        }
      } catch (_) {
        _commit(state.copyWith(apiReachable: false));
        return;
      }
    }
    await refreshFromApi();
  }

  Future<void> refreshFromApi() async {
    try {
      final payload = await _api.fetchWallet();
      _commit(
        state.copyWith(
          records: payload.records,
          grants: payload.grants,
          logs: payload.logs,
          appointment: payload.appointment,
          queue: const [],
          apiReachable: true,
        ),
      );
    } catch (_) {
      _commit(state.copyWith(apiReachable: false));
    }
  }
}

class CompanionNotifier extends StateNotifier<List<ChatMessage>> {
  CompanionNotifier()
      : super([
          ChatMessage(
            id: 'm0',
            fromPatient: false,
            text:
                'Hello Amina. I can explain your diagnoses, prescriptions and lab results in plain language. I do not replace your clinician.',
            sentAt: DateTime(2026, 8, 18, 8),
          ),
        ]);

  void ask(String prompt, {List<HealthEvent> records = const []}) {
    final now = DateTime.now();
    final user = ChatMessage(
      id: 'u-${now.millisecondsSinceEpoch}',
      fromPatient: true,
      text: prompt,
      sentAt: now,
    );
    state = [...state, user];
    final context = records
        .take(8)
        .map((item) => '${item.kind.name}: ${item.title}. ${item.summary}')
        .join(' | ');
    SambaApi().askCompanion(prompt, context: context).then((reply) {
      _appendReply(reply, now);
    }, onError: (_) {
      _appendReply(DemoData.explain(prompt), now);
    });
  }

  void _appendReply(String text, DateTime now) {
    state = [
      ...state,
      ChatMessage(
        id: 'a-${now.millisecondsSinceEpoch}',
        fromPatient: false,
        text: text,
        sentAt: now,
      ),
    ];
  }
}

final companionProvider =
    StateNotifierProvider<CompanionNotifier, List<ChatMessage>>((ref) {
  return CompanionNotifier();
});
