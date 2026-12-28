import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

Future<Uint8List> compressImageBytes(Uint8List bytes,
    {int maxDim = 900, int quality = 80}) async {
  try {
    final blob = web.Blob(<JSAny>[bytes.toJS].toJS);
    final url = web.URL.createObjectURL(blob);
    try {
      final img = web.HTMLImageElement();
      final loaded = Completer<void>();

      img.onload = ((web.Event e) {
        if (!loaded.isCompleted) loaded.complete();
      }).toJS;
      img.onerror = ((web.Event e) {
        if (!loaded.isCompleted) {
          loaded.completeError('Failed to load image');
        }
      }).toJS;

      img.src = url;
      await loaded.future;

      var w = img.naturalWidth;
      var h = img.naturalHeight;
      if (w <= maxDim && h <= maxDim && bytes.length <= 900 * 1024) {
        return bytes;
      }

      if (w > h) {
        if (w > maxDim) {
          h = (h * maxDim / w).round();
          w = maxDim;
        }
      } else {
        if (h > maxDim) {
          w = (w * maxDim / h).round();
          h = maxDim;
        }
      }

      final canvas = web.document.createElement('canvas') as web.HTMLCanvasElement
        ..width = w
        ..height = h;
      final ctx = canvas.getContext('2d')! as web.CanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0, w, h);

      final q = (quality / 100).clamp(0.0, 1.0);
      final dataUrl = canvas.toDataURL('image/jpeg', q.toJS);
      final b64 = dataUrl.split(',').last;
      return base64Decode(b64);
    } finally {
      web.URL.revokeObjectURL(url);
    }
  } catch (_) {
    return bytes;
  }
}
