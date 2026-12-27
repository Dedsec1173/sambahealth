import 'dart:convert';

import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;

/// A rough position used to sort labs and pharmacies by distance.
class RoughPosition {
  const RoughPosition(this.lat, this.lng, {this.city, this.address});

  final double lat;
  final double lng;
  final String? city;
  final String? address;
}

/// Location for "nearest first" lists. Best effort: any failure returns null
/// and the server falls back to the patient's city.
class LocationService {
  LocationService._();

  static RoughPosition? _last;
  static DateTime? _lastAt;

  /// Why the last read gave no position: 'off' (location services off),
  /// 'denied' (the patient or browser refused), 'blocked' (refused for good,
  /// change it in settings), 'timeout' or '' when it worked.
  static String lastProblem = '';

  /// The last position read in this session, if any.
  static RoughPosition? get cached => _last;

  /// Current position. With [prompt] false the app never shows the permission
  /// dialog: it only reads a position when location is already allowed.
  static Future<RoughPosition?> current({bool prompt = true}) async {
    final lastAt = _lastAt;
    if (_last != null &&
        lastAt != null &&
        DateTime.now().difference(lastAt) < const Duration(minutes: 5)) {
      return _last;
    }
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        lastProblem = 'off';
        return _last;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied && prompt) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.deniedForever) {
        lastProblem = 'blocked';
        return _last;
      }
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        lastProblem = 'denied';
        return _last;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 15),
        ),
      );
      _last = RoughPosition(position.latitude, position.longitude);
      _lastAt = DateTime.now();
      lastProblem = '';
      return _last;
    } catch (_) {
      lastProblem = 'timeout';
      return _last;
    }
  }

  /// Reverse-geocode coordinates into a city name and readable address
  /// using the free Nominatim API. Returns null on any failure.
  static Future<RoughPosition?> withAddress({
    required double lat,
    required double lng,
    String lang = 'en',
  }) async {
    try {
      final uri = Uri.parse(
        'https://nominatim.openstreetmap.org/reverse'
        '?lat=$lat&lon=$lng&format=json&accept-language=$lang',
      );
      final resp = await http
          .get(uri, headers: {'User-Agent': 'SambaHealth/1.0'})
          .timeout(const Duration(seconds: 8));
      if (resp.statusCode != 200) return null;
      final json = jsonDecode(resp.body) as Map<String, dynamic>;
      final addr = json['address'] as Map<String, dynamic>?;
      if (addr == null) return null;

      final city = (addr['city'] ?? addr['town'] ?? addr['village'] ?? addr['municipality'] ?? '') as String;
      final parts = <String>[
        if (addr['road'] != null) addr['road'] as String,
        if (addr['suburb'] != null) addr['suburb'] as String,
        if (city.isNotEmpty) city,
      ];
      final address = parts.join(', ');
      return RoughPosition(lat, lng, city: city, address: address);
    } catch (_) {
      return null;
    }
  }

  /// Get current position with reverse geocoding in one call.
  static Future<RoughPosition?> currentWithAddress({
    bool prompt = true,
    String lang = 'en',
  }) async {
    final pos = await current(prompt: prompt);
    if (pos == null) return null;
    final enriched = await withAddress(lat: pos.lat, lng: pos.lng, lang: lang);
    if (enriched != null) {
      _last = enriched;
      return enriched;
    }
    return pos;
  }
}

/// A sentence for the patient when no position could be read.
String locationProblemText(String problem, bool fr) {
  switch (problem) {
    case 'off':
      return fr
          ? 'La localisation de votre appareil est désactivée. Activez-la, puis touchez « Utiliser ma position ».'
          : 'Location is turned off on this device. Turn it on, then tap "Use my location".';
    case 'blocked':
      return fr
          ? 'La localisation est bloquée pour Samba Health. Autorisez-la dans les réglages du navigateur ou du téléphone.'
          : 'Location is blocked for Samba Health. Allow it in your browser or phone settings.';
    case 'denied':
      return fr
          ? 'Vous n\'avez pas autorisé la localisation. Les distances sont calculées depuis votre ville.'
          : 'Location was not allowed, so distances are measured from your city.';
    case 'timeout':
      return fr
          ? 'Votre position n\'a pas pu être lue. Réessayez dans un endroit plus dégagé.'
          : 'Your position could not be read. Try again, ideally near a window or outside.';
    default:
      return '';
  }
}
