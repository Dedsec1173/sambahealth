import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/theme/app_colors.dart';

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
                  indicatorColor: AppColors.mint.withValues(alpha: 0.55),
                  labelBehavior:
                      NavigationDestinationLabelBehavior.onlyShowSelected,
                  selectedIndex: index,
                  onDestinationSelected: (next) {
                    navigationShell.goBranch(
                      next,
                      initialLocation: next == index,
                    );
                  },
                  destinations: [
                    NavigationDestination(
                      icon: const Icon(Icons.account_balance_wallet_outlined),
                      selectedIcon: const Icon(
                        Icons.account_balance_wallet_rounded,
                        color: AppColors.forest,
                      ),
                      label: l10n.navWallet,
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.folder_open_rounded),
                      selectedIcon: const Icon(
                        Icons.folder_rounded,
                        color: AppColors.forest,
                      ),
                      label: l10n.navRecords,
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.chat_bubble_outline_rounded),
                      selectedIcon: const Icon(
                        Icons.chat_bubble_rounded,
                        color: AppColors.forest,
                      ),
                      label: l10n.navInbox,
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.verified_user_outlined),
                      selectedIcon: const Icon(
                        Icons.verified_user_rounded,
                        color: AppColors.forest,
                      ),
                      label: l10n.navConsent,
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.person_outline_rounded),
                      selectedIcon: const Icon(
                        Icons.person_rounded,
                        color: AppColors.forest,
                      ),
                      label: l10n.navProfile,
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
