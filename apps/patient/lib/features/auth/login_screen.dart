import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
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
  String? _error;
  String? _hint;
  String? _resetTicket;
  OtpChallenge? _challenge;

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
      setState(() => _error = 'Enter your username, email, phone, or Samba ID.');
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
      setState(() {
        _challenge = challenge;
        _resetMode = reset;
        _needsVerification = false;
        _step = _LoginStep.otp;
        _code.clear();
        _busy = false;
        _hint = challenge.devOtp.isNotEmpty
            ? (challenge.via == 'emergency'
                ? 'Code sent to emergency number ${challenge.maskedDest}. Dev code: ${challenge.devOtp}'
                : 'Code sent to ${challenge.maskedDest}. Dev code: ${challenge.devOtp}')
            : (challenge.via == 'emergency'
                ? 'Code sent to your emergency number (${challenge.maskedDest}).'
                : 'Code sent to ${challenge.maskedDest}.');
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
      setState(() => _error = 'Enter the 6-digit code.');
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
          _hint =
              'Choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts.';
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
      setState(() => _error = 'Enter your username, email, phone, or Samba ID.');
      return;
    }
    if (pin.length != 6) {
      setState(() => _error = 'Enter your 6-digit PIN.');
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
      context.go('/wallet');
    } catch (error) {
      if (!mounted) return;
      final message = '$error'.replaceFirst('Exception: ', '');
      setState(() {
        _error = message;
        _needsVerification = message.contains('Verify your phone or email') ||
            message.contains('VERIFICATION_REQUIRED');
        _busy = false;
      });
    }
  }

  Future<void> _saveNewPin() async {
    final ticket = _resetTicket ?? '';
    final pin = _newPin.text.trim();
    final confirm = _confirmPin.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(pin)) {
      setState(() => _error = 'Choose a new 6-digit PIN.');
      return;
    }
    if (pin != confirm) {
      setState(() => _error = 'PIN codes do not match.');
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
    if (!_seeded && session.phone.isNotEmpty) {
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
        subtitle =
            'Sign in with username or email. We send a 6-digit code to your emergency number, or you can use your PIN.';
      case _LoginStep.otp:
        title = _resetMode ? 'Reset your PIN' : 'Enter verification code';
        subtitle = _challenge == null
            ? 'Enter the 6-digit code.'
            : _challenge!.via == 'emergency'
                ? 'We sent a 6-digit code to your emergency number (${_challenge!.maskedDest}). Codes expire in 10 minutes and allow 5 attempts.'
                : 'We sent a 6-digit code to ${_challenge!.maskedDest}. Codes expire in 10 minutes and allow 5 attempts.';
      case _LoginStep.pin:
        title = 'Enter your PIN';
        subtitle = 'Use the 6-digit PIN for ${_identifier.text.trim()}.';
      case _LoginStep.newPin:
        title = 'Choose a new PIN';
        subtitle =
            'Set a new 6-digit PIN after verifying your identity. This signs you in.';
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
                            decoration: const InputDecoration(
                              labelText: 'Username or email',
                              hintText: 'username, email, phone, or Samba ID',
                              prefixIcon: Icon(Icons.badge_rounded),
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
                            label: Text(_busy ? 'Sending…' : 'Send 6-digit code'),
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
                            child: const Text('Use PIN instead'),
                          ),
                          Center(
                            child: TextButton(
                              onPressed: _busy ? null : () => _sendCode(reset: true),
                              child: Text(
                                'Forgot password?',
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
                            decoration: const InputDecoration(
                              labelText: '6-digit code',
                              counterText: '',
                              prefixIcon: Icon(Icons.pin_rounded),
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
                                  ? 'Checking…'
                                  : (_resetMode ? 'Verify and continue' : 'Sign in'),
                            ),
                          ),
                          const SizedBox(height: 8),
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _sendCode(reset: _resetMode),
                            child: const Text('Resend code'),
                          ),
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: const Text('Back'),
                          ),
                        ],
                        if (_step == _LoginStep.pin) ...[
                          TextField(
                            controller: _identifier,
                            decoration: const InputDecoration(
                              labelText: 'Username or email',
                              hintText: 'username, email, phone, or Samba ID',
                              prefixIcon: Icon(Icons.badge_rounded),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _pin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: const InputDecoration(
                              labelText: '6-digit PIN',
                              counterText: '',
                              prefixIcon: Icon(Icons.lock_rounded),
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
                            label: Text(_busy ? 'Signing in…' : 'Sign in with PIN'),
                          ),
                          if (_needsVerification) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : () => _sendCode(reset: false),
                              icon: const Icon(Icons.mark_email_read_rounded, size: 20),
                              label: const Text('Send verification code'),
                            ),
                          ],
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: const Text('Back to code sign-in'),
                          ),
                        ],
                        if (_step == _LoginStep.newPin) ...[
                          TextField(
                            controller: _newPin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: const InputDecoration(
                              labelText: 'New 6-digit PIN',
                              counterText: '',
                              prefixIcon: Icon(Icons.lock_rounded),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _confirmPin,
                            obscureText: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: const InputDecoration(
                              labelText: 'Confirm new PIN',
                              counterText: '',
                              prefixIcon: Icon(Icons.lock_outline_rounded),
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
                            label: Text(_busy ? 'Saving…' : 'Save PIN and sign in'),
                          ),
                          TextButton(
                            onPressed: _busy ? null : _backToIdentify,
                            child: const Text('Cancel'),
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
                          const SizedBox(height: 6),
                          Center(
                            child: TextButton(
                              onPressed:
                                  _busy ? null : () => context.go('/register'),
                              child: Text(
                                'Create a new wallet',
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
