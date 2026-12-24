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
