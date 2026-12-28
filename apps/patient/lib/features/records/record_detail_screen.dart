import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/pdf_receipt.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

/// Record ids already refreshed once because they were missing locally.
final Set<String> _refreshedFor = <String>{};

class RecordDetailScreen extends ConsumerWidget {
  const RecordDetailScreen({super.key, required this.eventId});

  final String eventId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final event =
        ref.watch(eventsProvider).where((item) => item.id == eventId).firstOrNull;

    if (event == null) {
      // A result posted a moment ago may not be on this device yet: fetch
      // the wallet once for this id before calling it missing.
      if (_refreshedFor.add(eventId)) {
        Future.microtask(
          () => ref.read(walletProvider.notifier).refreshFromApi(),
        );
      }
      final missingFr =
          Localizations.localeOf(context).languageCode == 'fr';
      return Scaffold(
        body: SambaBackground(
          child: Center(
            child: Text(
              missingFr
                  ? 'Cette entrée n\'est plus dans le portefeuille.'
                  : 'This entry is no longer in the wallet.',
              style: GoogleFonts.manrope(color: AppColors.muted),
            ),
          ),
        ),
      );
    }

    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final date = DateFormat(
      fr ? "d MMMM yyyy 'à' HH:mm" : "d MMMM yyyy 'at' HH:mm",
      fr ? 'fr' : 'en',
    ).format(doualaDisplay(event.date));
    final color = RecordStyle.color(event.kind);

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 32),
            children: [
              Row(
                children: [
                  Pressable(
                    onTap: () => context.pop(),
                    child: Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: AppColors.cream,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.line),
                      ),
                      child: const Icon(Icons.arrow_back_rounded, size: 20),
                    ),
                  ),
                  const SizedBox(width: 12),
                  KindBadge(kind: event.kind),
                ],
              ),
              const SizedBox(height: 18),
              FadeSlideIn(
                child: PatternPanel(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        context.l10n.recordTitle(event.title),
                        style: GoogleFonts.fraunces(
                          color: Colors.white,
                          fontSize: 25,
                          fontWeight: FontWeight.w600,
                          height: 1.15,
                          letterSpacing: -0.4,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        context.l10n.recordSubtitle(event.subtitle),
                        style: GoogleFonts.manrope(
                          color: AppColors.mint,
                          fontSize: 14.5,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 14),
                      Row(
                        children: [
                          const Icon(
                            Icons.event_rounded,
                            size: 15,
                            color: AppColors.gold,
                          ),
                          const SizedBox(width: 7),
                          Expanded(
                            child: Text(
                              date,
                              style: GoogleFonts.manrope(
                                color: Colors.white,
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(order: 1, child: IntegrityChip(hash: event.hash)),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 2,
                child: SambaCard(
                  accent: color,
                  padding: const EdgeInsets.fromLTRB(24, 18, 18, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(
                            Icons.person_rounded,
                            size: 16,
                            color: AppColors.muted,
                          ),
                          const SizedBox(width: 7),
                          Expanded(
                            child: Text(
                              '${event.actor}  •  ${event.facility}',
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      Text(
                        event.kind == RecordKind.lab ||
                                event.kind == RecordKind.radiology
                            ? context.l10n.resultText(event.summary)
                            : event.summary,
                        style: GoogleFonts.manrope(height: 1.6, fontSize: 15.5),
                      ),
                    ],
                  ),
                ),
              ),
              if (event.details.isNotEmpty) ...[
                const SizedBox(height: 20),
                FadeSlideIn(
                  order: 3,
                  child: SectionLabel(
                    Localizations.localeOf(context).languageCode == 'fr'
                        ? 'Détails'
                        : 'Details',
                  ),
                ),
                const SizedBox(height: 10),
                FadeSlideIn(
                  order: 4,
                  child: SambaCard(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 18,
                      vertical: 6,
                    ),
                    child: Column(
                      children: [
                        for (final entry in event.details.entries)
                          _DetailRow(
                            label: context.l10n.detailLabel(entry.key),
                            value: context.l10n.detailValue(entry.value),
                            fr: Localizations.localeOf(context).languageCode ==
                                'fr',
                          ),
                      ],
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 24),
              FadeSlideIn(
                order: 5,
                child: FilledButton.icon(
                  onPressed: () {
                    final prompt = _buildExplainPrompt(event, fr);
                    context.go('/companion', extra: prompt);
                  },
                  icon: const Icon(Icons.auto_awesome_rounded, size: 20),
                  label: Text(
                    fr
                        ? 'Demander à l\'assistant de m\'expliquer'
                        : 'Ask the companion to explain',
                  ),
                ),
              ),
              if (kPdfSupported) ...[
                const SizedBox(height: 10),
                FadeSlideIn(
                  order: 6,
                  child: OutlinedButton.icon(
                    onPressed: () => shareRecordPdf(event, fr: fr),
                    icon: const Icon(Icons.picture_as_pdf_rounded, size: 20),
                    label: Text(
                      fr
                          ? 'Télécharger le reçu PDF'
                          : 'Download PDF receipt',
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

String _buildExplainPrompt(HealthEvent event, bool fr) {
  final kindLabel = switch (event.kind) {
    RecordKind.visit => fr ? 'consultation' : 'visit',
    RecordKind.prescription => fr ? 'ordonnance' : 'prescription',
    RecordKind.lab => fr ? 'résultat de laboratoire' : 'lab result',
    RecordKind.radiology => fr ? 'examen d\'imagerie' : 'radiology exam',
    RecordKind.vaccine => fr ? 'vaccin' : 'vaccine',
  };

  final buf = StringBuffer();
  if (fr) {
    buf.writeln('Explique-moi cette $kindLabel en détail :');
  } else {
    buf.writeln('Explain this $kindLabel to me in detail:');
  }
  buf.writeln('${fr ? "Titre" : "Title"}: ${event.title}');
  if (event.actor.isNotEmpty) {
    buf.writeln('${fr ? "Praticien" : "Clinician"}: ${event.actor}');
  }
  if (event.facility.isNotEmpty) {
    buf.writeln('${fr ? "Établissement" : "Facility"}: ${event.facility}');
  }
  if (event.summary.isNotEmpty) {
    buf.writeln('${fr ? "Résumé" : "Summary"}: ${event.summary}');
  }
  if (event.details.isNotEmpty) {
    buf.writeln(fr ? 'Résultats :' : 'Results:');
    for (final entry in event.details.entries) {
      buf.writeln('- ${entry.key}: ${entry.value}');
    }
  }
  return buf.toString().trimRight();
}

/// One line of a record. A lab value such as "10.9 g/dL (ref 13–17) [low]"
/// wraps instead of being cut off, and its flag becomes a coloured label.
class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value, required this.fr});

  final String label;
  final String value;
  final bool fr;

  static final _flag = RegExp(r'\s*\[(low|high|normal|abnormal)\]\s*$', caseSensitive: false);

  @override
  Widget build(BuildContext context) {
    final match = _flag.firstMatch(value);
    final flag = match?.group(1)?.toLowerCase();
    final text = match == null ? value : value.substring(0, match.start);
    final (String name, Color color, Color background) = switch (flag) {
      'low' => (fr ? 'Bas' : 'Low', AppColors.clay, AppColors.goldSoft),
      'high' => (fr ? 'Élevé' : 'High', AppColors.danger, AppColors.dangerSoft),
      'abnormal' => (fr ? 'Anormal' : 'Abnormal', AppColors.danger, AppColors.dangerSoft),
      _ => (fr ? 'Normal' : 'Normal', AppColors.forest, AppColors.cream),
    };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            flex: 2,
            child: Text(
              label,
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            flex: 3,
            child: Wrap(
              alignment: WrapAlignment.end,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 6,
              runSpacing: 4,
              children: [
                Text(
                  text,
                  textAlign: TextAlign.end,
                  style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                ),
                if (flag != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: background,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: color.withValues(alpha: 0.4)),
                    ),
                    child: Text(
                      name,
                      style: GoogleFonts.manrope(
                        color: color,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
