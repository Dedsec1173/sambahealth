import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

/// The patient-facing privacy policy ("politique de confidentialité").
///
/// Every statement here is written against what the API actually does today:
/// consent-scoped access, the AI provider boundary, Atlas storage, and the audit
/// trail. When the backend behaviour changes, this copy must change with it.
class PrivacyPolicyScreen extends StatelessWidget {
  const PrivacyPolicyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final sections = <(String, String)>[
      (l10n.privacyWhoTitle, l10n.privacyWhoBody),
      (l10n.privacyCollectTitle, l10n.privacyCollectBody),
      (l10n.privacyWhyTitle, l10n.privacyWhyBody),
      (l10n.privacyWhoSeesTitle, l10n.privacyWhoSeesBody),
      (l10n.privacyAiTitle, l10n.privacyAiBody),
      (l10n.privacyStoreTitle, l10n.privacyStoreBody),
      (l10n.privacyRetentionTitle, l10n.privacyRetentionBody),
      (l10n.privacyRightsTitle, l10n.privacyRightsBody),
      (l10n.privacySecurityTitle, l10n.privacySecurityBody),
      (l10n.privacyMessagesTitle, l10n.privacyMessagesBody),
      (l10n.privacyChildrenTitle, l10n.privacyChildrenBody),
      (l10n.privacyChangesTitle, l10n.privacyChangesBody),
      (l10n.privacyContactTitle, l10n.privacyContactBody),
    ];

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 40),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.privacyPolicyTitle,
                  subtitle: l10n.privacyUpdated,
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/profile'),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                child: SambaCard(
                  accent: AppColors.mint,
                  child: Text(
                    l10n.privacyPolicyIntro,
                    style: GoogleFonts.manrope(
                      color: AppColors.ink,
                      height: 1.55,
                      fontSize: 14.5,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              for (final (index, section) in sections.indexed) ...[
                FadeSlideIn(
                  order: index + 1,
                  child: _PolicySection(
                    title: section.$1,
                    body: section.$2,
                  ),
                ),
                const SizedBox(height: 12),
              ],
              const SizedBox(height: 4),
              FilledButton.tonal(
                onPressed: () => context.canPop()
                    ? context.pop()
                    : context.go('/profile'),
                child: Text(l10n.privacyClose),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PolicySection extends StatelessWidget {
  const _PolicySection({required this.title, required this.body});

  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return SambaCard(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: GoogleFonts.fraunces(
              fontSize: 19,
              fontWeight: FontWeight.w600,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            body,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              height: 1.55,
              fontSize: 14,
            ),
          ),
        ],
      ),
    );
  }
}
