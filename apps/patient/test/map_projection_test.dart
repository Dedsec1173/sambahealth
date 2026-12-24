import 'package:flutter_test/flutter_test.dart';
import 'package:samba_health/core/widgets/map_view.dart';

void main() {
  test('Web Mercator projection round-trips coordinates', () {
    final point = MapProjection.project(4.0521, 9.6978, 14);
    final back = MapProjection.unproject(point.x, point.y, 14);
    expect(back.lat, closeTo(4.0521, 0.000001));
    expect(back.lng, closeTo(9.6978, 0.000001));

    final origin = MapProjection.project(0, 0, 0);
    expect(origin.x, closeTo(128, 0.000001));
    expect(origin.y, closeTo(128, 0.000001));
  });

  test('centerFor uses the marker itself or the bounds midpoint', () {
    const single = SambaMapMarker(lat: 4.0521, lng: 9.6978, label: 'One');
    final one = MapProjection.centerFor([single]);
    expect(one.lat, closeTo(4.0521, 0.000001));
    expect(one.lng, closeTo(9.6978, 0.000001));

    const pair = [
      SambaMapMarker(lat: 4.04, lng: 9.69, label: 'A'),
      SambaMapMarker(lat: 4.08, lng: 9.73, label: 'B'),
    ];
    final center = MapProjection.centerFor(pair);
    expect(center.lat, closeTo(4.06, 0.001));
    expect(center.lng, closeTo(9.71, 0.001));
  });

  test('nearbyMapPlaces keeps the nearest city cluster', () {
    final places = [
      (name: 'Akwa', km: 0.3),
      (name: 'Bonanjo', km: 1.2),
      (name: 'Bonamoussadi', km: 6.4),
      (name: 'Yaounde', km: 201.7),
    ];
    final kept = nearbyMapPlaces(places, distanceKm: (place) => place.km);
    expect(kept.map((place) => place.name), [
      'Akwa',
      'Bonanjo',
      'Bonamoussadi',
    ]);
  });

  test('fitZoom keeps every marker inside the map viewport', () {
    const markers = [
      SambaMapMarker(lat: 4.0442, lng: 9.6912, label: 'Bonanjo'),
      SambaMapMarker(lat: 4.0912, lng: 9.7405, label: 'Bonamoussadi'),
      SambaMapMarker(lat: 4.0521, lng: 9.6978, label: 'Akwa'),
    ];
    const width = 320.0;
    const height = 180.0;
    final zoom = MapProjection.fitZoom(markers, width, height);
    expect(zoom, greaterThanOrEqualTo(4));
    final projected = [
      for (final marker in markers)
        MapProjection.project(marker.lat, marker.lng, zoom.toDouble()),
    ];
    final xs = projected.map((point) => point.x);
    final ys = projected.map((point) => point.y);
    expect(
      xs.reduce((a, b) => a > b ? a : b) - xs.reduce((a, b) => a < b ? a : b),
      lessThanOrEqualTo(width - 88 + 0.001),
    );
    expect(
      ys.reduce((a, b) => a > b ? a : b) - ys.reduce((a, b) => a < b ? a : b),
      lessThanOrEqualTo(height - 88 + 0.001),
    );
  });

  test('a single marker uses the close detail zoom', () {
    const single = SambaMapMarker(lat: 4.0442, lng: 9.6912, label: 'Bonanjo');
    expect(MapProjection.fitZoom([single], 320, 180), 14);
  });
}
