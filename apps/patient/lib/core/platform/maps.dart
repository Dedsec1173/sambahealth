import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

/// Map link for a place: exact coordinates when the place has them,
/// otherwise a search on its name and address. The https form opens the
/// maps app on Android and iOS and a browser tab on the web.
Uri mapsUri({
  double? lat,
  double? lng,
  String name = '',
  String address = '',
  String city = '',
}) {
  final query = (lat != null && lng != null)
      ? '${lat.toStringAsFixed(6)},${lng.toStringAsFixed(6)}'
      : [name, address, city].where((part) => part.trim().isNotEmpty).join(', ');
  return Uri.https('www.google.com', '/maps/search/', {
    'api': '1',
    'query': query,
  });
}

/// "Directions" button that opens the place in the phone's maps app.
class DirectionsButton extends StatelessWidget {
  const DirectionsButton({
    super.key,
    this.lat,
    this.lng,
    required this.name,
    this.address = '',
    this.city = '',
  });

  final double? lat;
  final double? lng;
  final String name;
  final String address;
  final String city;

  bool get _hasPlace =>
      (lat != null && lng != null) || address.trim().isNotEmpty;

  Future<void> _open(BuildContext context) async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final messenger = ScaffoldMessenger.of(context);
    final uri = mapsUri(
      lat: lat,
      lng: lng,
      name: name,
      address: address,
      city: city,
    );
    var opened = false;
    try {
      opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      opened = false;
    }
    if (!opened) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            fr
                ? 'Impossible d\'ouvrir la carte sur cet appareil.'
                : 'Could not open maps on this device.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_hasPlace) return const SizedBox.shrink();
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    return TextButton.icon(
      style: TextButton.styleFrom(
        visualDensity: VisualDensity.compact,
        padding: const EdgeInsets.symmetric(horizontal: 8),
      ),
      onPressed: () => _open(context),
      icon: const Icon(Icons.directions_rounded, size: 18),
      label: Text(fr ? 'Itinéraire' : 'Directions'),
    );
  }
}
