#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FLUTTER_VERSION="${FLUTTER_VERSION:-3.35.5}"
FLUTTER_HOME="${FLUTTER_HOME:-$HOME/flutter-sdk/flutter}"

if ! command -v flutter >/dev/null 2>&1; then
  if [ ! -x "$FLUTTER_HOME/bin/flutter" ]; then
    echo "Installing Flutter $FLUTTER_VERSION..."
    mkdir -p "$(dirname "$FLUTTER_HOME")"
    curl -fsSL "https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz" \
      -o /tmp/flutter-netlify.tar.xz
    tar -xf /tmp/flutter-netlify.tar.xz -C "$(dirname "$FLUTTER_HOME")"
  fi
  export PATH="$FLUTTER_HOME/bin:$PATH"
fi

flutter config --no-analytics >/dev/null
flutter config --enable-web >/dev/null
flutter precache --web >/dev/null

cd apps/patient
flutter pub get

API_DEFINE=()
if [ -n "${SAMBA_API:-}" ]; then
  echo "Building with SAMBA_API=$SAMBA_API"
  API_DEFINE=(--dart-define="SAMBA_API=$SAMBA_API")
else
  echo "SAMBA_API not set. Web build will use runtime host heuristics / Profile setting."
fi

flutter build web --release --no-web-resources-cdn "${API_DEFINE[@]}"

# Content-hash the entrypoint so the exact URL can be cached as immutable.
node ../../scripts/fingerprint-web-build.mjs build/web
# Version the PWA cache from the same entrypoint, then stamp the worker.
node ../../scripts/stamp-pwa.mjs build/web

# SPA fallback for Netlify when netlify.toml redirects are not enough
cp web/_redirects build/web/_redirects
cp web/_headers build/web/_headers 2>/dev/null || true

echo "Netlify publish dir ready: apps/patient/build/web"
