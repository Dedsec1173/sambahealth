import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/care_network_api.dart';
import '../../data/models/care_network.dart';
import '../../data/models/models.dart';

/// Upcoming laboratory visits booked by the patient or the companion.
class LabVisitsSection extends ConsumerStatefulWidget {
  const LabVisitsSection({super.key});

  @override
  ConsumerState<LabVisitsSection> createState() => _LabVisitsSectionState();
}

class _LabVisitsSectionState extends ConsumerState<LabVisitsSection> {
  List<LabBooking> _bookings = const [];
  var _loading = true;
  var _busyId = '';
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final list = await api.labBookings();
      if (!mounted) return;
      setState(() {
        _bookings = list;
        _loading = false;
        _error = null;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
      });
    }
  }

  Future<void> _cancel(LabBooking booking) async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(fr ? 'Annuler ce prélèvement ?' : 'Cancel this lab visit?'),
        content: Text(
          fr
              ? "Le laboratoire ${booking.labName} sera prévenu de l'annulation."
              : '${booking.labName} will be told about the cancellation.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(fr ? 'Garder' : 'Keep it'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(fr ? 'Annuler le prélèvement' : 'Cancel lab visit'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() {
      _busyId = booking.id;
      _error = null;
    });
    try {
      final api = ref.read(walletProvider.notifier).apiForCompanion;
      await api.cancelLabBooking(booking.id);
      if (!mounted) return;
      setState(() {
        _busyId = '';
      });
      await _load();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busyId = '';
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  String _statusLabel(String status, bool fr) {
    switch (status) {
      case 'requested':
        return fr ? 'Demandé' : 'Requested';
      case 'confirmed':
        return fr ? 'Confirmé' : 'Confirmed';
      case 'sample_received':
        return fr ? 'Prélèvement reçu' : 'Sample received';
      case 'result_ready':
        return fr ? 'Résultat prêt' : 'Result ready';
      case 'cancelled':
        return fr ? 'Annulé' : 'Cancelled';
      default:
        return status;
    }
  }

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final locale = Localizations.localeOf(context).toString();
    final active = _bookings
        .where((item) => item.status != 'cancelled')
        .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: SectionLabel(fr ? 'Mes prélèvements' : 'My lab visits'),
            ),
            IconButton(
              tooltip: fr ? 'Actualiser' : 'Refresh',
              onPressed: _loading ? null : _load,
              icon: const Icon(Icons.refresh_rounded, size: 20),
            ),
          ],
        ),
        const SizedBox(height: 8),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              _error!,
              style: GoogleFonts.manrope(color: AppColors.danger),
            ),
          ),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 16),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (active.isEmpty)
          SambaCard(
            child: Text(
              fr
                  ? "Aucun prélèvement réservé. Réservez un laboratoire depuis l'assistant ou vos résultats."
                  : 'No lab visit booked yet. Book a laboratory from the assistant or your results.',
              style: GoogleFonts.manrope(color: AppColors.muted),
            ),
          )
        else
          for (final booking in active)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: SambaCard(
                onTap: () => context.push('/labs'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(
                          Icons.science_rounded,
                          color: AppColors.forest,
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            booking.labName,
                            style: GoogleFonts.manrope(
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.mint,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            _statusLabel(booking.status, fr),
                            style: GoogleFonts.manrope(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.forest,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (booking.when != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          DateFormat.yMMMEd(locale)
                              .add_Hm()
                              .format(doualaDisplay(booking.when!)),
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    if (booking.exams.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          booking.exams.map((exam) => exam.label(fr)).join(', '),
                          style: GoogleFonts.manrope(
                            fontSize: 13,
                            color: AppColors.muted,
                          ),
                        ),
                      ),
                    if (booking.labAddress.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          '${booking.labAddress}${booking.labPhone.isNotEmpty ? ' · ${booking.labPhone}' : ''}',
                          style: GoogleFonts.manrope(
                            fontSize: 12.5,
                            color: AppColors.muted,
                          ),
                        ),
                      ),
                    if (booking.canCancel)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: OutlinedButton.icon(
                            onPressed: _busyId == booking.id
                                ? null
                                : () => _cancel(booking),
                            icon: const Icon(Icons.event_busy_rounded, size: 18),
                            label: Text(
                              fr ? 'Annuler le prélèvement' : 'Cancel lab visit',
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
      ],
    );
  }
}
