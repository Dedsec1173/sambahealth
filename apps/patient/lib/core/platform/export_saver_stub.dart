import 'package:flutter/services.dart';

/// Save an export on a platform without a browser download.
///
/// Returns `true` when a file was written. Mobile clients cannot write a
/// user-visible file without another dependency, so the full export is copied
/// to the clipboard and the UI explains how to keep it.
Future<bool> saveExportFile({
  required String filename,
  required String content,
  required String mimeType,
}) async {
  await Clipboard.setData(ClipboardData(text: content));
  return false;
}
