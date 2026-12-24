import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:uuid/uuid.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/location.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/map_view.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/care_network_api.dart';
import '../../data/models/care_network.dart';

/// One laboratory: address, hours, exams and prices, and the collection slots
/// the patient can book (like booking a doctor's visit).
class LabDetailScreen extends ConsumerStatefulWidget {
  const LabDetailScreen({
    super.key,
    required this.labId,
    this.examCodes = const [],
    this.orderId,
  });

  final String labId;
  final List<String> examCodes;
  final String? orderId;

  @override
  ConsumerState<LabDetailScreen> createState() => _LabDetailScreenState();
}

class _LabDetailScreenState extends ConsumerState<LabDetailScreen> {
  final _note = TextEditingController();
  final _idempotencyKey = const Uuid().v4();
  LabPlace? _lab;
  final Set<String> _selected = {};
  late final List<DateTime> _days;
  int _dayIndex = 0;
  List<String> _slots = const [];
  String? _slot;
  var _loading = true;
  var _loadingSlots = false;
  var _booking = false;
  String? _error;

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  @override
  void initState() {
    super.initState();
    // Seven Douala calendar days starting today.
    final today = toDoualaTime(DateTime.now());
    _days = [
      for (var i = 0; i < 7; i++)
        DateTime.utc(today.year, today.month, today.day).add(Duration(days: i)),
    ];
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String _ymd(DateTime day) =>
      '${day.year.toString().padLeft(4, '0')}-${day.month.toString().padLeft(2, '0')}-${day.day.toString().padLeft(2, '0')}';

  Future<void> _load() async {
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final position = LocationService.cached;
      final lab = await api.labDetail(
        widget.labId,
        lat: position?.lat,
        lng: position?.lng,
      );
      if (!mounted) return;
      final offered = lab.exams.map((exam) => exam.code).toSet();
      setState(() {
        _lab = lab;
        _selected
          ..clear()
          ..addAll(widget.examCodes.where(offered.contains));
        _loading = false;
      });
      if (lab.bookable) await _loadSlots();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _loadSlots() async {
    setState(() {
      _loadingSlots = true;
      _slot = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final slots = await api.labSlots(widget.labId, _ymd(_days[_dayIndex]));
      if (!mounted) return;
      setState(() {
        _slots = slots;
        _loadingSlots = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _slots = const [];
        _loadingSlots = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _book() async {
    final slot = _slot;
    if (slot == null || _selected.isEmpty || _booking) return;
    setState(() {
      _booking = true;
      _error = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final booking = await api.bookLab(
        labId: widget.labId,
        when: slot,
        exams: _selected.toList(),
        labOrderId: widget.orderId,
        note: _note.text,
        idempotencyKey: _idempotencyKey,
      );
      if (!mounted) return;
      final fr = _fr;
      final when = DateFormat(
        'EEE d MMM · HH:mm',
        fr ? 'fr' : 'en',
      ).format(toDoualaTime(booking.when ?? DateTime.parse(slot)));
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            fr
                ? 'Demande envoyée à ${booking.labName} pour $when. Le laboratoire va confirmer.'
                : 'Request sent to ${booking.labName} for $when. The lab will confirm.',
          ),
        ),
      );
      if (context.canPop()) {
        context.pop(true);
      } else {
        context.go('/labs');
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _booking = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = _fr;
    final lab = _lab;
    final total = lab == null
        ? 0
        : lab.exams
              .where((exam) => _selected.contains(exam.code))
              .fold<int>(0, (sum, exam) => sum + (exam.price ?? 0));
    final fasting =
        lab != null &&
        lab.exams.any((exam) => _selected.contains(exam.code) && exam.fasting);

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: lab?.name ?? (fr ? 'Laboratoire' : 'Laboratory'),
                  subtitle: lab == null
                      ? null
                      : [
                          lab.address,
                          lab.city,
                          if (lab.distanceKm != null)
                            formatDistance(lab.distanceKm),
                        ].where((part) => part.isNotEmpty).join(' · '),
                  onBack: () =>
                      context.canPop() ? context.pop() : context.go('/labs'),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                ErrorBanner(message: _error!, hint: l10n.errorBannerHint),
              ],
              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 32),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (lab != null) ...[
                const SizedBox(height: 14),
                SambaCard(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _InfoRow(
                        icon: Icons.schedule_rounded,
                        text: lab.hoursLabel.isEmpty
                            ? (fr
                                  ? 'Horaires non publiés'
                                  : 'Hours not published')
                            : lab.hoursLabel,
                      ),
                      if (lab.phone.isNotEmpty)
                        _InfoRow(icon: Icons.call_outlined, text: lab.phone),
                      if (lab.homeCollection)
                        _InfoRow(
                          icon: Icons.home_outlined,
                          text: fr
                              ? 'Prélèvement à domicile possible'
                              : 'Home sample collection available',
                        ),
                      if (!lab.bookable)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            fr
                                ? 'Ce laboratoire ne prend pas encore de rendez-vous sur Samba Health : appelez-le ou passez directement.'
                                : 'This laboratory does not take bookings on Samba Health yet: call it or walk in.',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (lab.lat != null && lab.lng != null) ...[
                  const SizedBox(height: 12),
                  SambaCard(
                    padding: const EdgeInsets.all(10),
                    child: SambaMapView(
                      markers: [
                        SambaMapMarker(
                          id: lab.id,
                          lat: lab.lat!,
                          lng: lab.lng!,
                          label: lab.name,
                        ),
                      ],
                      height: 170,
                      emptyLabel: fr ? 'Carte indisponible' : 'Map unavailable',
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                SectionLabel(fr ? 'Examens et tarifs' : 'Tests and prices'),
                const SizedBox(height: 8),
                SambaCard(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Column(
                    children: [
                      for (final exam in lab.exams)
                        CheckboxListTile(
                          value: _selected.contains(exam.code),
                          onChanged: lab.bookable
                              ? (value) => setState(() {
                                  if (value == true) {
                                    _selected.add(exam.code);
                                  } else {
                                    _selected.remove(exam.code);
                                  }
                                })
                              : null,
                          title: Text(
                            exam.label(fr),
                            style: GoogleFonts.manrope(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          subtitle: Text(
                            [
                              if (exam.price != null) formatFcfa(exam.price),
                              if (exam.turnaroundHours != null)
                                fr
                                    ? 'résultat en ${exam.turnaroundHours} h'
                                    : 'result in ${exam.turnaroundHours} h',
                              if (exam.fasting) fr ? 'à jeun' : 'fasting',
                            ].join(' · '),
                          ),
                        ),
                    ],
                  ),
                ),
                if (lab.bookable) ...[
                  const SizedBox(height: 16),
                  SectionLabel(fr ? 'Choisir un créneau' : 'Pick a time'),
                  const SizedBox(height: 8),
                  SizedBox(
                    height: 44,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: _days.length,
                      separatorBuilder: (context, index) =>
                          const SizedBox(width: 8),
                      itemBuilder: (context, index) {
                        final day = _days[index];
                        return ChoiceChip(
                          label: Text(
                            DateFormat('EEE d', fr ? 'fr' : 'en').format(day),
                          ),
                          selected: _dayIndex == index,
                          onSelected: (_) {
                            setState(() => _dayIndex = index);
                            _loadSlots();
                          },
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_loadingSlots)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 12),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (_slots.isEmpty)
                    Text(
                      fr
                          ? 'Aucun créneau libre ce jour-là. Essayez un autre jour.'
                          : 'No free slot that day. Try another day.',
                      style: GoogleFonts.manrope(color: AppColors.muted),
                    )
                  else
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final slot in _slots)
                          ChoiceChip(
                            label: Text(
                              DateFormat(
                                'HH:mm',
                              ).format(toDoualaTime(DateTime.parse(slot))),
                            ),
                            selected: _slot == slot,
                            onSelected: (_) => setState(() => _slot = slot),
                          ),
                      ],
                    ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _note,
                    maxLength: 240,
                    decoration: InputDecoration(
                      labelText: fr
                          ? 'Note pour le laboratoire (facultatif)'
                          : 'Note for the lab (optional)',
                    ),
                  ),
                  if (fasting)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        fr
                            ? 'Venez à jeun (8 à 12 h sans manger, l\'eau est permise).'
                            : 'Come fasting (8 to 12 hours without food; water is fine).',
                        style: GoogleFonts.manrope(
                          color: AppColors.clay,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  FilledButton.icon(
                    onPressed: _slot == null || _selected.isEmpty || _booking
                        ? null
                        : _book,
                    icon: _booking
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.event_available_rounded),
                    label: Text(
                      total > 0
                          ? (fr
                                ? 'Réserver · ${formatFcfa(total)}'
                                : 'Book · ${formatFcfa(total)}')
                          : (fr
                                ? 'Réserver le prélèvement'
                                : 'Book the sample'),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    fr
                        ? 'Paiement au laboratoire. Le laboratoire confirme votre demande ; les résultats arrivent dans votre dossier et chez votre médecin.'
                        : 'Pay at the lab. The lab confirms your request; results arrive in your record and with your doctor.',
                    style: GoogleFonts.manrope(
                      fontSize: 12.5,
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        children: [
          Icon(icon, size: 18, color: AppColors.forest),
          const SizedBox(width: 8),
          Expanded(
            child: SelectableText(
              text,
              style: GoogleFonts.manrope(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
