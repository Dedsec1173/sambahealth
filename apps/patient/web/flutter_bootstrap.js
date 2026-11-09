{{flutter_js}}
{{flutter_build_config}}

_flutter.loader.load({
  config: {
    // Keep engine fallback glyph downloads same-origin. The files are copied
    // from web/flutter-fallbacks and cached by sw.js.
    fontFallbackBaseUrl: '/flutter-fallbacks/',
  },
});
