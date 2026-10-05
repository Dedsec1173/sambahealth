import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/locale_controller.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

const _bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const _sexOptions = [
  ('female', 'Female'),
  ('male', 'Male'),
  ('other', 'Other'),
  ('unspecified', 'Prefer not to say'),
];

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final patient = ref.watch(patientProvider);
    final wallet = ref.watch(walletProvider);
    final locale = ref.watch(localeControllerProvider);
    final birth = DateFormat('d MMMM yyyy').format(patient.birthDate);
    final platformLabel = kIsWeb ? l10n.platformWeb : l10n.platformMobile;
    final sexLabel = switch (patient.sex) {
      'female' => l10n.sexFemale,
      'male' => l10n.sexMale,
      'other' => l10n.sexOther,
      _ => l10n.sexUnspecified,
    };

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
                  child: Column(
                    children: [
                      _Line(
                        label: 'Username',
                        value: patient.username.isEmpty
                            ? 'Not set'
                            : patient.username,
                      ),
                      _Line(
                        label: 'Email',
                        value:
                            patient.email.isEmpty ? 'Not set' : patient.email,
                      ),
                      _Line(label: 'Phone', value: patient.phone),
                      _Line(label: 'Birth date', value: birth),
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
                        label: 'Emergency phone (login codes)',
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
                          onPressed: () =>
                              ref.read(localeControllerProvider.notifier).toggle(),
                          child: Text(
                            locale.languageCode == 'fr'
                                ? l10n.switchToEnglish
                                : l10n.switchToFrench,
                          ),
                        ),
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      _InfoTile(
                        icon: Icons.security_rounded,
                        tint: AppColors.infoSoft,
                        color: AppColors.info,
                        title: l10n.privacy,
                        subtitle: l10n.privacySubtitle,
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
                  onPressed: () {
                    ref.read(sessionProvider.notifier).signOut();
                    context.go('/login');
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
                'Connect mobile and web',
                style: GoogleFonts.fraunces(
                  fontSize: 22,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Phone and browser must use the same Railway URL. Example: https://ehealth-production-4d58.up.railway.app',
                style: GoogleFonts.manrope(
                  color: AppColors.muted,
                  height: 1.45,
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: controller,
                keyboardType: TextInputType.url,
                decoration: const InputDecoration(
                  labelText: 'API base URL',
                  hintText: 'https://ehealth-production-4d58.up.railway.app',
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () {
                        final base = Uri.base;
                        final host = base.hasPort && base.port != 80 && base.port != 443
                            ? '${base.scheme}://${base.host}:${base.port}'
                            : '${base.scheme}://${base.host}';
                        Navigator.pop(context, host);
                      },
                      child: const Text('Use this site'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton(
                      onPressed: () => Navigator.pop(
                        context,
                        'https://ehealth-production-4d58.up.railway.app',
                      ),
                      child: const Text('Railway live'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: () => Navigator.pop(context, controller.text.trim()),
                child: const Text('Save and sync'),
              ),
            ],
          ),
        );
      },
    );
    controller.dispose();
    if (saved == null || saved.isEmpty || !context.mounted) return;
    await ref.read(walletProvider.notifier).setApiBaseUrl(saved);
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('API set to $saved')),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.label, required this.value, this.last = false});

  final String label;
  final String value;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 12),
      child: Row(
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
            child: Text(
              value,
              style: GoogleFonts.manrope(
                fontWeight: FontWeight.w800,
                fontSize: 14.5,
                color: AppColors.ink,
              ),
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
    this.onTap,
    this.last = false,
  });

  final IconData icon;
  final Color tint;
  final Color color;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: EdgeInsets.fromLTRB(4, 14, 4, last ? 14 : 14),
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
            if (onTap != null)
              const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
          ],
        ),
      ),
    );
  }
}
