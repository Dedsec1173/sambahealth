import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

class CareMenuScreen extends StatelessWidget {
  const CareMenuScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final items = [
      _MenuItem(
        icon: Icons.event_available_rounded,
        title: l10n.menuVisitsTitle,
        subtitle: l10n.menuVisitsSubtitle,
        route: '/visits',
        tint: AppColors.mintSoft,
        color: AppColors.forest,
      ),
      _MenuItem(
        icon: Icons.medication_rounded,
        title: l10n.menuMedsTitle,
        subtitle: l10n.menuMedsSubtitle,
        route: '/medications',
        tint: AppColors.infoSoft,
        color: AppColors.info,
      ),
      _MenuItem(
        icon: Icons.biotech_rounded,
        title: l10n.menuResultsTitle,
        subtitle: l10n.menuResultsSubtitle,
        route: '/results',
        tint: AppColors.claySoft,
        color: AppColors.clay,
      ),
      _MenuItem(
        icon: Icons.science_rounded,
        title: fr ? 'Laboratoires' : 'Laboratories',
        subtitle: fr
            ? 'Examens prescrits, labos proches, prise de rendez-vous'
            : 'Ordered tests, nearby labs, book a sample visit',
        route: '/labs',
        tint: AppColors.mintSoft,
        color: AppColors.leaf,
      ),
      _MenuItem(
        icon: Icons.alarm_rounded,
        title: fr ? 'Rappels' : 'Reminders',
        subtitle: fr
            ? 'Médicaments, examens et rendez-vous'
            : 'Medicines, tests and visits',
        route: '/reminders',
        tint: AppColors.infoSoft,
        color: AppColors.info,
      ),
      _MenuItem(
        icon: Icons.groups_2_rounded,
        title: l10n.menuCareTeamTitle,
        subtitle: l10n.menuCareTeamSubtitle,
        route: '/care-team',
        tint: AppColors.mintSoft,
        color: AppColors.forestDeep,
      ),
      _MenuItem(
        icon: Icons.local_hospital_rounded,
        title: l10n.menuFindCareTitle,
        subtitle: l10n.menuFindCareSubtitle,
        route: '/find-care',
        tint: AppColors.goldSoft,
        color: AppColors.goldDeep,
      ),
      _MenuItem(
        icon: Icons.account_balance_wallet_rounded,
        title: l10n.menuBillingTitle,
        subtitle: l10n.menuBillingSubtitle,
        route: '/billing',
        tint: AppColors.goldSoft,
        color: AppColors.goldDeep,
      ),
      _MenuItem(
        icon: Icons.verified_user_rounded,
        title: l10n.menuShareTitle,
        subtitle: l10n.menuShareSubtitle,
        route: '/consent',
        tint: AppColors.infoSoft,
        color: AppColors.info,
      ),
      _MenuItem(
        icon: Icons.auto_awesome_rounded,
        title: l10n.menuCompanionTitle,
        subtitle: l10n.menuCompanionSubtitle,
        route: '/companion',
        tint: AppColors.mintSoft,
        color: AppColors.forest,
      ),
      _MenuItem(
        icon: Icons.person_rounded,
        title: l10n.menuProfileTitle,
        subtitle: l10n.menuProfileSubtitle,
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
                child: ScreenHeader(
                  title: l10n.careMenuTitle,
                  subtitle: l10n.careMenuSubtitle,
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/wallet'),
                ),
              ),
              const SizedBox(height: 18),
              for (var i = 0; i < items.length; i++) ...[
                FadeSlideIn(
                  order: i + 1,
                  child: SambaCard(
                    onTap: () => context.push(items[i].route),
                    padding: const EdgeInsets.all(16),
                    child: Row(
                      children: [
                        IconTile(
                          icon: items[i].icon,
                          tint: items[i].tint,
                          color: items[i].color,
                          size: 46,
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
                                  color: AppColors.ink,
                                ),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                items[i].subtitle,
                                style: GoogleFonts.manrope(
                                  color: AppColors.muted,
                                  height: 1.35,
                                  fontWeight: FontWeight.w600,
                                  fontSize: 13,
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
                if (i != items.length - 1) const SizedBox(height: 10),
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
