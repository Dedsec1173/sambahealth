import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/platform/maps.dart';
import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/location.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/map_view.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/care_network_api.dart';
import '../../data/models/models.dart';

/// Route opened by the assistant's "See pharmacies" action: pick a pharmacy
/// and send the refill for the matching prescription, then open Médications.
class PharmacyPickerRouteScreen extends ConsumerWidget {
  const PharmacyPickerRouteScreen({super.key, required this.medication});

  final String medication;

  Future<void> _chosen(
    BuildContext context,
    WidgetRef ref,
    PharmacyChoice choice,
  ) async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final messenger = ScaffoldMessenger.of(context);
    final notifier = ref.read(walletProvider.notifier);
    final records = ref
        .read(walletProvider)
        .records
        .where((item) => item.kind == RecordKind.prescription)
        .toList();
    final wanted = medication.trim().toLowerCase();
    HealthEvent? match;
    for (final item in records) {
      if (item.title.trim().toLowerCase() == wanted) {
        match = item;
        break;
      }
    }
    if (match == null && wanted.isNotEmpty) {
      for (final item in records) {
        if (item.title.toLowerCase().contains(wanted)) {
          match = item;
          break;
        }
      }
    }
    if (match == null && records.isNotEmpty) match = records.first;
    if (match == null) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            fr
                ? 'Aucune ordonnance en cours pour demander un renouvellement.'
                : 'No current prescription to request a refill for.',
          ),
        ),
      );
      if (context.mounted) context.go('/medications');
      return;
    }
    final pharmacy = choice.pharmacy;
    try {
      await notifier.requestRefill(
        recordId: match.id,
        note: 'Patient refill request from Samba Health',
        pharmacyId: pharmacy?.id,
        delivery: choice.delivery,
      );
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            pharmacy == null
                ? (fr
                      ? 'Demande de renouvellement de ${match.title} envoyée.'
                      : 'Refill request for ${match.title} sent.')
                : (fr
                      ? 'Demande de renouvellement de ${match.title} envoyée à ${pharmacy.name}.'
                      : 'Renewal request for ${match.title} sent to ${pharmacy.name}.'),
          ),
        ),
      );
    } catch (error) {
      final raw = '$error'.replaceFirst('Exception: ', '').trim();
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            raw.isEmpty
                ? (fr
                      ? 'La demande n\'a pas pu être envoyée. Réessayez.'
                      : 'The request could not be sent. Please try again.')
                : raw,
          ),
        ),
      );
    }
    if (context.mounted) context.go('/medications');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return PharmacyPickerScreen(
      medication: medication,
      onChosen: (choice) => _chosen(context, ref, choice),
    );
  }
}

/// What the patient chose in the "Pharmacies near you" step.
class PharmacyChoice {
  const PharmacyChoice({this.pharmacy, this.delivery = false});

  /// Null when the patient sends the request without a pharmacy preference.
  final PharmacyOption? pharmacy;
  final bool delivery;
}

String pharmacyAvailabilityLabel(String availability, bool fr) {
  switch (availability) {
    case 'in_stock':
      return fr ? 'En stock' : 'In stock';
    case 'low':
      return fr ? 'Stock faible' : 'Low stock';
    case 'out':
      return fr ? 'En rupture' : 'Out of stock';
    default:
      // Most pharmacies are not on Samba Health yet and do not share stock.
      return fr ? 'Stock inconnu : appelez' : 'Stock unknown: call first';
  }
}

Color pharmacyAvailabilityColor(String availability) {
  switch (availability) {
    case 'in_stock':
      return AppColors.leaf;
    case 'low':
      return AppColors.clay;
    case 'out':
      return AppColors.danger;
    default:
      return AppColors.muted;
  }
}

/// Step of the renewal flow: pharmacies near the patient, nearest first, with
/// whether they have the medicine. Pops a [PharmacyChoice], or null to cancel.
class PharmacyPickerScreen extends ConsumerStatefulWidget {
  const PharmacyPickerScreen({
    super.key,
    required this.medication,
    this.onChosen,
  });

  final String medication;

  /// When set, the picker hands the choice to this callback instead of
  /// popping the route (used by the AI's "See pharmacies" action).
  final Future<void> Function(PharmacyChoice choice)? onChosen;

  @override
  ConsumerState<PharmacyPickerScreen> createState() =>
      _PharmacyPickerScreenState();
}

class _PharmacyPickerScreenState extends ConsumerState<PharmacyPickerScreen> {
  final _search = TextEditingController();
  List<PharmacyOption> _pharmacies = const [];
  PharmacyOption? _selected;
  var _delivery = false;
  var _loading = true;
  var _usedGps = false;
  var _autoLocated = false;
  var _locating = false;
  String _locationNote = '';
  String? _error;

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  void _finish(PharmacyChoice choice) {
    final onChosen = widget.onChosen;
    if (onChosen != null) {
      onChosen(choice);
    } else {
      Navigator.of(context).pop(choice);
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _useMyLocation() async {
    setState(() {
      _locating = true;
      _locationNote = '';
    });
    final position = await LocationService.current(prompt: true);
    if (!mounted) return;
    setState(() {
      _locating = false;
      _locationNote = position == null
          ? locationProblemText(LocationService.lastProblem, _fr)
          : '';
    });
    if (position != null) await _load(position: position);
  }

  Future<void> _load({RoughPosition? position}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      var where = position;
      if (where == null) {
        // Ask once, on the first load, so distances come from the patient's
        // position instead of the city. A refusal falls back to the city note.
        where = await LocationService.current(prompt: !_autoLocated);
        _autoLocated = true;
      }
      final list = await api.pharmaciesNear(
        medication: widget.medication,
        lat: where?.lat,
        lng: where?.lng,
        lang: _fr ? 'fr' : 'en',
      );
      if (!mounted) return;
      setState(() {
        _pharmacies = list;
        // Nothing is chosen for the patient: they pick the pharmacy.
        _selected = null;
        _delivery = false;
        _usedGps = where != null;
        _locationNote = where != null
            ? ''
            : (LocationService.lastProblem.isEmpty
                  ? _locationNote
                  : locationProblemText(LocationService.lastProblem, _fr));
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  void _showDetails(PharmacyOption pharmacy) {
    final fr = _fr;
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(pharmacy.name),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${pharmacy.address}${pharmacy.city.isNotEmpty ? ', ${pharmacy.city}' : ''}',
              ),
              if (pharmacy.phone.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: SelectableText(pharmacy.phone),
                ),
              if (pharmacy.hoursLabel.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(pharmacy.hoursLabel),
                ),
              const SizedBox(height: 8),
              Text(
                '${pharmacyAvailabilityLabel(pharmacy.availability, fr)}'
                '${pharmacy.price != null ? ' · ${formatFcfa(pharmacy.price)}' : ''}',
                style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
              ),
              if (pharmacy.onDuty || pharmacy.delivery)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    [
                      if (pharmacy.onDuty) fr ? 'De garde' : 'On duty',
                      if (pharmacy.delivery)
                        fr ? 'Livraison possible' : 'Delivery available',
                    ].join(' · '),
                  ),
                ),
              if (pharmacy.distanceKm != null)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(formatDistance(pharmacy.distanceKm)),
                ),
              if (pharmacy.lat != null && pharmacy.lng != null) ...[
                const SizedBox(height: 10),
                SambaMapView(
                  markers: [
                    SambaMapMarker(
                      id: pharmacy.id,
                      lat: pharmacy.lat!,
                      lng: pharmacy.lng!,
                      label: pharmacy.name,
                    ),
                  ],
                  height: 140,
                  emptyLabel: fr ? 'Carte indisponible' : 'Map unavailable',
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(fr ? 'Fermer' : 'Close'),
          ),
          FilledButton(
            onPressed: () {
              Navigator.of(dialogContext).pop();
              if (pharmacy.availability != 'out') {
                setState(() {
                  _selected = pharmacy;
                  _delivery = false;
                });
              }
            },
            child: Text(fr ? 'Choisir' : 'Choose'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = _fr;
    final selected = _selected;
    final query = _search.text.trim().toLowerCase();
    final visible = query.isEmpty
        ? _pharmacies
        : _pharmacies
              .where(
                (item) =>
                    '${item.name} ${item.address} ${item.city} ${item.phone}'
                        .toLowerCase()
                        .contains(query),
              )
              .toList();

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
                    children: [
                      FadeSlideIn(
                        child: ScreenHeader(
                          title: fr
                              ? 'Pharmacies près de vous'
                              : 'Pharmacies near you',
                          subtitle: widget.medication.trim().isEmpty
                              ? (fr
                                    ? 'Choisissez une pharmacie près de vous.'
                                    : 'Choose a pharmacy near you.')
                              : (fr
                                    ? 'Où récupérer ${widget.medication} ? Les plus proches d\'abord.'
                                    : 'Where to pick up ${widget.medication}? Nearest first.'),
                          onBack: () => Navigator.of(context).pop(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Icon(
                            _usedGps
                                ? Icons.my_location_rounded
                                : Icons.location_city_rounded,
                            size: 16,
                            color: AppColors.muted,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              _usedGps
                                  ? (fr
                                        ? 'Distances depuis votre position'
                                        : 'Distances from where you are')
                                  : (fr
                                        ? 'Distances depuis votre ville'
                                        : 'Distances from your city'),
                              style: GoogleFonts.manrope(
                                fontSize: 12,
                                color: AppColors.muted,
                              ),
                            ),
                          ),
                          if (!_usedGps)
                            TextButton.icon(
                              onPressed: _locating || _loading
                                  ? null
                                  : _useMyLocation,
                              icon: const Icon(Icons.my_location_rounded, size: 16),
                              label: Text(
                                fr ? 'Utiliser ma position' : 'Use my location',
                              ),
                            ),
                        ],
                      ),
                      if (_locationNote.isNotEmpty)
                        Text(
                          _locationNote,
                          style: GoogleFonts.manrope(
                            fontSize: 12,
                            color: AppColors.clay,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _search,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                          prefixIcon: const Icon(Icons.search_rounded),
                          labelText: fr
                              ? 'Chercher une pharmacie ou un quartier'
                              : 'Search a pharmacy or area',
                        ),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 10),
                        ErrorBanner(
                          message: _error!,
                          hint: l10n.errorBannerHint,
                        ),
                      ],
                      const SizedBox(height: 12),
                      if (!_loading &&
                          visible.any(
                            (item) => item.lat != null && item.lng != null,
                          )) ...[
                        SambaCard(
                          padding: const EdgeInsets.all(10),
                          child: Builder(
                            builder: (context) {
                              final mapPharmacies = nearbyMapPlaces(
                                visible
                                    .where(
                                      (item) =>
                                          item.lat != null && item.lng != null,
                                    )
                                    .toList(),
                                distanceKm: (item) => item.distanceKm,
                              );
                              final selectedIndex = mapPharmacies.indexWhere(
                                (item) => item.id == selected?.id,
                              );
                              return SambaMapView(
                                markers: [
                                  for (final pharmacy in mapPharmacies)
                                    SambaMapMarker(
                                      id: pharmacy.id,
                                      lat: pharmacy.lat!,
                                      lng: pharmacy.lng!,
                                      label: pharmacy.name,
                                    ),
                                ],
                                height: 170,
                                selectedIndex: selectedIndex < 0
                                    ? null
                                    : selectedIndex,
                                emptyLabel: fr
                                    ? 'Carte indisponible'
                                    : 'Map unavailable',
                                onMarkerTap: (index) =>
                                    _showDetails(mapPharmacies[index]),
                              );
                            },
                          ),
                        ),
                        const SizedBox(height: 10),
                      ],
                      if (_loading)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 32),
                          child: Center(child: CircularProgressIndicator()),
                        )
                      else if (visible.isEmpty)
                        SambaCard(
                          child: Text(
                            _pharmacies.isEmpty
                                ? (fr
                                      ? 'Aucune pharmacie trouvée près de vous.'
                                      : 'No pharmacy found near you.')
                                : (fr
                                      ? 'Aucune pharmacie ne correspond à cette recherche.'
                                      : 'No pharmacy matches this search.'),
                            style: GoogleFonts.manrope(color: AppColors.muted),
                          ),
                        )
                      else
                        for (var i = 0; i < visible.length; i++)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: FadeSlideIn(
                              key: ValueKey('pharmacy-${visible[i].id}'),
                              order: i,
                              child: _PharmacyCard(
                                pharmacy: visible[i],
                                selected: selected?.id == visible[i].id,
                                fr: fr,
                                onInfo: () => _showDetails(visible[i]),
                                onTap: visible[i].availability == 'out'
                                    ? null
                                    : () => setState(() {
                                        _selected = visible[i];
                                        _delivery = false;
                                      }),
                              ),
                            ),
                          ),
                    ],
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 16),
                decoration: const BoxDecoration(
                  color: AppColors.cream,
                  border: Border(top: BorderSide(color: AppColors.line)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (selected != null && selected.delivery)
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        value: _delivery,
                        onChanged: (value) => setState(() => _delivery = value),
                        title: Text(
                          fr ? 'Me faire livrer' : 'Deliver to me',
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    FilledButton.icon(
                      onPressed: selected == null
                          ? null
                          : () => _finish(
                              PharmacyChoice(
                                pharmacy: selected,
                                delivery: _delivery,
                              ),
                            ),
                      icon: const Icon(Icons.send_rounded),
                      label: Text(
                        selected == null
                            ? (fr
                                  ? 'Choisissez une pharmacie'
                                  : 'Choose a pharmacy')
                            : (fr
                                  ? 'Envoyer à ${selected.name}'
                                  : 'Send to ${selected.name}'),
                      ),
                    ),
                    TextButton(
                      onPressed: () => _finish(const PharmacyChoice()),
                      child: Text(
                        fr
                            ? 'Envoyer sans choisir de pharmacie'
                            : 'Send without choosing a pharmacy',
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PharmacyCard extends StatelessWidget {
  const _PharmacyCard({
    required this.pharmacy,
    required this.selected,
    required this.fr,
    required this.onTap,
    this.onInfo,
  });

  final PharmacyOption pharmacy;
  final bool selected;
  final bool fr;
  final VoidCallback? onTap;
  final VoidCallback? onInfo;

  @override
  Widget build(BuildContext context) {
    final color = pharmacyAvailabilityColor(pharmacy.availability);
    final distance = formatDistance(pharmacy.distanceKm);
    return Opacity(
      opacity: onTap == null ? 0.6 : 1,
      child: SambaCard(
        padding: const EdgeInsets.all(16),
        onTap: onTap,
        accent: selected ? AppColors.forest : null,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              selected
                  ? Icons.radio_button_checked_rounded
                  : Icons.radio_button_unchecked_rounded,
              color: selected ? AppColors.forest : AppColors.muted,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          pharmacy.name,
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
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
                      if (onInfo != null)
                        IconButton(
                          tooltip: fr ? 'Détails' : 'Details',
                          onPressed: onInfo,
                          icon: const Icon(
                            Icons.info_outline_rounded,
                            size: 20,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [
                      pharmacy.address,
                      pharmacy.city,
                    ].where((part) => part.isNotEmpty).join(', '),
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      fontSize: 13,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      Chip(
                        visualDensity: VisualDensity.compact,
                        side: BorderSide(color: color.withValues(alpha: 0.5)),
                        label: Text(
                          pharmacyAvailabilityLabel(pharmacy.availability, fr),
                          style: TextStyle(
                            color: color,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      if (pharmacy.price != null)
                        Chip(
                          visualDensity: VisualDensity.compact,
                          label: Text(formatFcfa(pharmacy.price)),
                        ),
                      if (pharmacy.onDuty)
                        Chip(
                          visualDensity: VisualDensity.compact,
                          label: Text(fr ? 'De garde' : 'On duty'),
                        ),
                      if (pharmacy.delivery)
                        Chip(
                          visualDensity: VisualDensity.compact,
                          label: Text(fr ? 'Livraison' : 'Delivery'),
                        ),
                    ],
                  ),
                  if (pharmacy.hoursLabel.isNotEmpty ||
                      pharmacy.phone.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    SelectableText(
                      [pharmacy.hoursLabel, pharmacy.phone]
                          .where((part) => part.isNotEmpty)
                          .join(' · '),
                      style: GoogleFonts.manrope(fontSize: 12.5),
                    ),
                  ],
                  Align(
                    alignment: Alignment.centerLeft,
                    child: DirectionsButton(
                      lat: pharmacy.lat,
                      lng: pharmacy.lng,
                      name: pharmacy.name,
                      address: pharmacy.address,
                      city: pharmacy.city,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
