import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/location.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import 'terms_sheet.dart';
import 'verify_sheet.dart';

const _bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];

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
  final _city = TextEditingController();
  final _allergies = TextEditingController();
  final _conditions = TextEditingController();
  final _emergencyName = TextEditingController();
  final _emergencyPhone = TextEditingController();
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  DateTime? _birthDate;
  String _bloodType = 'Unknown';
  String _sex = 'unspecified';
  var _accepted = false;
  var _busy = false;
  var _locating = false;
  String? _error;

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
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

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
      helpText: _fr ? 'Date de naissance' : 'Date of birth',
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
    final fr = _fr;

    if (name.length < 3) {
      setState(
        () => _error = fr
            ? 'Saisissez votre nom complet.'
            : 'Enter your full name.',
      );
      return;
    }
    if (!RegExp(r'^[a-z0-9._-]{3,32}$').hasMatch(username)) {
      setState(
        () => _error = fr
            ? 'Choisissez un nom d\'utilisateur de 3 à 32 lettres, chiffres, points ou tirets bas.'
            : 'Choose a username with 3 to 32 letters, numbers, dots or underscores.',
      );
      return;
    }
    if (email.isEmpty || !email.contains('@')) {
      setState(
        () => _error = fr
            ? 'Saisissez une adresse e-mail valide.'
            : 'Enter a valid email address.',
      );
      return;
    }
    if (phone.length < 9) {
      setState(
        () => _error = fr
            ? 'Saisissez un numéro de téléphone valide.'
            : 'Enter a valid phone number.',
      );
      return;
    }
    if (birth == null) {
      setState(
        () => _error = fr
            ? 'Sélectionnez votre date de naissance.'
            : 'Select your date of birth.',
      );
      return;
    }
    if (city.length < 2) {
      setState(
        () => _error = fr ? 'Saisissez votre ville.' : 'Enter your city.',
      );
      return;
    }
    if (_bloodType.isEmpty) {
      setState(
        () => _error = fr
            ? 'Sélectionnez votre groupe sanguin.'
            : 'Select your blood group.',
      );
      return;
    }
    if (emergencyName.length < 2) {
      setState(
        () => _error = fr
            ? 'Ajoutez le nom d\'un contact d\'urgence.'
            : 'Add an emergency contact name.',
      );
      return;
    }
    if (emergencyPhone.length < 9) {
      setState(
        () => _error = fr
            ? 'Ajoutez un numéro de téléphone d\'urgence.'
            : 'Add an emergency phone number.',
      );
      return;
    }
    if (pin.length != 6) {
      setState(
        () => _error = fr
            ? 'Choisissez un PIN à 6 chiffres.'
            : 'Choose a 6-digit PIN.',
      );
      return;
    }
    if (pin != confirm) {
      setState(
        () => _error = fr
            ? 'Les codes PIN ne correspondent pas.'
            : 'PIN codes do not match.',
      );
      return;
    }
    if (!_accepted) {
      setState(
        () => _error = fr
            ? 'Acceptez les conditions générales pour continuer.'
            : 'Accept the terms and conditions to continue.',
      );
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

  List<(String, String)> get _sexOptions => [
        ('female', _fr ? 'Femme' : 'Female'),
        ('male', _fr ? 'Homme' : 'Male'),
        ('other', _fr ? 'Autre' : 'Other'),
        ('unspecified', _fr ? 'Je préfère ne pas dire' : 'Prefer not to say'),
      ];

  @override
  Widget build(BuildContext context) {
    final fr = _fr;
    final birthLabel = _birthDate == null
        ? (fr ? 'Sélectionner la date de naissance' : 'Select date of birth')
        : DateFormat(
            'd MMMM yyyy',
            fr ? 'fr' : 'en',
          ).format(_birthDate!);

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
                            fr ? 'Créer votre portefeuille' : 'Create your wallet',
                            style: GoogleFonts.fraunces(
                              fontSize: 22,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                              letterSpacing: -0.3,
                            ),
                          ),
                          Text(
                            fr
                                ? 'Profil clinique complet pour l\'hôpital'
                                : 'Complete clinical profile for hospital use',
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
                          fr
                              ? 'Les médecins ont besoin d\'une identité et de bases cliniques exactes avant de vous soigner en sécurité.'
                              : 'Doctors need accurate identity and clinical basics before they can treat you safely.',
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
                        fr ? 'Identité' : 'Identity',
                        style: GoogleFonts.fraunces(
                          fontSize: 24,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        fr
                            ? 'Qui vous êtes, pour que les cliniques associent le bon portefeuille.'
                            : 'Who you are, so clinics can match the right wallet.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 20),
                      TextField(
                        controller: _name,
                        textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(
                          labelText: fr ? 'Nom complet' : 'Full name',
                          prefixIcon: const Icon(Icons.person_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _username,
                        textCapitalization: TextCapitalization.none,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.username],
                        decoration: InputDecoration(
                          labelText: fr ? 'Nom d\'utilisateur' : 'Username',
                          hintText: fr
                              ? 'lettres, chiffres, points'
                              : 'letters, numbers, dots',
                          prefixIcon: const Icon(Icons.alternate_email_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        autofillHints: const [AutofillHints.email],
                        decoration: InputDecoration(
                          labelText: fr ? 'E-mail' : 'Email',
                          prefixIcon: const Icon(Icons.mail_outline_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        decoration: InputDecoration(
                          labelText: fr ? 'Téléphone' : 'Phone',
                          hintText: '6XX XXX XXX',
                          prefixText: '+237  ',
                          prefixIcon: const Icon(Icons.smartphone_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      InkWell(
                        onTap: _pickBirthDate,
                        borderRadius: BorderRadius.circular(16),
                        child: InputDecorator(
                          decoration: InputDecoration(
                            labelText: fr
                                ? 'Date de naissance'
                                : 'Date of birth',
                            prefixIcon: const Icon(Icons.cake_rounded),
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
                        decoration: InputDecoration(
                          labelText: fr ? 'Sexe' : 'Sex',
                          prefixIcon: const Icon(Icons.wc_rounded),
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
                        decoration: InputDecoration(
                          labelText: fr ? 'Ville' : 'City',
                          prefixIcon: const Icon(Icons.location_city_rounded),
                          suffixIcon: _locating
                              ? const Padding(
                                  padding: EdgeInsets.all(12),
                                  child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                                )
                              : IconButton(
                                  tooltip: fr ? 'Utiliser ma position' : 'Use my location',
                                  onPressed: _busy ? null : _detectCity,
                                  icon: const Icon(Icons.my_location_rounded, color: AppColors.forest),
                                ),
                        ),
                      ),
                      const SizedBox(height: 26),
                      Text(
                        fr ? 'Bases cliniques' : 'Clinical basics',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        fr
                            ? 'Partagées avec les soignants autorisés après votre accord.'
                            : 'Shared with authorised clinicians after you grant access.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 16),
                      DropdownButtonFormField<String>(
                        initialValue: _bloodType,
                        decoration: InputDecoration(
                          labelText: fr ? 'Groupe sanguin' : 'Blood group',
                          prefixIcon: const Icon(Icons.water_drop_rounded),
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
                        decoration: InputDecoration(
                          labelText: fr
                              ? 'Allergies connues'
                              : 'Known allergies',
                          hintText: fr
                              ? 'Pénicilline, arachides…'
                              : 'Penicillin, peanuts…',
                          prefixIcon: const Icon(Icons.warning_amber_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _conditions,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          labelText: fr
                              ? 'Maladies chroniques'
                              : 'Chronic conditions',
                          hintText: fr
                              ? 'Hypertension, asthme…'
                              : 'Hypertension, asthma…',
                          prefixIcon: const Icon(Icons.monitor_heart_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        fr ? 'Contact d\'urgence' : 'Emergency contact',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        fr
                            ? 'Les codes de connexion et de récupération sont envoyés à votre e-mail et à votre téléphone, pas à ce contact d\'urgence.'
                            : 'Login and recovery codes go to your email and phone, not to this emergency contact.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 16),
                      TextField(
                        controller: _emergencyName,
                        textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(
                          labelText: fr
                              ? 'Nom du contact d\'urgence'
                              : 'Emergency contact name',
                          prefixIcon: const Icon(Icons.contact_emergency_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _emergencyPhone,
                        keyboardType: TextInputType.phone,
                        decoration: InputDecoration(
                          labelText: fr
                              ? 'Téléphone du contact d\'urgence'
                              : 'Emergency contact phone',
                          prefixText: '+237  ',
                          prefixIcon: const Icon(Icons.call_rounded),
                        ),
                      ),
                      const SizedBox(height: 26),
                      Text(
                        fr ? 'Sécurité' : 'Security',
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        fr
                            ? 'Votre PIN ouvre ce portefeuille sur téléphone et sur le web. Utilisez Mot de passe oublié à la connexion si vous le perdez.'
                            : 'Your PIN unlocks this wallet on phone and web. Use Forgot password on sign-in if you lose it.',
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
                        decoration: InputDecoration(
                          labelText: fr
                              ? 'Créer un PIN à 6 chiffres'
                              : 'Create 6-digit PIN',
                          counterText: '',
                          prefixIcon: const Icon(Icons.lock_rounded),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _confirm,
                        obscureText: true,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: InputDecoration(
                          labelText: fr ? 'Confirmer le PIN' : 'Confirm PIN',
                          counterText: '',
                          prefixIcon: const Icon(Icons.verified_user_rounded),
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
                            _busy
                                ? (fr ? 'Création du portefeuille…' : 'Creating wallet…')
                                : (fr ? 'Créer le portefeuille' : 'Create wallet'),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Center(
                        child: TextButton(
                          onPressed: () => context.go('/login'),
                          child: Text(
                            fr
                                ? 'Vous avez déjà un portefeuille ? Se connecter'
                                : 'Already have a wallet? Sign in',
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
    final fr = Localizations.localeOf(context).languageCode == 'fr';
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
                      TextSpan(
                        text: fr
                            ? 'J\'ai lu et j\'accepte les '
                            : 'I have read and accept the ',
                      ),
                      TextSpan(
                        text: fr
                            ? 'Conditions générales'
                            : 'Terms & Conditions',
                        style: GoogleFonts.manrope(
                          color: AppColors.forest,
                          fontWeight: FontWeight.w800,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                      TextSpan(
                        text: fr
                            ? ' et la politique de confidentialité de mes données de santé.'
                            : ' and the privacy policy for my health data.',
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
