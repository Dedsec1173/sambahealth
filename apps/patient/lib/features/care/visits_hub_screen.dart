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
import '../../data/models/models.dart';

class VisitsHubScreen extends ConsumerWidget {
  const VisitsHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final locale = Localizations.localeOf(context).toString();
    final wallet = ref.watch(walletProvider);
    final visits = wallet.records
        .where((item) => item.kind == RecordKind.visit)
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    final slot = wallet.appointment;
    final scheduled = slot.id != 'none' &&
        !slot.reason.toLowerCase().contains('no appointment');

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.hubVisits,
                  subtitle: l10n.hubVisitsSubtitle,
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/wallet'),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 1,
                child: SambaCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.upcomingAppointment,
                        style: GoogleFonts.fraunces(
                          fontSize: 20,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 10),
                      if (!scheduled)
                        Text(
                          l10n.noVisitScheduled,
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        )
                      else ...[
                        Text(
                          DateFormat.yMMMEd(locale).add_Hm().format(slot.when),
                          style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${slot.clinician} · ${slot.facility}',
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        ),
                        const SizedBox(height: 4),
                        Text(slot.reason, style: GoogleFonts.manrope()),
                      ],
                      const SizedBox(height: 14),
                      FilledButton.icon(
                        onPressed: () => context.push('/wallet/book'),
                        icon: const Icon(Icons.event_available_rounded),
                        label: Text(
                          scheduled ? l10n.bookAnotherVisit : l10n.scheduleAVisit,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              FadeSlideIn(
                order: 2,
                child: SectionLabel(l10n.pastVisits),
              ),
              const SizedBox(height: 10),
              if (visits.isEmpty)
                SambaCard(
                  child: Text(
                    l10n.pastVisitsEmpty,
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (var i = 0; i < visits.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 3 + i,
                      child: SambaCard(
                        onTap: () => context.push('/records/${visits[i].id}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              visits[i].title,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${DateFormat.yMMMd(locale).format(visits[i].date)} · ${visits[i].facility}',
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              visits[i].summary,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.manrope(height: 1.4),
                            ),
                          ],
                        ),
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
