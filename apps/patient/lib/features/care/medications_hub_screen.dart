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
import 'pharmacy_picker_screen.dart';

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

  bool _hasPendingRefill(HealthEvent med) => ref
      .read(walletProvider)
      .refillRequests
      .any((item) => item.recordId == med.id && item.isPending);

  Future<void> _withdrawRefill(RefillRequest item) async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(fr ? 'Retirer la demande ?' : 'Withdraw this request?'),
        content: Text(
          fr
              ? 'La pharmacie ne recevra plus cette demande de renouvellement pour ${item.medication}.'
              : 'The pharmacy will no longer receive this refill request for ${item.medication}.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(fr ? 'Garder' : 'Keep it'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(fr ? 'Retirer la demande' : 'Withdraw request'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() {
      _busyId = item.id;
      _message = null;
    });
    try {
      await ref.read(walletProvider.notifier).withdrawRefill(item.id);
      if (!mounted) return;
      setState(() {
        _busyId = null;
        _message = fr
            ? 'Demande de renouvellement retirée.'
            : 'Refill request withdrawn.';
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busyId = null;
        _message = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _requestRefill(HealthEvent med) async {
    final l10n = context.l10n;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    // A pending request is shown on the card before the patient picks a
    // pharmacy; never walk through the picker for a refill that is blocked.
    if (_hasPendingRefill(med)) {
      setState(() {
        _message = fr
            ? 'Une demande de renouvellement est déjà en attente pour ${med.title}.'
            : 'A refill request for ${med.title} is already pending.';
      });
      return;
    }
    // Step 1: pick a pharmacy near the patient that has the medicine.
    final choice = await Navigator.of(context).push<PharmacyChoice>(
      MaterialPageRoute(
        builder: (_) => PharmacyPickerScreen(medication: med.title),
      ),
    );
    if (choice == null || !mounted) return;
    final pharmacy = choice.pharmacy;
    setState(() {
      _busyId = med.id;
      _message = null;
    });
    try {
      await ref.read(walletProvider.notifier).requestRefill(
            recordId: med.id,
            note: 'Patient refill request from Samba Health',
            pharmacyId: pharmacy?.id,
            delivery: choice.delivery,
          );
      if (!mounted) return;
      setState(() {
        _busyId = null;
        _message = pharmacy == null
            ? l10n.refillRequestedFor(med.title)
            : (fr
                  ? 'Demande de renouvellement de ${med.title} envoyée à ${pharmacy.name}.'
                  : 'Renewal request for ${med.title} sent to ${pharmacy.name}.');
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
        .where((item) =>
            item.kind == RecordKind.prescription &&
            (item.meta['status'] ?? '').toString().toLowerCase() != 'stopped' &&
            (item.meta['status'] ?? '').toString().toLowerCase() != 'removed')
        .toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    final refills = wallet.refillRequests;
    final fr = Localizations.localeOf(context).languageCode == 'fr';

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
              SambaCard(
                padding: const EdgeInsets.all(14),
                onTap: () => context.push('/reminders'),
                child: Row(
                  children: [
                    const Icon(Icons.alarm_rounded, color: AppColors.forest),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        fr
                            ? 'Rappels de prise et de suivi'
                            : 'Medicine and follow-up reminders',
                        style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                      ),
                    ),
                    const Icon(Icons.chevron_right_rounded),
                  ],
                ),
              ),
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
                              [
                                item.medication,
                                _refillStatus(item.status, fr),
                                if (item.pharmacyName.isNotEmpty)
                                  item.pharmacyName,
                              ].join(' · '),
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          Text(
                            DateFormat.MMMd(
                              locale,
                            ).format(doualaDisplay(item.requestedAt)),
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontSize: 12,
                            ),
                          ),
                          if (item.isPending) ...[
                            const SizedBox(width: 4),
                            IconButton(
                              tooltip: fr
                                  ? 'Retirer la demande'
                                  : 'Withdraw request',
                              onPressed: _busyId == item.id
                                  ? null
                                  : () => _withdrawRefill(item),
                              icon: const Icon(
                                Icons.close_rounded,
                                color: AppColors.danger,
                              ),
                            ),
                          ],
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
                              '${meds[i].facility} · ${DateFormat.yMMMd(locale).format(doualaDisplay(meds[i].date))}',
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
                                const SizedBox(width: 6),
                                IconButton(
                                  tooltip: fr ? 'Rappel' : 'Reminder',
                                  onPressed: () => context.push(
                                    Uri(
                                      path: '/reminders',
                                      queryParameters: {
                                        'text': fr
                                            ? 'Prendre ${meds[i].title}'
                                            : 'Take ${meds[i].title}',
                                      },
                                    ).toString(),
                                  ),
                                  icon: const Icon(Icons.alarm_add_rounded),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: FilledButton(
                                    onPressed:
                                        _busyId == meds[i].id ||
                                            _hasPendingRefill(meds[i])
                                        ? null
                                        : () => _requestRefill(meds[i]),
                                    child: Text(
                                      _busyId == meds[i].id
                                          ? l10n.sendingProposal
                                          : _hasPendingRefill(meds[i])
                                          ? (fr
                                                ? 'Renouvellement en attente'
                                                : 'Refill pending')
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

String _refillStatus(String status, bool fr) {
  switch (status) {
    case 'pending':
      return fr ? 'en attente' : 'pending';
    case 'approved':
      return fr ? 'approuvé' : 'approved';
    case 'cancelled':
      return fr ? 'retirée' : 'withdrawn';
    case 'declined':
    case 'rejected':
      return fr ? 'refusé' : 'declined';
    case 'fulfilled':
      return fr ? 'servie' : 'fulfilled';
    default:
      return status;
  }
}
