import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/samba_api.dart';
import '../../data/models/models.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final patient = ref.watch(patientProvider);
    final wallet = ref.watch(walletProvider);
    final birth = DateFormat('d MMMM yyyy').format(patient.birthDate);
    final platformLabel = kIsWeb ? 'Web' : 'Mobile';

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
                      const PatientAvatar(size: 68),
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
                      _Line(label: 'Phone', value: patient.phone),
                      _Line(label: 'Birth date', value: birth),
                      _Line(
                        label: 'Sex',
                        value: switch (patient.sex) {
                          'female' => 'Female',
                          'male' => 'Male',
                          'other' => 'Other',
                          _ => 'Prefer not to say',
                        },
                      ),
                      _Line(label: 'City', value: patient.city),
                      _Line(
                        label: 'Blood group',
                        value: patient.bloodType,
                        certification: patient.isCertified('bloodType')
                            ? patient.certificationFor('bloodType')
                            : null,
                        needsCertification: true,
                      ),
                      _Line(
                        label: 'Height',
                        value: patient.heightCm == null
                            ? 'Not set'
                            : '${patient.heightCm == patient.heightCm!.roundToDouble() ? patient.heightCm!.round() : patient.heightCm} cm',
                        certification: patient.isCertified('heightCm')
                            ? patient.certificationFor('heightCm')
                            : null,
                        needsCertification: true,
                      ),
                      _Line(
                        label: 'Weight',
                        value: patient.weightKg == null
                            ? 'Not set'
                            : '${patient.weightKg == patient.weightKg!.roundToDouble() ? patient.weightKg!.round() : patient.weightKg} kg',
                        certification: patient.isCertified('weightKg')
                            ? patient.certificationFor('weightKg')
                            : null,
                        needsCertification: true,
                      ),
                      _Line(
                        label: 'Allergies',
                        value: patient.allergies.isEmpty
                            ? 'None listed'
                            : patient.allergies.join(', '),
                      ),
                      _Line(
                        label: 'Conditions',
                        value: patient.conditions.isEmpty
                            ? 'None listed'
                            : patient.conditions.join(', '),
                      ),
                      _Line(
                        label: 'Emergency contact',
                        value: patient.emergencyContactName.isEmpty
                            ? 'Not set'
                            : patient.emergencyContactName,
                      ),
                      _Line(
                        label: 'Emergency phone',
                        value: patient.emergencyContactPhone.isEmpty
                            ? 'Not set'
                            : patient.emergencyContactPhone,
                        last: true,
                      ),
                    ],
                  ),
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
                        title: 'Client',
                        subtitle: '$platformLabel patient wallet, synced through the shared Samba API.',
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      const _InfoTile(
                        icon: Icons.translate_rounded,
                        tint: AppColors.mintSoft,
                        color: AppColors.forest,
                        title: 'Language',
                        subtitle: 'English',
                      ),
                      const Divider(height: 1, color: AppColors.line),
                      const _InfoTile(
                        icon: Icons.security_rounded,
                        tint: AppColors.infoSoft,
                        color: AppColors.info,
                        title: 'Privacy',
                        subtitle:
                            'GDPR-compatible architecture, off-chain data, integrity hashes.',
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
                        title: wallet.apiReachable ? 'API connected' : 'API unreachable',
                        subtitle: wallet.apiBaseUrl,
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              tooltip: 'Retry connection',
                              onPressed: () =>
                                  ref.read(walletProvider.notifier).probeApi(),
                              icon: const Icon(Icons.refresh_rounded, size: 18),
                            ),
                            IconButton(
                              tooltip: 'Edit API URL',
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
                  accent: AppColors.clay,
                  padding: const EdgeInsets.fromLTRB(22, 16, 16, 16),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.info_rounded,
                        color: AppColors.clay,
                        size: 20,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Build v0.2.0. Mobile and web share one Railway backend.',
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
                  label: const Text('Sign out'),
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
                  prefixIcon: Icon(Icons.link_rounded),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ActionChip(
                    label: const Text('Use this site'),
                    onPressed: () => controller.text = defaultApiBaseUrl(),
                  ),
                  ActionChip(
                    label: const Text('Railway live'),
                    onPressed: () {
                      controller.text =
                          'https://ehealth-production-4d58.up.railway.app';
                    },
                  ),
                ],
              ),
              const SizedBox(height: 18),
              FilledButton.icon(
                onPressed: () => Navigator.of(context).pop(controller.text.trim()),
                icon: const Icon(Icons.cloud_sync_rounded, size: 20),
                label: const Text('Save and sync'),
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
                          ? 'Certified by ${certification!.clinicianName}'
                          : 'Awaiting doctor certification',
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
  });

  final IconData icon;
  final Color tint;
  final Color color;
  final String title;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          IconTile(icon: icon, tint: tint, color: color, size: 40),
          const SizedBox(width: 13),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 14.5,
                    color: AppColors.ink,
                  ),
                ),
                if (subtitle != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    subtitle!,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      height: 1.4,
                      fontSize: 13,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}
