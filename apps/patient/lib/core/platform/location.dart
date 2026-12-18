import 'package:geolocator/geolocator.dart';

/// A rough position used to sort labs and pharmacies by distance.
class RoughPosition {
  const RoughPosition(this.lat, this.lng);

  final double lat;
  final double lng;
}

/// Location for "nearest first" lists. Best effort: any failure returns null
/// and the server falls back to the patient's city.
class LocationService {
  LocationService._();

  static RoughPosition? _last;
  static DateTime? _lastAt;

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
      if (!await Geolocator.isLocationServiceEnabled()) return _last;
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied && prompt) {
        permission = await Geolocator.requestPermission();
      }
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        return _last;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.low,
          timeLimit: Duration(seconds: 10),
        ),
      );
      _last = RoughPosition(position.latitude, position.longitude);
      _lastAt = DateTime.now();
      return _last;
    } catch (_) {
      return _last;
    }
  }
}
