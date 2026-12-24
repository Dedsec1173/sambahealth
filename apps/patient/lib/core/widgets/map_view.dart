import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../theme/app_colors.dart';

/// One place shown on a [SambaMapView].
class SambaMapMarker {
  const SambaMapMarker({
    required this.lat,
    required this.lng,
    required this.label,
    this.id,
    this.color,
  });

  final String? id;
  final double lat;
  final double lng;
  final String label;
  final Color? color;
}

class MapWorldPoint {
  const MapWorldPoint(this.x, this.y);

  final double x;
  final double y;
}

/// Web Mercator projection helpers, kept public so the map maths is unit-tested.
abstract final class MapProjection {
  static double _mercatorY(double lat) {
    final clamped = lat.clamp(-85.05112878, 85.05112878);
    final rad = clamped * math.pi / 180;
    return (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2;
  }

  static double _inverseMercatorY(double y) {
    final n = math.pi - 2 * math.pi * y;
    return 180 / math.pi * math.atan(0.5 * (math.exp(n) - math.exp(-n)));
  }

  /// World pixel position at [zoom] (256 px tiles).
  static MapWorldPoint project(double lat, double lng, double zoom) {
    final scale = 256.0 * math.pow(2, zoom);
    final normX = (lng + 180) / 360;
    return MapWorldPoint(normX * scale, _mercatorY(lat) * scale);
  }

  static ({double lat, double lng}) unproject(double x, double y, double zoom) {
    final scale = 256.0 * math.pow(2, zoom);
    final normX = x / scale;
    final normY = y / scale;
    return (lat: _inverseMercatorY(normY), lng: normX * 360 - 180);
  }

  static ({double lat, double lng}) centerFor(List<SambaMapMarker> markers) {
    if (markers.isEmpty) return (lat: 4.052, lng: 9.708);
    if (markers.length == 1) {
      return (lat: markers.first.lat, lng: markers.first.lng);
    }
    var minX = double.infinity;
    var maxX = double.negativeInfinity;
    var minY = double.infinity;
    var maxY = double.negativeInfinity;
    for (final marker in markers) {
      final normX = (marker.lng + 180) / 360;
      final normY = _mercatorY(marker.lat);
      minX = math.min(minX, normX);
      maxX = math.max(maxX, normX);
      minY = math.min(minY, normY);
      maxY = math.max(maxY, normY);
    }
    return (
      lat: _inverseMercatorY((minY + maxY) / 2),
      lng: ((minX + maxX) / 2) * 360 - 180,
    );
  }

  /// Highest tile zoom that keeps every marker inside the viewport.
  static int fitZoom(
    List<SambaMapMarker> markers,
    double width,
    double height, {
    double padding = 44,
  }) {
    if (markers.length <= 1) return 14;
    final bounds = _bounds(markers);
    final availableWidth = math.max(40.0, width - padding * 2);
    final availableHeight = math.max(40.0, height - padding * 2);
    for (var zoom = 16; zoom >= 4; zoom -= 1) {
      final scale = 256.0 * math.pow(2, zoom);
      if ((bounds.maxX - bounds.minX) * scale <= availableWidth &&
          (bounds.maxY - bounds.minY) * scale <= availableHeight) {
        return zoom;
      }
    }
    return 4;
  }

  static ({double minX, double maxX, double minY, double maxY}) _bounds(
    List<SambaMapMarker> markers,
  ) {
    var minX = double.infinity;
    var maxX = double.negativeInfinity;
    var minY = double.infinity;
    var maxY = double.negativeInfinity;
    for (final marker in markers) {
      final normX = (marker.lng + 180) / 360;
      final normY = _mercatorY(marker.lat);
      minX = math.min(minX, normX);
      maxX = math.max(maxX, normX);
      minY = math.min(minY, normY);
      maxY = math.max(maxY, normY);
    }
    return (minX: minX, maxX: maxX, minY: minY, maxY: maxY);
  }
}

/// Keep located places close to the nearest one so the map focuses on the
/// patient's city instead of zooming out to distant reference facilities.
List<T> nearbyMapPlaces<T>(
  List<T> items, {
  required double? Function(T item) distanceKm,
  double maxSpreadKm = 45,
}) {
  if (items.isEmpty) return items;
  final distances = items.map(distanceKm).whereType<double>().toList()..sort();
  if (distances.isEmpty) return items;
  final limit = distances.first + maxSpreadKm;
  final local = items.where((item) {
    final distance = distanceKm(item);
    return distance == null || distance <= limit;
  }).toList();
  return local.isEmpty ? items : local;
}

/// A compact OpenStreetMap tile view with pins for laboratories or pharmacies.
///
/// It uses OpenStreetMap's public tile server and draws the attribution the
/// tile policy requires. No API key or native map SDK is needed, so the same
/// view works on Android, iOS and the web.
class SambaMapView extends StatelessWidget {
  const SambaMapView({
    super.key,
    required this.markers,
    this.height = 190,
    this.selectedIndex,
    this.onMarkerTap,
    this.emptyLabel = 'Map unavailable',
  });

  final List<SambaMapMarker> markers;
  final double height;
  final int? selectedIndex;
  final ValueChanged<int>? onMarkerTap;
  final String emptyLabel;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(20);
    if (markers.isEmpty) {
      return Container(
        height: height,
        width: double.infinity,
        decoration: BoxDecoration(
          color: AppColors.mintSoft,
          borderRadius: radius,
          border: Border.all(color: AppColors.line),
        ),
        alignment: Alignment.center,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.map_outlined, color: AppColors.muted, size: 30),
            const SizedBox(height: 6),
            Text(
              emptyLabel,
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
      );
    }

    return ClipRRect(
      borderRadius: radius,
      child: Container(
        height: height,
        width: double.infinity,
        decoration: BoxDecoration(
          color: const Color(0xFFE6ECE4),
          border: Border.all(color: AppColors.line),
        ),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth;
            final zoom = MapProjection.fitZoom(markers, width, height);
            final center = MapProjection.centerFor(markers);
            final centerPoint = MapProjection.project(
              center.lat,
              center.lng,
              zoom.toDouble(),
            );
            final tileCount = 1 << zoom;
            final minTileX = ((centerPoint.x - width / 2) / 256).floor() - 1;
            final maxTileX = ((centerPoint.x + width / 2) / 256).ceil() + 1;
            final minTileY = ((centerPoint.y - height / 2) / 256).floor() - 1;
            final maxTileY = ((centerPoint.y + height / 2) / 256).ceil() + 1;

            final order = List<int>.generate(markers.length, (index) => index);
            final selected = selectedIndex;
            if (selected != null &&
                selected >= 0 &&
                selected < markers.length) {
              order.remove(selected);
              order.add(selected);
            }

            return Stack(
              clipBehavior: Clip.hardEdge,
              children: [
                for (var tx = minTileX; tx <= maxTileX; tx++)
                  for (var ty = minTileY; ty <= maxTileY; ty++)
                    if (ty >= 0 && ty < tileCount)
                      Positioned(
                        left: width / 2 + (tx * 256 - centerPoint.x),
                        top: height / 2 + (ty * 256 - centerPoint.y),
                        width: 256,
                        height: 256,
                        child: Image.network(
                          'https://tile.openstreetmap.org/$zoom/${((tx % tileCount) + tileCount) % tileCount}/$ty.png',
                          fit: BoxFit.cover,
                          gaplessPlayback: true,
                          headers: kIsWeb
                              ? null
                              : const {
                                  'User-Agent':
                                      'SambaHealth/0.1 (patient app; https://samba.health)',
                                },
                          errorBuilder: (_, _, _) =>
                              const ColoredBox(color: Color(0xFFE6ECE4)),
                        ),
                      ),
                for (final index in order)
                  ..._markerWidgets(index, width, height, centerPoint, zoom),
                Positioned(
                  right: 4,
                  bottom: 4,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.82),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 5,
                        vertical: 2,
                      ),
                      child: Semantics(
                        label: '© OpenStreetMap contributors',
                        child: ExcludeSemantics(
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.copyright_rounded,
                                size: 10,
                                color: AppColors.ink,
                              ),
                              const SizedBox(width: 2),
                              Text(
                                'OpenStreetMap contributors',
                                style: GoogleFonts.manrope(
                                  fontSize: 9,
                                  color: AppColors.ink,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  List<Widget> _markerWidgets(
    int index,
    double width,
    double height,
    MapWorldPoint centerPoint,
    int zoom,
  ) {
    final marker = markers[index];
    final point = MapProjection.project(
      marker.lat,
      marker.lng,
      zoom.toDouble(),
    );
    final x = width / 2 + (point.x - centerPoint.x);
    final y = height / 2 + (point.y - centerPoint.y);
    final highlighted = markers.length == 1 || selectedIndex == index;
    final pinSize = highlighted ? 40.0 : 34.0;
    final color = highlighted
        ? AppColors.clay
        : (marker.color ?? AppColors.forest);
    final labelWidth = math.min(170.0, math.max(80.0, width - 16));
    final labelLeft = (x - labelWidth / 2)
        .clamp(4.0, math.max(4.0, width - labelWidth - 4))
        .toDouble();
    final labelTop = math.max(4.0, y - pinSize - 26);
    return [
      if (highlighted)
        Positioned(
          left: labelLeft,
          top: labelTop,
          width: labelWidth,
          child: Center(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.94),
                borderRadius: BorderRadius.circular(10),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x22000000),
                    blurRadius: 6,
                    offset: Offset(0, 2),
                  ),
                ],
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                child: Text(
                  marker.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.manrope(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
              ),
            ),
          ),
        ),
      Positioned(
        left: x - pinSize / 2,
        top: y - pinSize,
        child: Semantics(
          label: marker.label,
          button: onMarkerTap != null,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: onMarkerTap == null ? null : () => onMarkerTap!(index),
            child: Icon(
              Icons.location_on_rounded,
              size: pinSize,
              color: color,
              shadows: const [
                Shadow(
                  color: Color(0x55000000),
                  blurRadius: 5,
                  offset: Offset(0, 2),
                ),
              ],
            ),
          ),
        ),
      ),
    ];
  }
}
