#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v flutter >/dev/null 2>&1; then
  echo "Flutter is not in PATH. Install Flutter then retry."
  exit 1
fi

echo "Building patient web..."
(
  cd apps/patient
  flutter build web --release --no-web-resources-cdn
)

echo "Starting shared API + patient web on http://localhost:8080"
node backend/server.mjs
