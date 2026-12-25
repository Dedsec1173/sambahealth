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

class RecordsScreen extends ConsumerStatefulWidget {
  const RecordsScreen({super.key});

  @override
  ConsumerState<RecordsScreen> createState() => _RecordsScreenState();
}

class _RecordsScreenState extends ConsumerState<RecordsScreen> {
  RecordKind? _filter;

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final events = ref.watch(eventsProvider);
    final visible = _filter == null
        ? events
        : events.where((event) => event.kind == _filter).toList();

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            color: AppColors.forest,
            backgroundColor: AppColors.cream,
            onRefresh: () => ref.read(walletProvider.notifier).refreshFromApi(),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 110),
              children: [
                FadeSlideIn(
                  child: ScreenTitle(
                    title: fr
                        ? 'Dossier longitudinal'
                        : 'Longitudinal record',
                    subtitle: fr
                        ? 'Chaque visite, ordonnance, analyse et vaccin sur une seule frise.'
                        : 'Every visit, prescription, lab and vaccine in one timeline.',
                  ),
                ),
                const SizedBox(height: 18),
                FadeSlideIn(
                  order: 1,
                  child: SizedBox(
                    height: 40,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: [
                        _Filter(
                          label: fr ? 'Tout' : 'All',
                          icon: Icons.apps_rounded,
                          color: AppColors.forest,
                          selected: _filter == null,
                          onTap: () => setState(() => _filter = null),
                        ),
                        for (final kind in RecordKind.values)
                          _Filter(
                            label: RecordStyle.label(kind, context),
                            icon: RecordStyle.icon(kind),
                            color: RecordStyle.color(kind),
                            selected: _filter == kind,
                            onTap: () => setState(() => _filter = kind),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                if (visible.isEmpty)
                  FadeSlideIn(
                    order: 2,
                    child: SambaCard(
                      padding: const EdgeInsets.symmetric(vertical: 40),
                      child: Column(
                        children: [
                          const IconTile(
                            icon: Icons.inbox_rounded,
                            tint: AppColors.mintSoft,
                            color: AppColors.forest,
                            size: 52,
                          ),
                          const SizedBox(height: 14),
                          Text(
                            fr
                                ? 'Aucune entrée dans ce filtre pour l\'instant.'
                                : 'No entries in this filter yet.',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  for (var i = 0; i < visible.length; i++)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: FadeSlideIn(
                        order: 2 + i,
                        child: _RecordTile(
                          event: visible[i],
                          onTap: () => context.push('/records/${visible[i].id}'),
                        ),
                      ),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Filter extends StatelessWidget {
  const _Filter({
    required this.label,
    required this.icon,
    required this.color,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final Color color;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Pressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          decoration: BoxDecoration(
            color: selected ? color : AppColors.cream,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: selected ? color : AppColors.line,
            ),
            boxShadow: selected ? AppColors.softShadow : null,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                icon,
                size: 16,
                color: selected ? Colors.white : color,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: GoogleFonts.manrope(
                  color: selected ? Colors.white : AppColors.ink,
                  fontWeight: FontWeight.w700,
                  fontSize: 13,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RecordTile extends StatelessWidget {
  const _RecordTile({required this.event, required this.onTap});

  final HealthEvent event;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final date = DateFormat(
      'd MMM yyyy',
      fr ? 'fr' : 'en',
    ).format(doualaDisplay(event.date));
    final color = RecordStyle.color(event.kind);

    return SambaCard(
      onTap: onTap,
      accent: color,
      padding: const EdgeInsets.fromLTRB(22, 14, 14, 14),
      child: Row(
        children: [
          IconTile(
            icon: RecordStyle.icon(event.kind),
            tint: RecordStyle.tint(event.kind),
            color: color,
            size: 46,
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.l10n.recordTitle(event.title),
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  '$date  •  ${event.facility}',
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
        ],
      ),
    );
  }
}
