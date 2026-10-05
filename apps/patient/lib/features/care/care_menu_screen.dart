import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

class CareMenuScreen extends StatelessWidget {
  const CareMenuScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final items = [
      _MenuItem(
        icon: Icons.event_available_rounded,
        title: 'Visits and schedule',
        subtitle: 'Upcoming appointments and past visits',
        route: '/visits',
        tint: AppColors.mintSoft,
        color: AppColors.forest,
      ),
      _MenuItem(
        icon: Icons.medication_rounded,
        title: 'Medications',
        subtitle: 'Active medicines and refill requests',
        route: '/medications',
        tint: AppColors.infoSoft,
        color: AppColors.info,
      ),
      _MenuItem(
        icon: Icons.biotech_rounded,
        title: 'Test results',
        subtitle: 'Labs and reports in one place',
        route: '/results',
        tint: AppColors.claySoft,
        color: AppColors.clay,
      ),
      _MenuItem(
        icon: Icons.groups_rounded,
        title: 'Care team',
        subtitle: 'Doctors linked to your wallet',
        route: '/care-team',
        tint: AppColors.mintSoft,
        color: AppColors.forest,
      ),
      _MenuItem(
        icon: Icons.travel_explore_rounded,
        title: 'Find care',
        subtitle: 'Clinics, urgent care, pharmacy and labs',
        route: '/find-care',
        tint: AppColors.gold.withValues(alpha: 0.2),
        color: AppColors.gold,
      ),
      _MenuItem(
        icon: Icons.payments_rounded,
        title: 'Billing and payments',
        subtitle: 'Statements, balances and pay a bill',
        route: '/billing',
        tint: AppColors.gold.withValues(alpha: 0.2),
        color: AppColors.gold,
      ),
      _MenuItem(
        icon: Icons.verified_user_rounded,
        title: 'Share access',
        subtitle: 'Consent codes for clinic, pharmacy and lab',
        route: '/consent',
        tint: AppColors.infoSoft,
        color: AppColors.info,
      ),
      _MenuItem(
        icon: Icons.auto_awesome_rounded,
        title: 'Health companion',
        subtitle: 'Plain-language explanations of your record',
        route: '/companion',
        tint: AppColors.mintSoft,
        color: AppColors.forest,
      ),
      _MenuItem(
        icon: Icons.person_rounded,
        title: 'Profile',
        subtitle: 'Identity, language and privacy',
        route: '/profile',
        tint: AppColors.claySoft,
        color: AppColors.clay,
      ),
    ];

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Your care',
                      style: GoogleFonts.fraunces(
                        fontSize: 28,
                        fontWeight: FontWeight.w600,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'A myWellSpan-style menu for Samba Health: visits, medicines, results, care team and find care.',
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        height: 1.45,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              for (var i = 0; i < items.length; i++) ...[
                FadeSlideIn(
                  order: i + 1,
                  child: SambaCard(
                    onTap: () {
                      final route = items[i].route;
                      if (route == '/companion') {
                        context.push(route);
                      } else if (route == '/consent' || route == '/profile') {
                        context.go(route);
                      } else {
                        context.push(route);
                      }
                    },
                    padding: const EdgeInsets.fromLTRB(16, 14, 14, 14),
                    child: Row(
                      children: [
                        IconTile(
                          icon: items[i].icon,
                          tint: items[i].tint,
                          color: items[i].color,
                          size: 44,
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                items[i].title,
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 15.5,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                items[i].subtitle,
                                style: GoogleFonts.manrope(
                                  color: AppColors.muted,
                                  fontSize: 13,
                                  height: 1.35,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const Icon(
                          Icons.chevron_right_rounded,
                          color: AppColors.muted,
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _MenuItem {
  const _MenuItem({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.route,
    required this.tint,
    required this.color,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String route;
  final Color tint;
  final Color color;
}
