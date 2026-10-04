import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import 'terms_sheet.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  var _accepted = false;
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _pin.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _openTerms() async {
    final accepted = await showTermsSheet(context);
    if (accepted == true && mounted) {
      setState(() => _accepted = true);
    }
  }

  Future<void> _register() async {
    final name = _name.text.trim();
    final phone = _phone.text.trim();
    final pin = _pin.text.trim();
    final confirm = _confirm.text.trim();

    if (name.length < 3) {
      setState(() => _error = 'Enter your full name.');
      return;
    }
    if (phone.length < 9) {
      setState(() => _error = 'Enter a valid phone number.');
      return;
    }
    if (pin.length != 6) {
      setState(() => _error = 'Choose a 6-digit PIN.');
      return;
    }
    if (pin != confirm) {
      setState(() => _error = 'PIN codes do not match.');
      return;
    }
    if (!_accepted) {
      setState(() => _error = 'Accept the terms and conditions to continue.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(sessionProvider.notifier).register(
            fullName: name,
            phone: phone,
            pin: pin,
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
  Widget build(BuildContext context) {
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              FadeSlideIn(
                child: Row(
                  children: [
                    Pressable(
                      onTap: () => context.go('/onboarding'),
                      child: Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(
                          color: AppColors.cream,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.line),
                        ),
                        child: const Icon(Icons.arrow_back_rounded, size: 20),
                      ),
                    ),
                    const SizedBox(width: 14),
                    const SambaMark(size: 48, ring: true),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Create your wallet',
                            style: GoogleFonts.fraunces(
                              fontSize: 22,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                              letterSpacing: -0.3,
                            ),
                          ),
                          Text(
                            'Hospital-grade secure registration',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
              FadeSlideIn(
                order: 1,
                child: PatternPanel(
                  padding: const EdgeInsets.all(18),
                  child: Row(
                    children: [
                      const IconTile(
                        icon: Icons.local_hospital_rounded,
                        tint: Color(0x33FFFFFF),
                        color: Colors.white,
                        size: 44,
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Text(
                          'Your health record stays on your device and syncs only when you allow it.',
                          style: GoogleFonts.manrope(
                            color: Colors.white,
                            fontWeight: FontWeight.w600,
                            height: 1.45,
                            fontSize: 13.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              FadeSlideIn(
                order: 2,
                child: SambaCard(
                  padding: const EdgeInsets.fromLTRB(22, 24, 22, 22),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Patient details',
                        style: GoogleFonts.fraunces(
                          fontSize: 24,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Set up your Samba Health wallet in under a minute.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 20),
                      TextField(
                        controller: _name,
                        textCapitalization: TextCapitalization.words,
                        decoration: const InputDecoration(
                          labelText: 'Full name',
                          prefixIcon: Icon(Icons.person_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(
                          labelText: 'Phone',
                          prefixText: '+237  ',
                          prefixIcon: Icon(Icons.smartphone_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _pin,
                        obscureText: true,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: const InputDecoration(
                          labelText: 'Create 6-digit PIN',
                          counterText: '',
                          prefixIcon: Icon(Icons.lock_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _confirm,
                        obscureText: true,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: const InputDecoration(
                          labelText: 'Confirm PIN',
                          counterText: '',
                          prefixIcon: Icon(Icons.verified_user_rounded),
                        ),
                      ),
                      const SizedBox(height: 18),
                      _TermsTile(
                        accepted: _accepted,
                        onChanged: (value) => setState(() => _accepted = value),
                        onRead: _openTerms,
                      ),
                      AnimatedSize(
                        duration: const Duration(milliseconds: 220),
                        child: _error == null
                            ? const SizedBox(width: double.infinity)
                            : Padding(
                                padding: const EdgeInsets.only(top: 12),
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
                      const SizedBox(height: 20),
                      FilledButton.icon(
                        onPressed: _busy ? null : _register,
                        icon: _busy
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.health_and_safety_rounded, size: 20),
                        label: Text(_busy ? 'Creating wallet…' : 'Create wallet'),
                      ),
                      const SizedBox(height: 10),
                      Center(
                        child: TextButton(
                          onPressed: () => context.go('/login'),
                          child: Text(
                            'Already have a wallet? Sign in',
                            style: GoogleFonts.manrope(
                              fontWeight: FontWeight.w700,
                              color: AppColors.forest,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TermsTile extends StatelessWidget {
  const _TermsTile({
    required this.accepted,
    required this.onChanged,
    required this.onRead,
  });

  final bool accepted;
  final ValueChanged<bool> onChanged;
  final VoidCallback onRead;

  @override
  Widget build(BuildContext context) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 240),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: accepted ? AppColors.mintSoft : AppColors.infoSoft,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: accepted
              ? AppColors.leaf.withValues(alpha: 0.3)
              : AppColors.info.withValues(alpha: 0.2),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Checkbox(
            value: accepted,
            activeColor: AppColors.forest,
            onChanged: (value) => onChanged(value ?? false),
          ),
          Expanded(
            child: GestureDetector(
              onTap: onRead,
              child: Padding(
                padding: const EdgeInsets.only(top: 10),
                child: RichText(
                  text: TextSpan(
                    style: GoogleFonts.manrope(
                      color: AppColors.ink,
                      height: 1.45,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                    ),
                    children: [
                      const TextSpan(
                        text: 'I have read and accept the ',
                      ),
                      TextSpan(
                        text: 'Terms & Conditions',
                        style: GoogleFonts.manrope(
                          color: AppColors.forest,
                          fontWeight: FontWeight.w800,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                      const TextSpan(
                        text: ' and the privacy policy for my health data.',
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
