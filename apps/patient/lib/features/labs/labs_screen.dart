import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/platform/maps.dart';
import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/location.dart';
import '../../core/platform/pdf_receipt.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/map_view.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/care_network_api.dart';
import '../../data/models/care_network.dart';

/// Status of a lab booking in the patient's language.
String labBookingStatusLabel(String status, bool fr) {
  switch (status) {
    case 'requested':
      return fr ? 'En attente de confirmation' : 'Awaiting confirmation';
    case 'confirmed':
      return fr ? 'Confirmé par le laboratoire' : 'Confirmed by the lab';
    case 'sample_received':
      return fr ? 'Prélèvement reçu' : 'Sample received';
    case 'completed':
      return fr ? 'Résultats disponibles' : 'Results ready';
    case 'declined':
      return fr ? 'Refusé par le laboratoire' : 'Declined by the lab';
    case 'cancelled':
      return fr ? 'Annulé' : 'Cancelled';
    default:
      return status;
  }
}

Color labBookingStatusColor(String status) {
  switch (status) {
    case 'confirmed':
    case 'sample_received':
      return AppColors.forest;
    case 'completed':
      return AppColors.leaf;
    case 'declined':
    case 'cancelled':
      return AppColors.danger;
    default:
      return AppColors.clay;
  }
}

/// Laboratories: the tests the doctor ordered, labs that do them sorted by
/// distance, and the patient's sample-collection bookings.
class LabsScreen extends ConsumerStatefulWidget {
  const LabsScreen({super.key, this.orderId});

  /// Open with this doctor's order selected (from a nudge or the assistant).
  final String? orderId;

  @override
  ConsumerState<LabsScreen> createState() => _LabsScreenState();
}

class _LabsScreenState extends ConsumerState<LabsScreen> {
  final _examText = TextEditingController();
  List<PatientLabOrder> _orders = const [];
  List<LabBooking> _bookings = const [];
  LabSearchResult? _result;
  PatientLabOrder? _order;
  RoughPosition? _position;
  var _loading = true;
  var _searching = false;
  var _autoLocated = false;
  var _locating = false;
  String _locationNote = '';
  List<String>? _lastCodes;
  String? _error;

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  /// Keep the list order stable across rebuilds: fewest missing exams, then
  /// distance, then name.
  List<LabPlace> _orderedLabs(List<LabPlace> labs) {
    final list = [...labs];
    list.sort((a, b) {
      final missing = a.missing.length.compareTo(b.missing.length);
      if (missing != 0) return missing;
      final da = a.distanceKm ?? double.infinity;
      final db = b.distanceKm ?? double.infinity;
      final distance = da.compareTo(db);
      if (distance != 0) return distance;
      return a.name.compareTo(b.name);
    });
    return list;
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _examText.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final orders = await api.patientLabOrders();
      final bookings = await api.labBookings();
      if (!mounted) return;
      // A result the lab just posted is in the wallet on the server but not
      // yet in this device's copy: refresh it so "View results" opens it.
      final known = ref.read(eventsProvider).map((item) => item.id).toSet();
      if (bookings.any(
        (item) =>
            item.resultRecordId != null && !known.contains(item.resultRecordId),
      )) {
        await ref.read(walletProvider.notifier).refreshFromApi();
        if (!mounted) return;
      }
      PatientLabOrder? selected;
      final wanted = widget.orderId;
      if (wanted != null && wanted.isNotEmpty) {
        for (final order in orders) {
          if (order.id == wanted) selected = order;
        }
      }
      selected ??= orders.where((order) => order.needsBooking).firstOrNull;
      setState(() {
        _orders = orders;
        // Cancelled visits leave "My lab visits" here and in the Visits hub,
        // so the two screens never disagree after a cancellation.
        _bookings = bookings
            .where((item) => item.status != 'cancelled')
            .toList();
        _order = selected;
        _loading = false;
      });
      if (selected != null) {
        await _searchForOrder(selected);
      } else {
        await _search();
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _searchForOrder(PatientLabOrder order) async {
    setState(() {
      _order = order;
      _examText.text = order.exams.map((exam) => exam.label(_fr)).join(', ');
    });
    await _search(codes: order.exams.map((exam) => exam.code).toList());
  }

  Future<void> _search({List<String>? codes}) async {
    _lastCodes = codes;
    setState(() {
      _searching = true;
      _error = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      // Ask once, on the first search, so distances come from the patient's
      // position instead of the city. A refusal shows the fallback note.
      if (_position == null) {
        _position = await LocationService.current(prompt: !_autoLocated);
        _autoLocated = true;
      }
      final typed = _examText.text.trim();
      final result = await api.searchLabs(
        exams: codes ?? (typed.isEmpty ? const [] : [typed]),
        lat: _position?.lat,
        lng: _position?.lng,
        lang: _fr ? 'fr' : 'en',
      );
      if (!mounted) return;
      setState(() {
        _result = result;
        _searching = false;
        _locationNote = _position != null
            ? ''
            : (LocationService.lastProblem.isEmpty
                  ? _locationNote
                  : locationProblemText(LocationService.lastProblem, _fr));
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _searching = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  /// Ask for the device position again (the patient tapped the button), then
  /// sort the same search by real distance.
  Future<void> _useMyLocation() async {
    setState(() {
      _locating = true;
      _locationNote = '';
    });
    final position = await LocationService.current(prompt: true);
    if (!mounted) return;
    setState(() {
      _locating = false;
      if (position != null) _position = position;
      _locationNote = position == null
          ? locationProblemText(LocationService.lastProblem, _fr)
          : '';
    });
    if (position != null) await _search(codes: _lastCodes);
  }

  Future<void> _cancel(LabBooking booking) async {
    final fr = _fr;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(fr ? 'Annuler ce prélèvement ?' : 'Cancel this lab visit?'),
        content: Text(
          fr
              ? '${booking.labName} · ${_when(booking.when)}\nLe créneau sera libéré pour un autre patient.'
              : '${booking.labName} · ${_when(booking.when)}\nThe slot will be freed for another patient.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(fr ? 'Garder' : 'Keep it'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(fr ? 'Annuler le prélèvement' : 'Cancel the visit'),
          ),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      await api.cancelLabBooking(booking.id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_fr ? 'Réservation annulée.' : 'Booking cancelled.'),
        ),
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = context.l10n.friendlyError(error));
    }
  }

  void _openLab(LabPlace lab) {
    final codes = (_result?.exams ?? const <LabExam>[])
        .map((exam) => exam.code)
        .where((code) => lab.covers.contains(code))
        .join(',');
    final params = <String, String>{
      if (codes.isNotEmpty) 'exams': codes,
      if (_order != null) 'order': _order!.id,
    };
    final uri = Uri(
      path: '/labs/lab/${Uri.encodeComponent(lab.id)}',
      queryParameters: params.isEmpty ? null : params,
    );
    context.push(uri.toString()).then((_) {
      if (mounted) _load();
    });
  }

  String _when(DateTime? value) {
    if (value == null) return '';
    return DateFormat(
      'EEE d MMM · HH:mm',
      _fr ? 'fr' : 'en',
    ).format(toDoualaTime(value));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = _fr;
    final pendingOrders = _orders.where((order) => order.isPending).toList();
    final result = _result;

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
              children: [
                FadeSlideIn(
                  child: ScreenHeader(
                    title: fr ? 'Laboratoires' : 'Laboratories',
                    subtitle: fr
                        ? 'Faites vos examens près de chez vous et recevez les résultats ici.'
                        : 'Do your tests near you and get the results here.',
                    onBack: () =>
                        context.canPop() ? context.pop() : context.go('/menu'),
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
                else ...[
                  if (pendingOrders.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    SectionLabel(
                      fr
                          ? 'Prescrits par votre médecin'
                          : 'Ordered by your doctor',
                    ),
                    const SizedBox(height: 8),
                    for (final order in pendingOrders)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: _OrderCard(
                          order: order,
                          selected: _order?.id == order.id,
                          fr: fr,
                          when: _when(order.booking?.when),
                          onFindLab: () => _searchForOrder(order),
                        ),
                      ),
                  ],
                  // The patient's own visits come first so a new booking is
                  // seen at once, above the search results.
                  if (_bookings.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    SectionLabel(fr ? 'Mes prélèvements' : 'My lab visits'),
                    const SizedBox(height: 8),
                    for (final booking in [
                      ..._bookings.where((item) => item.isActive),
                      ..._bookings.where((item) => !item.isActive),
                    ])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: LabBookingCard(
                          key: ValueKey('booking-${booking.id}'),
                          booking: booking,
                          fr: fr,
                          when: _when(booking.when),
                          onCancel: booking.canCancel
                              ? () => _cancel(booking)
                              : null,
                          onResult: booking.resultRecordId == null
                              ? null
                              : () => context.push(
                                  '/records/${Uri.encodeComponent(booking.resultRecordId!)}',
                                ),
                        ),
                      ),
                  ],
                  const SizedBox(height: 16),
                  SectionLabel(
                    fr ? 'Trouver un laboratoire' : 'Find a laboratory',
                  ),
                  const SizedBox(height: 8),
                  SambaCard(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        TextField(
                          controller: _examText,
                          textInputAction: TextInputAction.search,
                          onSubmitted: (_) {
                            setState(() => _order = null);
                            _search();
                          },
                          decoration: InputDecoration(
                            labelText: fr
                                ? 'Examens (ex. NFS, glycémie)'
                                : 'Tests (e.g. full blood count, glucose)',
                            prefixIcon: const Icon(Icons.biotech_outlined),
                            suffixIcon: IconButton(
                              tooltip: fr ? 'Rechercher' : 'Search',
                              onPressed: () {
                                setState(() => _order = null);
                                _search();
                              },
                              icon: const Icon(Icons.arrow_forward_rounded),
                            ),
                          ),
                        ),
                        if (result != null && result.exams.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              for (final exam in result.exams)
                                Chip(
                                  avatar: Icon(
                                    exam.fasting
                                        ? Icons.no_food_outlined
                                        : Icons.check_rounded,
                                    size: 16,
                                  ),
                                  label: Text(exam.label(fr)),
                                ),
                            ],
                          ),
                          if (result.exams.any((exam) => exam.fasting))
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(
                                fr
                                    ? 'À jeun : ne mangez pas pendant 8 à 12 heures avant le prélèvement (l\'eau est permise).'
                                    : 'Fasting: do not eat for 8 to 12 hours before the sample (water is fine).',
                                style: GoogleFonts.manrope(
                                  fontSize: 12.5,
                                  color: AppColors.muted,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                        ] else if (result != null &&
                            _examText.text.trim().isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Text(
                            fr
                                ? 'Examen non reconnu : voici tous les laboratoires.'
                                : 'Test not recognised: showing all laboratories.',
                            style: GoogleFonts.manrope(color: AppColors.muted),
                          ),
                        ],
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Icon(
                              result?.originSource == 'gps'
                                  ? Icons.my_location_rounded
                                  : Icons.location_city_rounded,
                              size: 16,
                              color: AppColors.muted,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                result?.originSource == 'gps'
                                    ? (fr
                                          ? 'Triés par distance depuis votre position'
                                          : 'Sorted by distance from where you are')
                                    : (fr
                                          ? 'Triés depuis votre ville'
                                          : 'Sorted from your city'),
                                style: GoogleFonts.manrope(
                                  fontSize: 12,
                                  color: AppColors.muted,
                                ),
                              ),
                            ),
                            if (result?.originSource != 'gps')
                              TextButton.icon(
                                onPressed: _locating ? null : _useMyLocation,
                                icon: _locating
                                    ? const SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      )
                                    : const Icon(
                                        Icons.my_location_rounded,
                                        size: 16,
                                      ),
                                label: Text(
                                  fr ? 'Utiliser ma position' : 'Use my location',
                                ),
                              ),
                          ],
                        ),
                        if (_locationNote.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Text(
                              _locationNote,
                              style: GoogleFonts.manrope(
                                fontSize: 12,
                                color: AppColors.clay,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        if (result != null &&
                            result.labs.any((lab) => lab.bookable)) ...[
                          const SizedBox(height: 12),
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: () {
                                final lab = result.labs.firstWhere(
                                  (item) => item.bookable,
                                );
                                _openLab(lab);
                              },
                              icon: const Icon(
                                Icons.event_available_rounded,
                                size: 18,
                              ),
                              label: Text(
                                fr
                                    ? 'Réserver un prélèvement'
                                    : 'Book a sample visit',
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_searching)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 20),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (result != null && result.labs.isEmpty)
                    SambaCard(
                      child: Text(
                        fr
                            ? 'Aucun laboratoire ne propose ces examens pour l\'instant.'
                            : 'No laboratory offers these tests yet.',
                        style: GoogleFonts.manrope(color: AppColors.muted),
                      ),
                    )
                  else if (result != null) ...[
                    if (result.labs.any(
                      (lab) => lab.lat != null && lab.lng != null,
                    )) ...[
                      SambaCard(
                        padding: const EdgeInsets.all(10),
                        child: Builder(
                          builder: (context) {
                            final mapLabs = nearbyMapPlaces(
                              result.labs
                                  .where(
                                    (lab) => lab.lat != null && lab.lng != null,
                                  )
                                  .toList(),
                              distanceKm: (lab) => lab.distanceKm,
                            );
                            return SambaMapView(
                              markers: [
                                for (final lab in mapLabs)
                                  SambaMapMarker(
                                    id: lab.id,
                                    lat: lab.lat!,
                                    lng: lab.lng!,
                                    label: lab.name,
                                  ),
                              ],
                              height: 180,
                              emptyLabel: fr
                                  ? 'Carte indisponible'
                                  : 'Map unavailable',
                              onMarkerTap: (index) => _openLab(mapLabs[index]),
                            );
                          },
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                    for (final lab in _orderedLabs(result.labs))
                      Padding(
                        key: ValueKey('lab-${lab.id}'),
                        padding: const EdgeInsets.only(bottom: 10),
                        // No entrance animation here: a delayed slide/scale on
                        // each card made the list look like it reshuffled while
                        // scrolling and could send a tap to the wrong lab.
                        child: _LabCard(
                          lab: lab,
                          fr: fr,
                          onTap: () => _openLab(lab),
                        ),
                      ),
                  ],
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _OrderCard extends StatelessWidget {
  const _OrderCard({
    required this.order,
    required this.selected,
    required this.fr,
    required this.when,
    required this.onFindLab,
  });

  final PatientLabOrder order;
  final bool selected;
  final bool fr;
  final String when;
  final VoidCallback onFindLab;

  @override
  Widget build(BuildContext context) {
    final booking = order.booking;
    return SambaCard(
      padding: const EdgeInsets.all(16),
      accent: selected ? AppColors.forest : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  order.test,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                  ),
                ),
              ),
              if (order.priority == 'urgent')
                Chip(
                  label: Text(fr ? 'Urgent' : 'Urgent'),
                  backgroundColor: AppColors.dangerSoft,
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              if (order.clinicianName.isNotEmpty) order.clinicianName,
              if (order.reason.isNotEmpty) order.reason,
            ].join(' · '),
            style: GoogleFonts.manrope(color: AppColors.muted, fontSize: 13),
          ),
          if (order.exams.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final exam in order.exams)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(exam.label(fr)),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 8),
          if (booking != null && booking.isActive)
            Text(
              fr
                  ? 'Réservé chez ${booking.labName} · $when'
                  : 'Booked at ${booking.labName} · $when',
              style: GoogleFonts.manrope(
                fontWeight: FontWeight.w700,
                color: AppColors.forest,
              ),
            )
          else
            FilledButton.tonalIcon(
              onPressed: onFindLab,
              icon: const Icon(Icons.near_me_outlined, size: 18),
              label: Text(fr ? 'Laboratoires près de moi' : 'Labs near me'),
            ),
        ],
      ),
    );
  }
}

class _LabCard extends StatelessWidget {
  const _LabCard({required this.lab, required this.fr, required this.onTap});

  final LabPlace lab;
  final bool fr;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final distance = formatDistance(lab.distanceKm);
    final missing = lab.missing;
    return SambaCard(
      padding: const EdgeInsets.all(16),
      onTap: onTap,
      accent: lab.bookable ? AppColors.leaf : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  lab.name,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 15.5,
                  ),
                ),
              ),
              if (distance.isNotEmpty)
                Text(
                  distance,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    color: AppColors.forest,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [lab.address, lab.city].where((part) => part.isNotEmpty).join(', '),
            style: GoogleFonts.manrope(color: AppColors.muted, fontSize: 13),
          ),
          if (lab.hoursLabel.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(lab.hoursLabel, style: GoogleFonts.manrope(fontSize: 13)),
          ],
          Align(
            alignment: Alignment.centerLeft,
            child: DirectionsButton(
              lat: lab.lat,
              lng: lab.lng,
              name: lab.name,
              address: lab.address,
              city: lab.city,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              Chip(
                visualDensity: VisualDensity.compact,
                avatar: Icon(
                  lab.bookable
                      ? Icons.event_available_rounded
                      : Icons.call_outlined,
                  size: 16,
                ),
                label: Text(
                  lab.bookable
                      ? (fr ? 'Réservable ici' : 'Book here')
                      : (fr ? 'Appeler ou passer' : 'Call or walk in'),
                ),
              ),
              if (lab.totalPrice != null)
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(formatFcfa(lab.totalPrice)),
                ),
              if (lab.homeCollection)
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    fr ? 'Prélèvement à domicile' : 'Home collection',
                  ),
                ),
            ],
          ),
          if (missing.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              fr
                  ? 'Ne fait pas : ${missing.join(', ')}'
                  : 'Does not do: ${missing.join(', ')}',
              style: GoogleFonts.manrope(
                fontSize: 12.5,
                color: AppColors.danger,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// One sample-collection booking (also used on the lab detail screen).
class LabBookingCard extends StatelessWidget {
  const LabBookingCard({
    super.key,
    required this.booking,
    required this.fr,
    required this.when,
    this.onCancel,
    this.onResult,
  });

  final LabBooking booking;
  final bool fr;
  final String when;
  final VoidCallback? onCancel;
  final VoidCallback? onResult;

  @override
  Widget build(BuildContext context) {
    final color = labBookingStatusColor(booking.status);
    return SambaCard(
      padding: const EdgeInsets.all(16),
      accent: color,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            booking.labName,
            style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 2),
          Text(
            booking.exams.map((exam) => exam.label(fr)).join(', '),
            style: GoogleFonts.manrope(fontSize: 13),
          ),
          const SizedBox(height: 2),
          Text(
            [
              when,
              if (booking.totalPrice != null && booking.totalPrice! > 0)
                formatFcfa(booking.totalPrice),
            ].where((part) => part.isNotEmpty).join(' · '),
            style: GoogleFonts.manrope(color: AppColors.muted, fontSize: 13),
          ),
          const SizedBox(height: 6),
          Text(
            labBookingStatusLabel(booking.status, fr),
            style: GoogleFonts.manrope(
              color: color,
              fontWeight: FontWeight.w800,
            ),
          ),
          if (booking.labAddress.isNotEmpty || booking.labPhone.isNotEmpty) ...[
            const SizedBox(height: 4),
            SelectableText(
              [
                booking.labAddress,
                booking.labPhone,
              ].where((part) => part.isNotEmpty).join(' · '),
              style: GoogleFonts.manrope(
                fontSize: 12.5,
                color: AppColors.muted,
              ),
            ),
          ],
          if (onCancel != null || onResult != null) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                if (onResult != null)
                  FilledButton.tonalIcon(
                    onPressed: onResult,
                    icon: const Icon(Icons.description_outlined, size: 18),
                    label: Text(fr ? 'Voir les résultats' : 'View results'),
                  ),
                if (onCancel != null)
                  TextButton(
                    onPressed: onCancel,
                    child: Text(fr ? 'Annuler' : 'Cancel'),
                  ),
              ],
            ),
          ],
          if (kPdfSupported) ...[
            const SizedBox(height: 6),
            OutlinedButton.icon(
              onPressed: () => shareLabBookingPdf(
                booking,
                whenFormatted: when,
                fr: fr,
              ),
              icon: const Icon(Icons.picture_as_pdf_rounded, size: 16),
              label: Text(fr ? 'Reçu PDF' : 'PDF receipt'),
            ),
          ],
        ],
      ),
    );
  }
}
