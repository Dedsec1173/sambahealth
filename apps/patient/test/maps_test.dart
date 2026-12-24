import 'package:flutter_test/flutter_test.dart';
import 'package:samba_health/core/platform/maps.dart';

void main() {
  test('map link uses exact coordinates when the place has them', () {
    final uri = mapsUri(lat: 4.0511, lng: 9.7679, name: 'Lab', address: 'Akwa');
    expect(uri.host, 'www.google.com');
    expect(uri.queryParameters['query'], '4.051100,9.767900');
  });

  test('map link searches the name and address otherwise', () {
    final uri = mapsUri(name: 'Pharmacie du Centre', address: 'Rue Joss', city: 'Douala');
    expect(uri.queryParameters['query'], 'Pharmacie du Centre, Rue Joss, Douala');
  });
}
