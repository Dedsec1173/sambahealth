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

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final patient = ref.watch(patientProvider);
    final wallet = ref.watch(walletProvider);
    final birth = DateFormat('d MMMM yyyy').format(patient.birthDate);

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
                      _Line(label: 'City', value: patient.city),
                      _Line(
                        label: 'Blood group',
                        value: patient.bloodType,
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
                        title: 'API',
                        subtitle: defaultApiBaseUrl(),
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
                          'Demo build v0.1.0. Not for the Play Store.',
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
  });

  final IconData icon;
  final Color tint;
  final Color color;
  final String title;
  final String? subtitle;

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
        ],
      ),
    );
  }
}
