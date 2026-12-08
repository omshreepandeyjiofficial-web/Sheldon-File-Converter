#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_IMAGE="$(find "$SCRIPT_DIR" "$SCRIPT_DIR/release" -maxdepth 1 -type f -name 'Sheldon-File-Converter-*.AppImage' -print -quit 2>/dev/null || true)"

if [[ -n "$APP_IMAGE" ]]; then
  exec "$APP_IMAGE" "$@"
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "No AppImage found. Install Node.js/npm or place the packaged AppImage next to this script." >&2
  exit 1
fi

cd "$SCRIPT_DIR"
if [[ ! -x node_modules/.bin/electron ]]; then
  echo "Desktop dependencies are missing. Run 'npm install' first, or use a packaged AppImage." >&2
  exit 1
fi

exec npm run desktop
