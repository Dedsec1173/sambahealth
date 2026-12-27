import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/biometric_service.dart';
import '../../core/state/locale_controller.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/samba_api.dart';

enum _LoginStep { identify, otp, pin, newPin }

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _identifier = TextEditingController();
  final _code = TextEditingController();
  final _pin = TextEditingController();
  final _newPin = TextEditingController();
  final _confirmPin = TextEditingController();
  var _seeded = false;
  var _busy = false;
  var _step = _LoginStep.identify;
  var _resetMode = false;
  var _needsVerification = false;
  var _biometricAvailable = false;
  var _biometricEnabled = false;
  var _biometricTriggered = false;
  String? _error;
  String? _hint;
  String? _resetTicket;
  OtpChallenge? _challenge;

  @override
  void initState() {
    super.initState();
    _checkBiometric();
  }

  Future<void> _checkBiometric() async {
    final bio = BiometricService.instance;
    final available = await bio.isAvailable;
    final enabled = await bio.isEnabled;
    if (!mounted) return;
    setState(() {
      _biometricAvailable = available;
      _biometricEnabled = enabled;
    });
    if (enabled && !_biometricTriggered) {
      _biometricTriggered = true;
      _signInWithBiometric();
    }
  }

  Future<void> _signInWithBiometric() async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final credentials = await BiometricService.instance.authenticate(
      reason: fr
          ? 'Authentifiez-vous pour accéder à Samba Health'
          : 'Authenticate to access Samba Health',
    );
    if (credentials == null || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(sessionProvider.notifier).signIn(
            identifier: credentials.identifier,
            pin: credentials.pin,
          );
      if (!mounted) return;
      context.go('/wallet');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = '$error'.replaceFirst('Exception: ', '');
        _busy = false;
      });
    }
  }

  @override
  void dispose() {
    _identifier.dispose();
    _code.dispose();
    _pin.dispose();
    _newPin.dispose();
    _confirmPin.dispose();
    super.dispose();
  }

  String? _preferredChannel(String identifier) {
    if (identifier.contains('@')) return 'email';
    final digits = identifier.replaceAll(RegExp(r'\D'), '');
    if (digits.length >= 8) return 'phone';
    return null;
  }

  Future<void> _sendCode({required bool reset}) async {
    final identifier = _identifier.text.trim();
    if (identifier.length < 3) {
      setState(() => _error = context.l10n.loginErrorIdentifier);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _hint = null;
    });
    try {
      final challenge = reset
          ? await ref.read(sessionProvider.notifier).requestResetCode(
                identifier: identifier,
                channel: _preferredChannel(identifier),
              )
          : await ref.read(sessionProvider.notifier).requestLoginCode(
                identifier: identifier,
                channel: _preferredChannel(identifier),
              );
      if (!mounted) return;
      final l10n = context.l10n;
      setState(() {
        _challenge = challenge;
        _resetMode = reset;
        _needsVerification = false;
        _step = _LoginStep.otp;
        _code.clear();
        _busy = false;
        _hint = challenge.devOtp.isNotEmpty
            ? (challenge.via == 'emergency'
                ? l10n.loginCodeSentEmergencyDev(
                    challenge.maskedDest,
                    challenge.devOtp,
                  )
                : l10n.loginCodeSentDev(
                    challenge.maskedDest,
                    challenge.devOtp,
                  ))
            : (challenge.via == 'emergency'
                ? l10n.loginCodeSentEmergency(challenge.maskedDest)
                : l10n.loginCodeSent(challenge.maskedDest));
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = '$error'.replaceFirst('Exception: ', '');
        _busy = false;
      });
    }
  }

  Future<void> _verifyCode() async {
    final identifier = _identifier.text.trim();
    final code = _code.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _error = context.l10n.loginErrorCode);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_resetMode) {
        final ticket = await ref.read(sessionProvider.notifier).verifyResetCode(
              identifier: identifier,
              code: code,
            );
        if (!mounted) return;
        setState(() {
          _resetTicket = ticket;
          _step = _LoginStep.newPin;
          _newPin.clear();
          _confirmPin.clear();
          _busy = false;
          _hint = context.l10n.loginErrorNewPinHint;
        });
        return;
      }
      await ref.read(sessionProvider.notifier).signInWithCode(
            identifier: identifier,
            code: code,
          );
      if (!mounted) return;
      context.go('/wallet');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = '$error'.replaceFirst('Exception: ', '');
        _busy = false;
      });
    }
  }

  Future<void> _signInWithPin() async {
    final identifier = _identifier.text.trim();
    final pin = _pin.text.trim();
    if (identifier.length < 3) {
      setState(() => _error = context.l10n.loginErrorIdentifier);
      return;
    }
    if (pin.length != 6) {
      setState(() => _error = context.l10n.loginErrorPin);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(sessionProvider.notifier)
          .signIn(identifier: identifier, pin: pin);
      if (!mounted) return;
      await _offerBiometricEnrollment(identifier, pin);
      if (!mounted) return;
      context.go('/wallet');
    } catch (error) {
      if (!mounted) return;
      final message = '$error'.replaceFirst('Exception: ', '');
      final needsVerification =
          message.contains('Verify your phone or email') ||
          message.contains('Vérifiez votre téléphone') ||
          message.contains('VERIFICATION_REQUIRED');
      setState(() {
        _error = needsVerification ? context.l10n.loginVerifyRequired : message;
        _needsVerification = needsVerification;
        _busy = false;
      });
    }
  }

  Future<void> _saveNewPin() async {
    final ticket = _resetTicket ?? '';
    final pin = _newPin.text.trim();
    final confirm = _confirmPin.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(pin)) {
      setState(() => _error = context.l10n.loginErrorNewPin);
      return;
    }
    if (pin != confirm) {
      setState(() => _error = context.l10n.loginErrorPinMismatch);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(sessionProvider.notifier).completePinReset(
            resetTicket: ticket,
            newPin: pin,
          );
      if (!mounted) return;
      context.go('/wallet');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = '$error'.replaceFirst('Exception: ', '');
        _busy = false;
      });
    }
  }

  Future<void> _offerBiometricEnrollment(String identifier, String pin) async {
    if (_biometricEnabled || !_biometricAvailable) return;
    final bio = BiometricService.instance;
    final available = await bio.isAvailable;
    if (!available || !mounted) return;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final accepted = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(fr ? 'Activer la biométrie ?' : 'Enable biometrics?'),
        content: Text(fr
            ? 'Utilisez votre empreinte ou Face ID pour vous connecter rapidement la prochaine fois.'
            : 'Use your fingerprint or Face ID to log in quickly next time.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(fr ? 'Plus tard' : 'Later'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.pop(ctx, true),
            icon: const Icon(Icons.fingerprint_rounded, size: 20),
            label: Text(fr ? 'Activer' : 'Enable'),
          ),
        ],
      ),
    );
    if (accepted == true) {
      await bio.enable(identifier: identifier, pin: pin);
    }
  }

  void _backToIdentify() {
    setState(() {
      _step = _LoginStep.identify;
      _resetMode = false;
      _resetTicket = null;
      _challenge = null;
      _needsVerification = false;
      _code.clear();
      _pin.clear();
      _newPin.clear();
      _confirmPin.clear();
      _error = null;
      _hint = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final session = ref.watch(sessionProvider);
    final locale = ref.watch(localeControllerProvider);
    if (!_seeded && session.signedIn && session.phone.isNotEmpty) {
      _identifier.text = session.phone;
      _seeded = true;
    }
    final greeting = session.fullName.isNotEmpty
        ? l10n.welcomeBackNamed(session.fullName)
        : l10n.welcomeBack;

    String title;
    String subtitle;
    switch (_step) {
      case _LoginStep.identify:
        title = greeting;
        subtitle = l10n.loginSubtitle;
      case _LoginStep.otp:
        title = _resetMode ? l10n.loginResetTitle : l10n.loginOtpTitle;
        subtitle = _challenge == null
            ? l10n.loginOtpSubtitle
            : _challenge!.via == 'emergency'
                ? l10n.loginCodeSentEmergency(_challenge!.maskedDest)
                : l10n.loginCodeSent(_challenge!.maskedDest);
      case _LoginStep.pin:
        title = l10n.loginPinTitle;
        subtitle = l10n.loginPinSubtitle(_identifier.text.trim());
      case _LoginStep.newPin:
        title = l10n.loginNewPinTitle;
        subtitle = l10n.loginNewPinSubtitle;
    }

    return Scaffold(
      body: SambaBackground(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            SizedBox(
              height: 300,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ClipRRect(
                    borderRadius: const BorderRadius.vertical(
                      bottom: Radius.circular(36),
                    ),
                    child: Image.asset(
                      AppImages.onboardingWallet,
                      fit: BoxFit.cover,
                      alignment: Alignment.topCenter,
                      color: AppColors.forest.withValues(alpha: 0.12),
                      colorBlendMode: BlendMode.multiply,
                    ),
                  ),
                  Positioned.fill(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        borderRadius: const BorderRadius.vertical(
                          bottom: Radius.circular(36),
                        ),
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [
                            AppColors.forestDeep.withValues(alpha: 0.72),
                            AppColors.forest.withValues(alpha: 0.35),
                            AppColors.sand.withValues(alpha: 0.92),
                          ],
                          stops: const [0, 0.5, 1],
                        ),
                      ),
                    ),
                  ),
                  SafeArea(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(24, 12, 24, 0),
                      child: FadeSlideIn(
                        child: Row(
                          children: [
                            const SambaMark(size: 52, ring: true),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    l10n.appTitle,
                                    style: GoogleFonts.fraunces(
                                      color: Colors.white,
                                      fontSize: 22,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    l10n.hospitalDigitalWallet,
                                    style: GoogleFonts.manrope(
                                      color: AppColors.mint,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 0.4,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            TextButton(
                              onPressed: () =>
                                  ref.read(localeControllerProvider.notifier).toggle(),
                              style: TextButton.styleFrom(
                                foregroundColor: Colors.white,
                                backgroundColor:
                                    Colors.white.withValues(alpha: 0.14),
                              ),
                              child: Text(
                                locale.languageCode == 'fr'
                                    ? l10n.switchToEnglish
                                    : l10n.switchToFrench,
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 12,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Transform.translate(
              offset: const Offset(0, -36),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
                child: FadeSlideIn(
                  order: 1,
                  child: SambaCard(
                    padding: const EdgeInsets.fromLTRB(22, 26, 22, 24),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          title,
                          style: GoogleFonts.fraunces(
                            fontSize: 26,
                            fontWeight: FontWeight.w600,
                            color: AppColors.ink,
                            letterSpacing: -0.4,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          subtitle,
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            height: 1.5,
                          ),
                        ),
                        const SizedBox(height: 22),
                        if (_step == _LoginStep.identify) ...[
                          TextField(
                            controller: _identifier,
                            keyboardType: TextInputType.text,
                            autofillHints: const [
                              AutofillHints.username,
                              AutofillHints.email,
                              AutofillHints.telephoneNumber,
                            ],
                            decoration: InputDecoration(
                              labelText: l10n.loginIdentifierLabel,
                              hintText: l10n.loginIdentifierHint,
                              prefixIcon: const Icon(Icons.badge_rounded),
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: _busy ? null : () => _sendCode(reset: false),
                            icon: _busy
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : const Icon(Icons.sms_rounded, size: 20),
                            label: Text(
                              _busy ? l10n.loginSending : l10n.loginSendCode,
                            ),
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton(
                            onPressed: _busy
                                ? null
                                : () => setState(() {
                                      _step = _LoginStep.pin;
                                      _error = null;
                                      _hint = null;
                                    }),
                            child: Text(l10n.loginUsePin),
                          ),
                          Center(
                            child: TextButton(
                              onPressed: _busy ? null : () => _sendCode(reset: true),
                              child: Text(
                                l10n.loginForgotPin,
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.forest,
                                ),
                              ),
                            ),
                          ),
                        ],
                        if (_step == _LoginStep.otp) ...[
                          TextField(
                            controller: _code,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            autofillHints: const [AutofillHints.oneTimeCode],
                            decoration: InputDecoration(
                              labelText: l10n.verifyCodeLabel,
                              counterText: '',
                              prefixIcon: const Icon(Icons.pin_rounded),
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: _busy ? null : _verifyCode,
                            icon: _busy
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : const Icon(Icons.verified_rounded, size: 20),
                            label: Text(
                              _busy
                                  ? l10n.loginChecking
                                  : (_resetMode
                                        ? l10n.loginVerifyContinue
                                        : l10n.loginSendCodeButton),
                            ),
                          ),
                          const SizedBox(height: 8),
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _sendCode(reset: _resetMode),
                            child: Text(l10n.loginResend),
                          ),
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: Text(l10n.loginBack),
                          ),
                        ],
                        if (_step == _LoginStep.pin) ...[
                          TextField(
                            controller: _identifier,
                            decoration: InputDecoration(
                              labelText: l10n.loginIdentifierLabel,
                              hintText: l10n.loginIdentifierHint,
                              prefixIcon: const Icon(Icons.badge_rounded),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _pin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: InputDecoration(
                              labelText: l10n.loginPinLabel,
                              counterText: '',
                              prefixIcon: const Icon(Icons.lock_rounded),
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: _busy ? null : _signInWithPin,
                            icon: _busy
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : const Icon(Icons.login_rounded, size: 20),
                            label: Text(
                              _busy ? l10n.loginSigningIn : l10n.loginSignInWithPin,
                            ),
                          ),
                          if (_needsVerification) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : () => _sendCode(reset: false),
                              icon: const Icon(Icons.mark_email_read_rounded, size: 20),
                              label: Text(l10n.loginSendVerificationCode),
                            ),
                          ],
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: Text(l10n.loginBackToCode),
                          ),
                        ],
                        if (_step == _LoginStep.newPin) ...[
                          TextField(
                            controller: _newPin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: InputDecoration(
                              labelText: l10n.loginNewPinLabel,
                              counterText: '',
                              prefixIcon: const Icon(Icons.lock_rounded),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _confirmPin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: InputDecoration(
                              labelText: l10n.loginConfirmNewPinLabel,
                              counterText: '',
                              prefixIcon: const Icon(Icons.lock_outline_rounded),
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: _busy ? null : _saveNewPin,
                            icon: _busy
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : const Icon(Icons.check_rounded, size: 20),
                            label: Text(
                              _busy ? l10n.loginSaving : l10n.loginSavePin,
                            ),
                          ),
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: Text(l10n.cancel),
                          ),
                        ],
                        if (_hint != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 10),
                            child: Text(
                              _hint!,
                              style: GoogleFonts.manrope(
                                color: AppColors.forest,
                                fontWeight: FontWeight.w600,
                                height: 1.4,
                              ),
                            ),
                          ),
                        AnimatedSize(
                          duration: const Duration(milliseconds: 220),
                          child: _error == null
                              ? const SizedBox(width: double.infinity)
                              : Padding(
                                  padding: const EdgeInsets.only(top: 10),
                                  child: Row(
                                    children: [
                                      const Icon(
                                        Icons.error_rounded,
                                        size: 18,
                                        color: AppColors.danger,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          _error!,
                                          style: GoogleFonts.manrope(
                                            color: AppColors.danger,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                        ),
                        if (_step == _LoginStep.identify) ...[
                          if (_biometricAvailable && _biometricEnabled) ...[
                            const SizedBox(height: 12),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : _signInWithBiometric,
                              icon: const Icon(Icons.fingerprint_rounded, size: 22),
                              label: Text(
                                Localizations.localeOf(context).languageCode == 'fr'
                                    ? 'Connexion biométrique'
                                    : 'Biometric login',
                              ),
                            ),
                          ],
                          const SizedBox(height: 6),
                          Center(
                            child: TextButton(
                              onPressed:
                                  _busy ? null : () => context.go('/register'),
                              child: Text(
                                l10n.loginCreateWallet,
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.forest,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
