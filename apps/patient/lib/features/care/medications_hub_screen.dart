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

class MedicationsHubScreen extends ConsumerStatefulWidget {
  const MedicationsHubScreen({super.key});

  @override
  ConsumerState<MedicationsHubScreen> createState() =>
      _MedicationsHubScreenState();
}

class _MedicationsHubScreenState extends ConsumerState<MedicationsHubScreen> {
  String? _busyId;
  String? _message;

  @override
  void initState() {
    super.initState();
    Future<void>.microtask(() async {
      try {
        await ref.read(walletProvider.notifier).refreshFromApi();
      } catch (_) {
        // Keep cached prescriptions if the network call fails.
      }
    });
  }

  Future<void> _requestRefill(HealthEvent med) async {
    final l10n = context.l10n;
    setState(() {
      _busyId = med.id;
      _message = null;
    });
    try {
      await ref.read(walletProvider.notifier).requestRefill(
            recordId: med.id,
            note: 'Patient refill request from Samba Health',
          );
      if (!mounted) return;
      setState(() {
        _busyId = null;
        _message = l10n.refillRequestedFor(med.title);
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busyId = null;
        _message = l10n.friendlyError(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final locale = Localizations.localeOf(context).toString();
    final wallet = ref.watch(walletProvider);
    final meds = wallet.records
        .where((item) => item.kind == RecordKind.prescription)
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    final refills = wallet.refillRequests;

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.menuMedsTitle,
                  subtitle: l10n.hubMedsSubtitle,
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/wallet'),
                ),
              ),
              if (_message != null) ...[
                const SizedBox(height: 10),
                SambaCard(
                  child: Text(
                    _message!,
                    style: GoogleFonts.manrope(fontWeight: FontWeight.w700),
                  ),
                ),
              ],
              const SizedBox(height: 14),
              if (refills.isNotEmpty) ...[
                FadeSlideIn(
                  order: 1,
                  child: SectionLabel(l10n.refillRequests),
                ),
                const SizedBox(height: 8),
                for (final item in refills.take(5))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: SambaCard(
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${item.medication} · ${item.status}',
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          Text(
                            DateFormat.MMMd(locale).format(item.requestedAt),
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                const SizedBox(height: 10),
              ],
              FadeSlideIn(
                order: 2,
                child: SectionLabel(l10n.activeMedicines),
              ),
              const SizedBox(height: 10),
              if (meds.isEmpty)
                SambaCard(
                  child: Text(
                    l10n.medsEmpty,
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (var i = 0; i < meds.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 3 + i,
                      child: SambaCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              meds[i].title,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15.5,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              meds[i].subtitle,
                              style: GoogleFonts.manrope(color: AppColors.muted),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '${meds[i].facility} · ${DateFormat.yMMMd(locale).format(meds[i].date)}',
                              style: GoogleFonts.manrope(
                                fontSize: 12.5,
                                color: AppColors.muted,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: () =>
                                        context.push('/records/${meds[i].id}'),
                                    child: Text(l10n.details),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: FilledButton(
                                    onPressed: _busyId == meds[i].id
                                        ? null
                                        : () => _requestRefill(meds[i]),
                                    child: Text(
                                      _busyId == meds[i].id
                                          ? l10n.sendingProposal
                                          : l10n.requestRefill,
                                    ),
                                  ),
                                ),
                              ],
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
