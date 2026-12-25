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

class ResultsHubScreen extends ConsumerWidget {
  const ResultsHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final locale = Localizations.localeOf(context).toString();
    final wallet = ref.watch(walletProvider);
    final labs = wallet.records
        .where((item) => item.kind == RecordKind.lab)
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    // Report D2: a test a doctor ordered used to be invisible here, so the
    // patient could miss a follow-up entirely. Show the orders above results.
    final orders = wallet.labOrders.toList()
      ..sort((a, b) {
        final byStatus =
            (a.isOpen ? 0 : 1).compareTo(b.isOpen ? 0 : 1);
        return byStatus != 0 ? byStatus : b.createdAt.compareTo(a.createdAt);
      });

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.menuResultsTitle,
                  subtitle: l10n.hubResultsSubtitle,
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/wallet'),
                ),
              ),
              const SizedBox(height: 14),
              if (orders.isNotEmpty) ...[
                Text(
                  l10n.resultsOrdersTitle,
                  style: GoogleFonts.fraunces(
                    fontSize: 22,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  l10n.resultsOrdersSubtitle,
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontSize: 13,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: 10),
                for (var i = 0; i < orders.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 1 + i,
                      child: SambaCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    l10n.recordTitle(orders[i].test),
                                    style: GoogleFonts.manrope(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 15.5,
                                    ),
                                  ),
                                ),
                                if (orders[i].isUrgent)
                                  Container(
                                    margin: const EdgeInsets.only(left: 8),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 3,
                                    ),
                                    decoration: BoxDecoration(
                                      color: AppColors.dangerSoft,
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      l10n.labOrderUrgent,
                                      style: GoogleFonts.manrope(
                                        color: AppColors.danger,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 11.5,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${l10n.labOrderOrderedBy} ${orders[i].clinicianName}',
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                fontSize: 13,
                              ),
                            ),
                            if (orders[i].reason.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Text(
                                orders[i].reason,
                                style: GoogleFonts.manrope(height: 1.4),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Text(
                              switch (orders[i].status) {
                                'completed' => l10n.labOrderCompleted,
                                'cancelled' => l10n.labOrderCancelled,
                                _ => l10n.labOrderPending,
                              },
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 12.5,
                                color: orders[i].isOpen
                                    ? AppColors.forest
                                    : AppColors.muted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 12),
              ],
              if (labs.isEmpty)
                SambaCard(
                  child: Text(
                    l10n.resultsEmpty,
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (var i = 0; i < labs.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 1 + i,
                      child: SambaCard(
                        onTap: () => context.push('/records/${labs[i].id}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              l10n.recordTitle(labs[i].title),
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15.5,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${DateFormat.yMMMd(locale).format(doualaDisplay(labs[i].date))} · ${labs[i].facility}',
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              l10n.resultText(labs[i].summary),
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
