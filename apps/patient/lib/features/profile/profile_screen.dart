import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import '../../core/config.dart';
import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/biometric_service.dart';
import '../../core/platform/location.dart';
import '../../core/platform/web_notifications.dart';
import '../../core/state/locale_controller.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/samba_api.dart';
import '../../data/models/models.dart';
import '../auth/verify_sheet.dart';

const _bloodGroups = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
  'Unknown',
];
const _sexOptions = [
  ('female', 'Female'),
  ('male', 'Male'),
  ('other', 'Other'),
  ('unspecified', 'Prefer not to say'),
];

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  final _name = TextEditingController();
  final _username = TextEditingController();
  final _city = TextEditingController();
  final _allergies = TextEditingController();
  final _conditions = TextEditingController();
  final _emergencyName = TextEditingController();
  final _emergencyPhone = TextEditingController();
  DateTime? _birthDate;
  String _bloodType = 'O+';
  String _sex = 'unspecified';
  var _editing = false;
  var _busy = false;
  var _seeded = false;
  var _clearPhoto = false;
  String? _photoBase64;
  String? _error;
  String? _hint;
  String? _notifMessage;
  var _notifEnabled = false;
  var _biometricAvailable = false;
  var _biometricEnabled = false;
  var _locating = false;

  @override
  void initState() {
    super.initState();
    _loadBiometricState();
  }

  Future<void> _loadBiometricState() async {
    final bio = BiometricService.instance;
    final available = await bio.isAvailable;
    final enabled = await bio.isEnabled;
    if (!mounted) return;
    setState(() {
      _biometricAvailable = available;
      _biometricEnabled = enabled;
    });
  }

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  Future<void> _detectCity() async {
    setState(() => _locating = true);
    try {
      final pos = await LocationService.currentWithAddress(
        prompt: true,
        lang: _fr ? 'fr' : 'en',
      );
      if (!mounted) return;
      if (pos != null && pos.city != null && pos.city!.isNotEmpty) {
        _city.text = pos.city!;
        setState(() => _hint = pos.address);
      } else if (LocationService.lastProblem.isNotEmpty) {
        setState(() => _error = locationProblemText(LocationService.lastProblem, _fr));
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _toggleBiometric(bool value) async {
    final bio = BiometricService.instance;
    if (value) {
      final fr = Localizations.localeOf(context).languageCode == 'fr';
      final pinController = TextEditingController();
      final session = ref.read(sessionProvider);
      final pin = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(fr ? 'Entrez votre PIN' : 'Enter your PIN'),
          content: TextField(
            controller: pinController,
            obscureText: true,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: InputDecoration(
              labelText: 'PIN',
              counterText: '',
              prefixIcon: const Icon(Icons.lock_rounded),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(fr ? 'Annuler' : 'Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, pinController.text.trim()),
              child: Text(fr ? 'Confirmer' : 'Confirm'),
            ),
          ],
        ),
      );
      pinController.dispose();
      if (pin == null || pin.length != 6 || !mounted) return;
      await bio.enable(identifier: session.phone, pin: pin);
    } else {
      await bio.disable();
    }
    if (!mounted) return;
    setState(() => _biometricEnabled = value);
  }

  Future<void> _enableNotifications() async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final notifier = ref.read(sessionProvider.notifier);
    final browser = await requestBrowserNotificationPermission();
    var ok = browser == 'granted';
    if (notifier.pushConfigured) {
      final pushed = await notifier.enablePush();
      ok = ok || pushed;
    }
    if (!mounted) return;
    setState(() {
      _notifEnabled = ok;
      _notifMessage = browser == 'denied'
          ? (fr
                ? 'Les notifications du navigateur sont bloquées. Autorisez-les dans les réglages du navigateur.'
                : 'Browser notifications are blocked. Allow them in your browser settings.')
          : ok
          ? (fr
                ? 'Notifications autorisées sur cet appareil.'
                : 'Notifications allowed on this device.')
          : (fr
                ? 'Les notifications push ne sont pas configurées pour cette version. Les notifications dans l\'application restent disponibles.'
                : 'Push notifications are not configured for this build. In-app notifications still work.');
    });
  }

  @override
  void dispose() {
    _name.dispose();
    _username.dispose();
    _city.dispose();
    _allergies.dispose();
    _conditions.dispose();
    _emergencyName.dispose();
    _emergencyPhone.dispose();
    super.dispose();
  }

  void _seedFromPatient() {
    final patient = ref.read(patientProvider);
    _name.text = patient.fullName;
    _username.text = patient.username;
    _city.text = patient.city;
    _allergies.text = patient.allergies.join(', ');
    _conditions.text = patient.conditions.join(', ');
    _emergencyName.text = patient.emergencyContactName;
    _emergencyPhone.text = patient.emergencyContactPhone;
    _birthDate = patient.birthDate;
    _bloodType = patient.bloodType.isEmpty ? 'O+' : patient.bloodType;
    _sex = patient.sex;
    _photoBase64 = null;
    _clearPhoto = false;
    _seeded = true;
  }

  List<String> _splitList(String raw) {
    return raw
        .split(RegExp(r'[,;\n]'))
        .map((item) => item.trim())
        .where((item) => item.isNotEmpty)
        .toList();
  }

  Future<void> _pickBirthDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _birthDate ?? DateTime(now.year - 25, 1, 1),
      firstDate: DateTime(1920),
      lastDate: DateTime(now.year, now.month, now.day),
      helpText: context.l10n.profileBirthDate,
    );
    if (picked != null && mounted) {
      setState(() => _birthDate = picked);
    }
  }

  Future<void> _pickPhoto() async {
    final picker = ImagePicker();
    final file = await picker.pickImage(
      source: ImageSource.gallery,
      maxWidth: 900,
      maxHeight: 900,
      imageQuality: 82,
    );
    if (file == null) return;
    final bytes = await file.readAsBytes();
    if (bytes.length > 900 * 1024) {
      setState(() => _error = context.l10n.profilePhotoTooLarge);
      return;
    }
    final mime =
        file.mimeType ??
        (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    setState(() {
      _photoBase64 = 'data:$mime;base64,${base64Encode(bytes)}';
      _clearPhoto = false;
      _error = null;
    });
  }

  /// Opens the verification bottom sheet and refreshes the wallet on success.
  Future<void> _openVerification(String channel) async {
    final verified = await showVerificationSheet(
      context,
      ref,
      channel: channel,
    );
    if (!mounted || !verified) return;
    await ref.read(walletProvider.notifier).refreshFromApi();
    if (!mounted) return;
    setState(() {
      _hint = channel == 'phone'
          ? context.l10n.verifySuccessPhone
          : context.l10n.verifySuccessEmail;
      _error = null;
    });
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final uname = _username.text.trim();
    final city = _city.text.trim();
    final birth = _birthDate;
    if (name.length < 3) {
      setState(() => _error = context.l10n.profileEnterFullName);
      return;
    }
    if (city.length < 2) {
      setState(() => _error = context.l10n.profileEnterCity);
      return;
    }
    if (birth == null) {
      setState(() => _error = context.l10n.profileSelectBirthDateError);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _hint = null;
    });
    try {
      await ref
          .read(sessionProvider.notifier)
          .updateProfile(
            fullName: name,
            city: city,
            birthDate: birth,
            bloodType: _bloodType,
            sex: _sex,
            allergies: _splitList(_allergies.text),
            conditions: _splitList(_conditions.text),
            emergencyContactName: _emergencyName.text.trim(),
            emergencyContactPhone: _emergencyPhone.text.trim(),
            photoBase64: _photoBase64,
            clearPhoto: _clearPhoto,
            username: uname.isNotEmpty ? uname : null,
          );
      if (!mounted) return;
      final queued = !ref.read(walletProvider).apiReachable;
      setState(() {
        _busy = false;
        _editing = false;
        _photoBase64 = null;
        _clearPhoto = false;
        _hint = queued
            ? context.l10n.profileSavedOffline
            : context.l10n.profileSaved;
        _seeded = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final patient = ref.watch(patientProvider);
    final wallet = ref.watch(walletProvider);
    final locale = ref.watch(localeControllerProvider);
    if (!_seeded) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || _seeded) return;
        setState(_seedFromPatient);
      });
    }
    final birth = DateFormat(
      'd MMMM yyyy',
      locale.languageCode,
    ).format(patient.birthDate);
    final platformLabel = kIsWeb ? l10n.platformWeb : l10n.platformMobile;
    final previewUrl = _photoBase64 ?? (_clearPhoto ? '' : patient.photoUrl);

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 110),
            children: [
              FadeSlideIn(
                child: PatternPanel(
                  padding: const EdgeInsets.all(20),
                  child: Row(
                    children: [
                      PatientAvatar(
                        size: 68,
                        photoUrl: previewUrl,
                        apiBaseUrl: wallet.apiBaseUrl,
                      ),
                      const SizedBox(width: 15),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              patient.fullName,
                              style: GoogleFonts.fraunces(
                                color: Colors.white,
                                fontSize: 22,
                                fontWeight: FontWeight.w600,
                                letterSpacing: -0.3,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              patient.sambaId,
                              style: GoogleFonts.manrope(
                                color: AppColors.mint,
                                fontWeight: FontWeight.w700,
                                fontSize: 12.5,
                              ),
                            ),
                            const SizedBox(height: 10),
                            const SambaQuote(),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              FadeSlideIn(
                order: 1,
                child: SambaCard(
                  child: _editing
                      ? Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              l10n.profileEditTitle,
                              style: GoogleFonts.fraunces(
                                fontSize: 22,
                                fontWeight: FontWeight.w600,
                                color: AppColors.ink,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              l10n.profileEditSubtitle,
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                height: 1.45,
                              ),
                            ),
                            const SizedBox(height: 16),
                            Center(
                              child: Column(
                                children: [
                                  PatientAvatar(
                                    size: 88,
                                    photoUrl: previewUrl,
                                    apiBaseUrl: wallet.apiBaseUrl,
                                  ),
                                  const SizedBox(height: 10),
                                  Wrap(
                                    spacing: 8,
                                    children: [
                                      OutlinedButton.icon(
                                        onPressed: _busy ? null : _pickPhoto,
                                        icon: const Icon(
                                          Icons.photo_camera_rounded,
                                          size: 18,
                                        ),
                                        label: Text(l10n.profileChangePhoto),
                                      ),
                                      TextButton(
                                        onPressed: _busy
                                            ? null
                                            : () => setState(() {
                                                _photoBase64 = null;
                                                _clearPhoto = true;
                                              }),
                                        child: Text(l10n.profileRemovePhoto),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 14),
                            TextField(
                              controller: _name,
                              textCapitalization: TextCapitalization.words,
                              decoration: InputDecoration(
                                labelText: l10n.profileFullName,
                                prefixIcon: const Icon(Icons.person_rounded),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _username,
                              decoration: InputDecoration(
                                labelText: l10n.profileUsername,
                                prefixIcon: const Icon(Icons.alternate_email_rounded),
                                hintText: _fr ? '3–32 caractères, lettres et chiffres' : '3–32 chars, letters & numbers',
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              readOnly: true,
                              controller: TextEditingController(
                                text: patient.phone,
                              ),
                              decoration: InputDecoration(
                                labelText: l10n.profilePhone,
                                prefixIcon: const Icon(Icons.smartphone_rounded),
                                helperText: l10n.profilePhoneLocked,
                              ),
                            ),
                            const SizedBox(height: 12),
                            InkWell(
                              onTap: _busy ? null : _pickBirthDate,
                              borderRadius: BorderRadius.circular(16),
                              child: InputDecorator(
                                decoration: InputDecoration(
                                  labelText: l10n.profileBirthDate,
                                  prefixIcon: const Icon(Icons.cake_rounded),
                                ),
                                child: Text(
                                  _birthDate == null
                                      ? l10n.profileSelectBirthDate
                                      : DateFormat(
                                          'd MMMM yyyy',
                                          locale.languageCode,
                                        ).format(_birthDate!),
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.ink,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            DropdownButtonFormField<String>(
                              initialValue: _sex,
                              decoration: InputDecoration(
                                labelText: l10n.profileSex,
                                prefixIcon: const Icon(Icons.wc_rounded),
                              ),
                              items: [
                                for (final item in _sexOptions)
                                  DropdownMenuItem(
                                    value: item.$1,
                                    child: Text(
                                      switch (item.$1) {
                                        'female' => l10n.sexFemale,
                                        'male' => l10n.sexMale,
                                        'other' => l10n.sexOther,
                                        _ => l10n.sexUnspecified,
                                      },
                                    ),
                                  ),
                              ],
                              onChanged: _busy
                                  ? null
                                  : (value) {
                                      if (value != null) {
                                        setState(() => _sex = value);
                                      }
                                    },
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _city,
                              textCapitalization: TextCapitalization.words,
                              decoration: InputDecoration(
                                labelText: l10n.profileCity,
                                prefixIcon: const Icon(
                                  Icons.location_city_rounded,
                                ),
                                suffixIcon: _locating
                                    ? const Padding(
                                        padding: EdgeInsets.all(12),
                                        child: SizedBox(
                                          width: 20,
                                          height: 20,
                                          child: CircularProgressIndicator(strokeWidth: 2),
                                        ),
                                      )
                                    : IconButton(
                                        tooltip: _fr ? 'Utiliser ma position' : 'Use my location',
                                        onPressed: _busy ? null : _detectCity,
                                        icon: const Icon(Icons.my_location_rounded, color: AppColors.forest),
                                      ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            DropdownButtonFormField<String>(
                              initialValue: _bloodType,
                              decoration: InputDecoration(
                                labelText: l10n.profileBloodGroup,
                                prefixIcon: const Icon(Icons.water_drop_rounded),
                              ),
                              items: [
                                for (final item in _bloodGroups)
                                  DropdownMenuItem(
                                    value: item,
                                    child: Text(item),
                                  ),
                              ],
                              onChanged: _busy
                                  ? null
                                  : (value) {
                                      if (value != null) {
                                        setState(() => _bloodType = value);
                                      }
                                    },
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _allergies,
                              decoration: InputDecoration(
                                labelText: l10n.profileKnownAllergies,
                                hintText: l10n.profileAllergiesHint,
                                prefixIcon: const Icon(
                                  Icons.warning_amber_rounded,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _conditions,
                              decoration: InputDecoration(
                                labelText: l10n.profileChronicConditions,
                                hintText: l10n.profileConditionsHint,
                                prefixIcon: const Icon(
                                  Icons.monitor_heart_rounded,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _emergencyName,
                              textCapitalization: TextCapitalization.words,
                              decoration: InputDecoration(
                                labelText: l10n.profileEmergencyContactName,
                                prefixIcon: const Icon(
                                  Icons.contact_emergency_rounded,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _emergencyPhone,
                              keyboardType: TextInputType.phone,
                              decoration: InputDecoration(
                                labelText: l10n.profileEmergencyPhone,
                                prefixIcon: const Icon(Icons.phone_rounded),
                              ),
                            ),
                            if (_error != null) ...[
                              const SizedBox(height: 12),
                              Text(
                                _error!,
                                style: GoogleFonts.manrope(
                                  color: AppColors.danger,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: _busy ? null : _save,
                              icon: _busy
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.save_rounded, size: 20),
                              label: Text(
                                _busy ? l10n.profileSaving : l10n.profileSave,
                              ),
                            ),
                            TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => setState(() {
                                      _editing = false;
                                      _seeded = false;
                                      _error = null;
                                      _photoBase64 = null;
                                      _clearPhoto = false;
                                    }),
                              child: Text(l10n.cancel),
                            ),
                          ],
                        )
                      : Column(
                          children: [
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton.icon(
                                onPressed: () => setState(() {
                                  _editing = true;
                                  _seeded = false;
                                  _hint = null;
                                  _error = null;
                                }),
                                icon: const Icon(Icons.edit_rounded, size: 18),
                                label: Text(l10n.profileEditTitle),
                              ),
                            ),
                            _Line(
                              label: l10n.profileUsername,
                              value: patient.username.isEmpty
                                  ? l10n.profileNotSet
                                  : patient.username,
                            ),
                            _Line(
                              label: l10n.profileEmail,
                              value: patient.email.isEmpty
                                  ? l10n.profileNotSet
                                  : patient.email,
                            ),
                            _Line(
                              label: l10n.profilePhone,
                              value: patient.phone,
                            ),
                            _Line(label: l10n.profileBirthDate, value: birth),
                            _Line(
                              label: l10n.profileSex,
                              value: switch (patient.sex) {
                                'female' => l10n.sexFemale,
                                'male' => l10n.sexMale,
                                'other' => l10n.sexOther,
                                _ => l10n.sexUnspecified,
                              },
                            ),
                            _Line(label: l10n.profileCity, value: patient.city),
                            _Line(
                              label: l10n.profileBloodGroup,
                              value: patient.bloodType,
                              certification: patient.isCertified('bloodType')
                                  ? patient.certificationFor('bloodType')
                                  : null,
                              needsCertification: true,
                            ),
                            _Line(
                              label: l10n.profileHeight,
                              value: patient.heightCm == null
                                  ? l10n.notSet
                                  : '${patient.heightCm == patient.heightCm!.roundToDouble() ? patient.heightCm!.round() : patient.heightCm} cm',
                              certification: patient.isCertified('heightCm')
                                  ? patient.certificationFor('heightCm')
                                  : null,
                              needsCertification: true,
                            ),
                            _Line(
                              label: l10n.profileWeight,
                              value: patient.weightKg == null
                                  ? l10n.notSet
                                  : '${patient.weightKg == patient.weightKg!.roundToDouble() ? patient.weightKg!.round() : patient.weightKg} kg',
                              certification: patient.isCertified('weightKg')
                                  ? patient.certificationFor('weightKg')
                                  : null,
                              needsCertification: true,
                            ),
                            _Line(
                              label: l10n.profileAllergies,
                              value: patient.allergies.isEmpty
                                  ? l10n.noneListed
                                  : patient.allergies.join(', '),
                            ),
                            _Line(
                              label: l10n.profileConditions,
                              value: patient.conditions.isEmpty
                                  ? l10n.noneListed
                                  : patient.conditions.join(', '),
                            ),
                            _Line(
                              label: l10n.profileEmergencyContact,
                              value: patient.emergencyContactName.isEmpty
                                  ? l10n.notSet
                                  : patient.emergencyContactName,
                            ),
                            _Line(
                              label: l10n.profileEmergencyPhoneLogin,
                              value: patient.emergencyContactPhone.isEmpty
                                  ? l10n.notSet
                                  : patient.emergencyContactPhone,
                              last: true,
                            ),
                          ],
                        ),
                ),
              ),
              if (_hint != null) ...[
                const SizedBox(height: 10),
                Text(
                  _hint!,
                  style: GoogleFonts.manrope(
                    color: AppColors.forest,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 2,
                child: _VerificationCard(
                  verification: wallet.verification,
                  hasEmail: patient.email.isNotEmpty,
                  onVerify: (channel) => _openVerification(channel),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 2,
                child: SambaCard(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 6,
                  ),
                  child: Column(
                    children: [
                      _InfoTile(
                        icon: Icons.devices_rounded,
                        tint: AppColors.mintSoft,
                        color: AppColors.forest,
                        title: l10n.client,
                        subtitle: l10n.clientSubtitle(platformLabel),
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: Icons.translate_rounded,
                        tint: AppColors.mintSoft,
                        color: AppColors.forest,
                        title: l10n.languagePreference,
                        subtitle: l10n.languagePreferenceHint,
                        trailing: FilledButton.tonal(
                          onPressed: () => ref
                              .read(localeControllerProvider.notifier)
                              .toggle(),
                          child: Text(
                            locale.languageCode == 'fr'
                                ? l10n.switchToEnglish
                                : l10n.switchToFrench,
                          ),
                        ),
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: Icons.notifications_active_rounded,
                        tint: AppColors.goldSoft,
                        color: AppColors.goldDeep,
                        title: locale.languageCode == 'fr'
                            ? 'Notifications'
                            : 'Notifications',
                        subtitle: _notifMessage ??
                            (locale.languageCode == 'fr'
                                ? 'Alertes de rendez-vous, résultats et renouvellements.'
                                : 'Visit, result and refill alerts.'),
                        trailing: FilledButton.tonal(
                          onPressed: _notifEnabled ? null : _enableNotifications,
                          child: Text(
                            _notifEnabled
                                ? (locale.languageCode == 'fr'
                                      ? 'Autorisées'
                                      : 'Allowed')
                                : (locale.languageCode == 'fr'
                                      ? 'Autoriser'
                                      : 'Enable'),
                          ),
                        ),
                      ),
                      if (_biometricAvailable) ...[
                        const Divider(height: 1, color: AppColors.line),
                        _InfoTile(
                          icon: Icons.fingerprint_rounded,
                          tint: AppColors.mintSoft,
                          color: AppColors.forest,
                          title: locale.languageCode == 'fr'
                              ? 'Connexion biométrique'
                              : 'Biometric login',
                          subtitle: locale.languageCode == 'fr'
                              ? 'Empreinte digitale ou Face ID pour se connecter.'
                              : 'Fingerprint or Face ID to sign in.',
                          trailing: Switch.adaptive(
                            value: _biometricEnabled,
                            onChanged: _toggleBiometric,
                            activeColor: AppColors.forest,
                          ),
                        ),
                      ],
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: Icons.security_rounded,
                        tint: AppColors.infoSoft,
                        color: AppColors.info,
                        title: l10n.privacy,
                        subtitle: l10n.privacySubtitle,
                        onTap: () => context.push('/profile/privacy'),
                        trailing: const Icon(
                          Icons.chevron_right_rounded,
                          color: AppColors.muted,
                        ),
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: Icons.folder_shared_rounded,
                        tint: AppColors.goldSoft,
                        color: AppColors.goldDeep,
                        title: l10n.dataRightsTitle,
                        subtitle: l10n.dataRightsSubtitle,
                        onTap: () => context.push('/profile/data-rights'),
                        trailing: const Icon(
                          Icons.chevron_right_rounded,
                          color: AppColors.muted,
                        ),
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: wallet.apiReachable
                            ? Icons.cloud_done_rounded
                            : Icons.cloud_off_rounded,
                        tint: wallet.apiReachable
                            ? AppColors.mintSoft
                            : AppColors.claySoft,
                        color: wallet.apiReachable
                            ? AppColors.forest
                            : AppColors.clay,
                        title: wallet.apiReachable
                            ? l10n.apiConnected
                            : l10n.apiUnreachable,
                        subtitle: wallet.apiBaseUrl,
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              tooltip: l10n.retryConnection,
                              onPressed: () =>
                                  ref.read(walletProvider.notifier).probeApi(),
                              icon: const Icon(Icons.refresh_rounded, size: 18),
                            ),
                            IconButton(
                              tooltip: l10n.editApiUrl,
                              onPressed: () =>
                                  _editApiUrl(context, ref, wallet.apiBaseUrl),
                              icon: const Icon(Icons.edit_rounded, size: 18),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 3,
                child: SambaCard(
                  child: Row(
                    children: [
                      const IconTile(
                        icon: Icons.info_rounded,
                        tint: AppColors.mintSoft,
                        color: AppColors.forest,
                        size: 40,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          l10n.buildInfo,
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                            fontSize: 13.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 22),
              FadeSlideIn(
                order: 4,
                child: OutlinedButton.icon(
                  onPressed: () async {
                    final everywhere = await showDialog<bool>(
                      context: context,
                      builder: (dialogContext) => AlertDialog(
                        title: Text(l10n.signOutTitle),
                        content: Text(l10n.signOutBody),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.pop(dialogContext),
                            child: Text(l10n.signOutCancel),
                          ),
                          TextButton(
                            onPressed: () =>
                                Navigator.pop(dialogContext, false),
                            child: Text(l10n.signOutThisDevice),
                          ),
                          FilledButton(
                            onPressed: () => Navigator.pop(dialogContext, true),
                            child: Text(l10n.signOutEverywhere),
                          ),
                        ],
                      ),
                    );
                    if (everywhere == null) return;
                    ref
                        .read(sessionProvider.notifier)
                        .signOut(everywhere: everywhere);
                    if (context.mounted) context.go('/login');
                  },
                  icon: const Icon(Icons.logout_rounded, size: 19),
                  label: Text(l10n.signOut),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _editApiUrl(
    BuildContext context,
    WidgetRef ref,
    String current,
  ) async {
    final controller = TextEditingController(text: current);
    final saved = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.cream,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (context) {
        final l10n = context.l10n;
        return Padding(
          padding: EdgeInsets.fromLTRB(
            22,
            18,
            22,
            22 + MediaQuery.viewInsetsOf(context).bottom,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                l10n.connectTitle,
                style: GoogleFonts.fraunces(
                  fontSize: 22,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                l10n.connectBody,
                style: GoogleFonts.manrope(
                  color: AppColors.muted,
                  height: 1.45,
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: controller,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(
                  labelText: l10n.connectApiBase,
                  hintText: kProductionApiUrl,
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () {
                        final base = Uri.base;
                        final host =
                            base.hasPort && base.port != 80 && base.port != 443
                            ? '${base.scheme}://${base.host}:${base.port}'
                            : '${base.scheme}://${base.host}';
                        Navigator.pop(context, host);
                      },
                      child: Text(l10n.connectUseSite),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton(
                      onPressed: () => Navigator.pop(
                        context,
                        kProductionApiUrl,
                      ),
                      child: Text(l10n.connectProduction),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: () => Navigator.pop(context, controller.text.trim()),
                child: Text(l10n.connectSaveSync),
              ),
            ],
          ),
        );
      },
    );
    controller.dispose();
    if (saved == null || saved.isEmpty || !context.mounted) return;
    final uri = Uri.tryParse(saved);
    if (uri != null && uri.scheme == 'http' && uri.host != 'localhost' && uri.host != '10.0.2.2') {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.l10n.connectHttpsOnly)),
      );
      return;
    }
    await ref.read(walletProvider.notifier).setApiBaseUrl(saved);
    if (!context.mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(
      SnackBar(content: Text(context.l10n.connectApiSet(saved))),
    );
  }
}

/// Phone/email verification card with live state from the wallet payload.
class _VerificationCard extends StatelessWidget {
  const _VerificationCard({
    required this.verification,
    required this.hasEmail,
    required this.onVerify,
  });

  final VerificationStatus verification;
  final bool hasEmail;
  final void Function(String channel) onVerify;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final allVerified =
        verification.phoneVerified && verification.emailVerified;
    return SambaCard(
      accent: allVerified
          ? AppColors.leaf
          : (verification.required ? AppColors.danger : AppColors.clay),
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              IconTile(
                icon: allVerified
                    ? Icons.verified_rounded
                    : Icons.verified_user_outlined,
                tint: allVerified ? AppColors.mintSoft : AppColors.infoSoft,
                color: allVerified ? AppColors.leaf : AppColors.forest,
                size: 40,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.verifyAccountTitle,
                      style: GoogleFonts.manrope(
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.verifyAccountSubtitle,
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        fontSize: 12.5,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          _VerificationRow(
            label: l10n.verifyPhoneLabel,
            verified: verification.phoneVerified,
            actionLabel: l10n.verifyAction,
            onVerify: () => onVerify('phone'),
          ),
          const Divider(height: 1, color: AppColors.line),
          _VerificationRow(
            label: l10n.verifyEmailLabel,
            verified: verification.emailVerified,
            actionLabel: l10n.verifyAction,
            onVerify: hasEmail ? () => onVerify('email') : null,
            hint: hasEmail ? null : l10n.verifyAddEmailHint,
          ),
          if (verification.required && verification.needsAttention) ...[
            const SizedBox(height: 10),
            Text(
              l10n.verifyRequiredNote,
              style: GoogleFonts.manrope(
                color: AppColors.danger,
                fontWeight: FontWeight.w700,
                fontSize: 12.5,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _VerificationRow extends StatelessWidget {
  const _VerificationRow({
    required this.label,
    required this.verified,
    required this.actionLabel,
    this.onVerify,
    this.hint,
  });

  final String label;
  final bool verified;
  final String actionLabel;
  final VoidCallback? onVerify;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  hint ??
                      (verified
                          ? l10n.verifyStatusVerified
                          : l10n.verifyStatusUnverified),
                  style: GoogleFonts.manrope(
                    color: verified ? AppColors.leaf : AppColors.muted,
                    fontSize: 12.5,
                    fontWeight: verified ? FontWeight.w700 : FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          if (verified)
            const Icon(
              Icons.check_circle_rounded,
              color: AppColors.leaf,
              size: 22,
            )
          else if (onVerify != null)
            FilledButton.tonal(onPressed: onVerify, child: Text(actionLabel)),
        ],
      ),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({
    required this.label,
    required this.value,
    this.last = false,
    this.certification,
    this.needsCertification = false,
  });

  final String label;
  final String value;
  final bool last;
  final FieldCertification? certification;
  final bool needsCertification;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final certified = certification != null;
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 118,
            child: Text(
              label,
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontWeight: FontWeight.w600,
                fontSize: 14,
              ),
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        value,
                        style: GoogleFonts.manrope(
                          fontWeight: FontWeight.w800,
                          fontSize: 14.5,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                    if (needsCertification)
                      Icon(
                        certified
                            ? Icons.verified_rounded
                            : Icons.hourglass_top_rounded,
                        size: 18,
                        color: certified ? AppColors.forest : AppColors.clay,
                      ),
                  ],
                ),
                if (needsCertification)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      certified
                          ? l10n.certifiedByDoctor(certification!.clinicianName)
                          : l10n.awaitingDoctorCertification,
                      style: GoogleFonts.manrope(
                        color: certified ? AppColors.forest : AppColors.muted,
                        fontWeight: FontWeight.w600,
                        fontSize: 12,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoTile extends StatelessWidget {
  const _InfoTile({
    required this.icon,
    required this.tint,
    required this.color,
    required this.title,
    required this.subtitle,
    this.trailing,
    this.onTap,
  });

  final IconData icon;
  final Color tint;
  final Color color;
  final String title;
  final String subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final content = Padding(
      padding: const EdgeInsets.fromLTRB(4, 14, 4, 14),
      child: Row(
        children: [
          IconTile(icon: icon, tint: tint, color: color, size: 40),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    height: 1.35,
                    fontSize: 13,
                  ),
                ),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
    if (onTap == null) return content;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: content,
    );
  }
}
