import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../data/api/samba_api.dart';

/// Presents the phone/email verification flow for the signed-in wallet.
///
/// Returns true when the channel was verified, false when cancelled.
Future<bool> showVerificationSheet(
  BuildContext context,
  WidgetRef ref, {
  required String channel,
}) async {
  final verified = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.cream,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (context) => VerificationSheet(channel: channel),
  );
  return verified ?? false;
}

/// Bottom sheet that requests a 6-digit code and confirms it.
///
/// States: idle → sending → awaiting code → confirming → success/error.
class VerificationSheet extends ConsumerStatefulWidget {
  const VerificationSheet({super.key, required this.channel});

  /// 'phone' or 'email'.
  final String channel;

  @override
  ConsumerState<VerificationSheet> createState() => _VerificationSheetState();
}

class _VerificationSheetState extends ConsumerState<VerificationSheet> {
  final _code = TextEditingController();
  OtpChallenge? _challenge;
  bool _sending = false;
  bool _confirming = false;
  String? _error;
  String? _hint;
  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  /// The destination that really received the code. The server may fall back
  /// to another channel (for example email login delivered by SMS), so the
  /// heading follows the challenge, while confirm still sends the requested
  /// channel key used to store the code.
  bool get _isEmail {
    final actual = _challenge?.channel.trim() ?? '';
    return (actual.isEmpty ? widget.channel : actual) == 'email';
  }

  @override
  void initState() {
    super.initState();
    // Request the first code as soon as the sheet opens.
    WidgetsBinding.instance.addPostFrameCallback((_) => _requestCode());
  }

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _code.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _resendCooldown = 60);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      setState(() => _resendCooldown = _resendCooldown > 0 ? _resendCooldown - 1 : 0);
      if (_resendCooldown == 0) timer.cancel();
    });
  }

  Future<void> _requestCode() async {
    if (_sending || _confirming) return;
    setState(() {
      _sending = true;
      _error = null;
      _hint = null;
    });
    try {
      final challenge = await ref
          .read(walletProvider.notifier)
          .requestVerification(channel: widget.channel);
      if (!mounted) return;
      setState(() {
        _challenge = challenge;
        _sending = false;
        _hint = context.l10n.verifyCodeSentTo(challenge.maskedDest);
      });
      _startCooldown();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _confirm() async {
    final code = _code.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _error = context.l10n.verifyErrorEnterCode);
      return;
    }
    setState(() {
      _confirming = true;
      _error = null;
    });
    try {
      await ref
          .read(walletProvider.notifier)
          .confirmVerification(channel: widget.channel, code: code);
      if (!mounted) return;
      Navigator.pop(context, true);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _confirming = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final busy = _sending || _confirming;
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
            _isEmail ? l10n.verifyEmailLabel : l10n.verifyPhoneLabel,
            style: GoogleFonts.fraunces(
              fontSize: 22,
              fontWeight: FontWeight.w600,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            _challenge == null
                ? (_isEmail ? l10n.verifyAddEmailHint : l10n.verifyAccountSubtitle)
                : l10n.verifyCodeSentTo(_challenge!.maskedDest),
            style: GoogleFonts.manrope(color: AppColors.muted, height: 1.45),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _code,
            enabled: !busy,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: InputDecoration(
              labelText: l10n.verifyCodeLabel,
              counterText: '',
            ),
          ),
          if (_challenge?.devOtp.isNotEmpty ?? false) ...[
            const SizedBox(height: 6),
            Text(
              'Dev code: ${_challenge!.devOtp}',
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontSize: 12,
              ),
            ),
          ],
          if (_hint != null) ...[
            const SizedBox(height: 8),
            Text(
              _hint!,
              style: GoogleFonts.manrope(
                color: AppColors.forest,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: GoogleFonts.manrope(
                color: Colors.red.shade700,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: busy ? null : () => Navigator.pop(context, false),
                  child: Text(l10n.verifyCancel),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: busy ? null : _confirm,
                  child: _confirming
                      ? Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                            const SizedBox(width: 8),
                            Text(l10n.verifyConfirming),
                          ],
                        )
                      : Text(l10n.verifyConfirmCode),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: TextButton(
              onPressed: (busy || _resendCooldown > 0) ? null : _requestCode,
              child: _sending
                  ? Text(l10n.verifySendingCode)
                  : Text(
                      _resendCooldown > 0
                          ? l10n.verifyResendIn(_resendCooldown)
                          : (_challenge == null
                              ? l10n.verifySendCode
                              : l10n.verifyResend),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}
