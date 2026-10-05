import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

class ResultsHubScreen extends ConsumerWidget {
  const ResultsHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final labs = ref
        .watch(walletProvider)
        .records
        .where((item) => item.kind == RecordKind.lab)
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: Row(
                  children: [
                    IconButton(
                      onPressed: () => context.canPop()
                          ? context.pop()
                          : context.go('/wallet'),
                      icon: const Icon(Icons.arrow_back_rounded),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Test results',
                            style: GoogleFonts.fraunces(
                              fontSize: 26,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            'Laboratory reports from your care network',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              if (labs.isEmpty)
                SambaCard(
                  child: Text(
                    'No lab results yet. When a laboratory posts a result with your consent, it shows here.',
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
                              labs[i].title,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15.5,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${DateFormat('d MMM yyyy').format(labs[i].date)} · ${labs[i].facility}',
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              labs[i].summary,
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
