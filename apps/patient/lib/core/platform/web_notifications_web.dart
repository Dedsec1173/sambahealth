import 'dart:js_interop';

import 'package:web/web.dart' as web;

/// Ask the browser for notification permission: "granted", "denied" or
/// "unavailable" when the browser has no Notification API.
Future<String> requestBrowserNotificationPermission() async {
  try {
    final current = web.Notification.permission;
    if (current == 'granted') return 'granted';
    if (current == 'denied') return 'denied';
    final result = await web.Notification.requestPermission().toDart;
    return result.toDart;
  } catch (_) {
    return 'unavailable';
  }
}
