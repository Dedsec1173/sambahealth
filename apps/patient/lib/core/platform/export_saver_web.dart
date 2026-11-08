import 'dart:convert';
import 'dart:js_interop';

import 'package:web/web.dart' as web;

/// Save an export as a downloaded file in the browser.
Future<bool> saveExportFile({
  required String filename,
  required String content,
  required String mimeType,
}) async {
  final bytes = utf8.encode(content);
  final blob = web.Blob(
    <web.BlobPart>[bytes.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  final url = web.URL.createObjectURL(blob);
  final anchor = web.HTMLAnchorElement()
    ..href = url
    ..download = filename
    ..style.display = 'none';
  web.document.body?.append(anchor);
  anchor.click();
  anchor.remove();
  web.URL.revokeObjectURL(url);
  return true;
}
