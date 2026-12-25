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
import 'lab_visits_section.dart';

class VisitsHubScreen extends ConsumerWidget {
  const VisitsHubScreen({super.key});

  Future<void> _cancel(
    BuildContext context,
    WidgetRef ref,
    AppointmentSlot slot,
  ) async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(fr ? 'Annuler le rendez-vous ?' : 'Cancel this appointment?'),
        content: Text(
          fr
              ? 'Le médecin sera prévenu que vous annulez ce rendez-vous.'
              : 'Your doctor will be told that you cancelled this visit.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(fr ? 'Garder' : 'Keep it'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(fr ? 'Annuler le rendez-vous' : 'Cancel appointment'),
          ),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await ref.read(walletProvider.notifier).cancelAppointment(slot.id);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            fr ? 'Rendez-vous annulé.' : 'Appointment cancelled.',
          ),
        ),
      );
    } catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.l10n.friendlyError(error))),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final locale = Localizations.localeOf(context).toString();
    final wallet = ref.watch(walletProvider);
    final visits = wallet.records
        .where((item) => item.kind == RecordKind.visit)
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    final slot = wallet.appointment;
    final scheduled = appointmentIsUpcoming(slot);
    final declined = !scheduled && appointmentIsDeclined(slot);
    final negotiating = scheduled && slot.isNegotiating;
    final pendingSend = scheduled && slot.status.toLowerCase() == 'pending';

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
                      if (!scheduled && !declined)
                        Text(
                          l10n.noVisitScheduled,
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        )
                      else ...[
                        if (declined) ...[
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.dangerSoft,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.event_busy_rounded,
                                  size: 14,
                                  color: AppColors.danger,
                                ),
                                const SizedBox(width: 5),
                                Text(
                                  l10n.appointmentDeclined,
                                  style: GoogleFonts.manrope(
                                    color: AppColors.danger,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                        ],
                        if (negotiating || pendingSend) ...[
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.goldSoft,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.hourglass_top_rounded,
                                  size: 14,
                                  color: AppColors.goldDeep,
                                ),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    negotiating
                                        ? (fr
                                              ? 'En attente de confirmation par le médecin'
                                              : 'Waiting for the doctor to confirm')
                                        : (fr
                                              ? 'En attente d’envoi'
                                              : 'Waiting to send'),
                                    style: GoogleFonts.manrope(
                                      color: AppColors.goldDeep,
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12.5,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                        ],
                        Text(
                          DateFormat.yMMMEd(
                            locale,
                          ).add_Hm().format(doualaDisplay(slot.when)),
                          style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          [
                            slot.clinician,
                            l10n.facilityLabel(slot.facility),
                          ].where((part) => part.trim().isNotEmpty).join(' · '),
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        ),
                        const SizedBox(height: 4),
                        Text(slot.reason, style: GoogleFonts.manrope()),
                        if (declined && slot.declineReason.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Text(
                            l10n.declineReasonLine(slot.declineReason),
                            style: GoogleFonts.manrope(
                              color: AppColors.danger,
                              fontWeight: FontWeight.w700,
                              fontSize: 13,
                            ),
                          ),
                        ],
                        if (negotiating) ...[
                          const SizedBox(height: 4),
                          Text(
                            fr
                                ? 'Horaire préféré en attente d’accord dans Messages.'
                                : 'Preferred time awaiting agreement in Messages.',
                            style: GoogleFonts.manrope(
                              color: AppColors.forest,
                              fontWeight: FontWeight.w700,
                              fontSize: 13,
                            ),
                          ),
                        ],
                      ],
                      const SizedBox(height: 14),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          FilledButton.icon(
                            onPressed: () => context.push('/wallet/book'),
                            icon: const Icon(Icons.event_available_rounded),
                            label: Text(
                              scheduled || declined
                                  ? l10n.bookAnotherVisit
                                  : l10n.scheduleAVisit,
                            ),
                          ),
                          if (scheduled)
                            OutlinedButton.icon(
                              onPressed: () => _cancel(context, ref, slot),
                              icon: const Icon(Icons.event_busy_rounded),
                              label: Text(
                                fr ? 'Annuler le rendez-vous' : 'Cancel appointment',
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              const LabVisitsSection(),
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
                              l10n.recordTitle(visits[i].title),
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${DateFormat.yMMMd(locale).format(doualaDisplay(visits[i].date))} · ${visits[i].facility}',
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
