import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/theme/app_colors.dart';

/// Current bottom-bar tab. Screens in the persistent shell listen so they can
/// reload their data when the patient returns to them.
final ValueNotifier<int> appShellBranchIndex = ValueNotifier<int>(0);

class AppShell extends StatelessWidget {
  const AppShell({super.key, required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context) {
    final index = navigationShell.currentIndex;
    final l10n = context.l10n;

    return Scaffold(
      extendBody: true,
      body: navigationShell,
      bottomNavigationBar: Padding(
        padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(28),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: AppColors.cream.withValues(alpha: 0.78),
                borderRadius: BorderRadius.circular(28),
                border: Border.all(
                  color: Colors.white.withValues(alpha: 0.55),
                ),
                boxShadow: [
                  BoxShadow(
                    color: AppColors.ink.withValues(alpha: 0.1),
                    blurRadius: 28,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              child: SafeArea(
                top: false,
                child: NavigationBar(
                  height: 70,
                  backgroundColor: Colors.transparent,
                  elevation: 0,
                  indicatorColor: AppColors.infoSoft,
                  labelBehavior:
                      NavigationDestinationLabelBehavior.alwaysShow,
                  selectedIndex: index,
                  onDestinationSelected: (next) {
                    appShellBranchIndex.value = next;
                    navigationShell.goBranch(
                      next,
                      initialLocation: next == index,
                    );
                  },
                  destinations: [
                    NavigationDestination(
                      icon: const Icon(
                        Icons.home_outlined,
                        color: AppColors.muted,
                        size: 26,
                      ),
                      selectedIcon: const Icon(
                        Icons.home_rounded,
                        color: AppColors.forest,
                        size: 26,
                      ),
                      label: l10n.navHome,
                    ),
                    NavigationDestination(
                      icon: const Icon(
                        Icons.calendar_month_outlined,
                        color: AppColors.muted,
                        size: 26,
                      ),
                      selectedIcon: const Icon(
                        Icons.calendar_month_rounded,
                        color: AppColors.forest,
                        size: 26,
                      ),
                      label: l10n.navVisits,
                    ),
                    NavigationDestination(
                      icon: const Icon(
                        Icons.chat_bubble_outline_rounded,
                        color: AppColors.muted,
                        size: 26,
                      ),
                      selectedIcon: const Icon(
                        Icons.chat_bubble_rounded,
                        color: AppColors.forest,
                        size: 26,
                      ),
                      label: l10n.navInbox,
                    ),
                    NavigationDestination(
                      icon: const Icon(
                        Icons.local_pharmacy_outlined,
                        color: AppColors.muted,
                        size: 26,
                      ),
                      selectedIcon: const Icon(
                        Icons.local_pharmacy_rounded,
                        color: AppColors.forest,
                        size: 26,
                      ),
                      label: l10n.navMeds,
                    ),
                    NavigationDestination(
                      icon: const Icon(
                        Icons.menu_rounded,
                        color: AppColors.muted,
                        size: 26,
                      ),
                      selectedIcon: const Icon(
                        Icons.menu_rounded,
                        color: AppColors.forest,
                        size: 26,
                      ),
                      label: l10n.navMenu,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
