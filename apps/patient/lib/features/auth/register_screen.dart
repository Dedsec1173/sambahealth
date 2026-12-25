import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import 'terms_sheet.dart';
import 'verify_sheet.dart';

const _bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const _sexOptions = [
  ('female', 'Female'),
  ('male', 'Male'),
  ('other', 'Other'),
  ('unspecified', 'Prefer not to say'),
];

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _name = TextEditingController();
  final _username = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _city = TextEditingController(text: 'Douala');
  final _allergies = TextEditingController();
  final _conditions = TextEditingController();
  final _emergencyName = TextEditingController();
  final _emergencyPhone = TextEditingController();
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  DateTime? _birthDate;
  String _bloodType = 'O+';
  String _sex = 'unspecified';
  var _accepted = false;
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _username.dispose();
    _email.dispose();
    _phone.dispose();
    _city.dispose();
    _allergies.dispose();
    _conditions.dispose();
    _emergencyName.dispose();
    _emergencyPhone.dispose();
    _pin.dispose();
    _confirm.dispose();
    super.dispose();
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
      helpText: 'Date of birth',
    );
    if (picked != null && mounted) {
      setState(() => _birthDate = picked);
    }
  }

  Future<void> _openTerms() async {
    final accepted = await showTermsSheet(context);
    if (accepted == true && mounted) {
      setState(() => _accepted = true);
    }
  }

  Future<void> _register() async {
    final name = _name.text.trim();
    final username = _username.text.trim().toLowerCase();
    final email = _email.text.trim();
    final phone = _phone.text.trim();
    final city = _city.text.trim();
    final pin = _pin.text.trim();
    final confirm = _confirm.text.trim();
    final birth = _birthDate;
    final emergencyName = _emergencyName.text.trim();
    final emergencyPhone = _emergencyPhone.text.trim();

    if (name.length < 3) {
      setState(() => _error = 'Enter your full name.');
      return;
    }
    if (!RegExp(r'^[a-z0-9._-]{3,32}$').hasMatch(username)) {
      setState(
        () => _error =
            'Choose a username with 3 to 32 letters, numbers, dots or underscores.',
      );
      return;
    }
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Enter a valid email address.');
      return;
    }
    if (phone.length < 9) {
      setState(() => _error = 'Enter a valid phone number.');
      return;
    }
    if (birth == null) {
      setState(() => _error = 'Select your date of birth.');
      return;
    }
    if (city.length < 2) {
      setState(() => _error = 'Enter your city.');
      return;
    }
    if (_bloodType.isEmpty) {
      setState(() => _error = 'Select your blood group.');
      return;
    }
    if (emergencyName.length < 2) {
      setState(() => _error = 'Add an emergency contact name.');
      return;
    }
    if (emergencyPhone.length < 9) {
      setState(
        () => _error =
            'Add an emergency phone number. Login codes are sent there.',
      );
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
            username: username,
            email: email,
            phone: phone,
            pin: pin,
            city: city,
            birthDate: birth,
            bloodType: _bloodType,
            sex: _sex,
            allergies: _splitList(_allergies.text),
            conditions: _splitList(_conditions.text),
            emergencyContactName: emergencyName,
            emergencyContactPhone: emergencyPhone,
          );
      if (!mounted) return;
      final verification = ref.read(walletProvider).verification;
      if (verification.required &&
          !verification.emailVerified &&
          !verification.phoneVerified) {
        final verified = await showVerificationSheet(
          context,
          ref,
          channel: 'email',
        );
        if (!mounted) return;
        final after = ref.read(walletProvider).verification;
        final stillUnverified = after.required &&
            !after.emailVerified &&
            !after.phoneVerified;
        if (!verified || stillUnverified) {
          // Never enter the wallet with an unverified account: PIN sign-in
          // would be blocked later. Sign out and explain on the login screen.
          ref.read(sessionProvider.notifier).signOut();
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.l10n.verifyRequiredNote)),
          );
          context.go('/login');
          return;
        }
      }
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
    final birthLabel = _birthDate == null
        ? 'Select date of birth'
        : DateFormat('d MMMM yyyy').format(_birthDate!);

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
                            'Complete clinical profile for hospital use',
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
                          'Doctors need accurate identity and clinical basics before they can treat you safely.',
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
                        'Identity',
                        style: GoogleFonts.fraunces(
                          fontSize: 24,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Who you are, so clinics can match the right wallet.',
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
                        controller: _username,
                        textCapitalization: TextCapitalization.none,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.username],
                        decoration: const InputDecoration(
                          labelText: 'Username',
                          hintText: 'letters, numbers, dots',
                          prefixIcon: Icon(Icons.alternate_email_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        autofillHints: const [AutofillHints.email],
                        decoration: const InputDecoration(
                          labelText: 'Email',
                          prefixIcon: Icon(Icons.mail_outline_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(
                          labelText: 'Phone',
                          hintText: '6XX XXX XXX',
                          prefixText: '+237  ',
                          prefixIcon: Icon(Icons.smartphone_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      InkWell(
                        onTap: _pickBirthDate,
                        borderRadius: BorderRadius.circular(16),
                        child: InputDecorator(
                          decoration: const InputDecoration(
                            labelText: 'Date of birth',
                            prefixIcon: Icon(Icons.cake_rounded),
                          ),
                          child: Text(
                            birthLabel,
                            style: GoogleFonts.manrope(
                              color: _birthDate == null
                                  ? AppColors.muted
                                  : AppColors.ink,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        initialValue: _sex,
                        decoration: const InputDecoration(
                          labelText: 'Sex',
                          prefixIcon: Icon(Icons.wc_rounded),
                        ),
                        items: [
                          for (final option in _sexOptions)
                            DropdownMenuItem(
                              value: option.$1,
                              child: Text(option.$2),
                            ),
                        ],
                        onChanged: (value) {
                          if (value != null) setState(() => _sex = value);
                        },
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _city,
                        textCapitalization: TextCapitalization.words,
                        decoration: const InputDecoration(
                          labelText: 'City',
                          prefixIcon: Icon(Icons.location_city_rounded),
                        ),
                      ),
                      const SizedBox(height: 26),
                      Text(
                        'Clinical basics',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Shared with authorised clinicians after you grant access.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 16),
                      DropdownButtonFormField<String>(
                        initialValue: _bloodType,
                        decoration: const InputDecoration(
                          labelText: 'Blood group',
                          prefixIcon: Icon(Icons.water_drop_rounded),
                        ),
                        items: [
                          for (final group in _bloodGroups)
                            DropdownMenuItem(value: group, child: Text(group)),
                        ],
                        onChanged: (value) {
                          if (value != null) {
                            setState(() => _bloodType = value);
                          }
                        },
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _allergies,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          labelText: 'Known allergies',
                          hintText: 'Penicillin, peanuts…',
                          prefixIcon: Icon(Icons.warning_amber_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _conditions,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          labelText: 'Chronic conditions',
                          hintText: 'Hypertension, asthma…',
                          prefixIcon: Icon(Icons.monitor_heart_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Emergency contact',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Login and recovery codes are sent to this emergency number.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 16),
                      TextField(
                        controller: _emergencyName,
                        textCapitalization: TextCapitalization.words,
                        decoration: const InputDecoration(
                          labelText: 'Emergency contact name',
                          prefixIcon: Icon(Icons.contact_emergency_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _emergencyPhone,
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(
                          labelText: 'Emergency phone for login codes',
                          prefixText: '+237  ',
                          prefixIcon: Icon(Icons.call_rounded),
                        ),
                      ),
                      const SizedBox(height: 26),
                      Text(
                        'Security',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Your PIN unlocks this wallet on phone and web. Use Forgot password on sign-in if you lose it.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 16),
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
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _busy ? null : _register,
                          icon: _busy
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.health_and_safety_rounded, size: 20),
                          label: Text(
                            _busy ? 'Creating wallet…' : 'Create wallet',
                          ),
                        ),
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
