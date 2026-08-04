#!/usr/bin/env bash
# Sync your Google Chrome profile into Chrome-CDP for Playwright.
# Chrome must be fully quit first (profile files are locked while running).
set -euo pipefail

SRC="${HOME}/Library/Application Support/Google/Chrome"
DST="${HOME}/Library/Application Support/Google/Chrome-CDP"

echo "Quitting Google Chrome (profile sync requires it closed)..."
osascript -e 'tell application "Google Chrome" to quit' >/dev/null 2>&1 || true
for _ in $(seq 1 30); do
  pgrep -xq "Google Chrome" || break
  sleep 0.5
done
if pgrep -xq "Google Chrome"; then
  pkill -x "Google Chrome" 2>/dev/null || true
  sleep 1
fi
if pgrep -xq "Google Chrome"; then
  echo "Chrome is still running. Quit it fully (Cmd+Q), then re-run." >&2
  exit 1
fi

echo "Syncing login profile to:"
echo "  $DST"
mkdir -p "$DST"
rsync -a --delete \
  --exclude='Singleton*' \
  --exclude='LockFile' \
  --exclude='RunningChromeVersion' \
  --exclude='ChromeFeatureState' \
  --exclude='ShaderCache' \
  --exclude='GrShaderCache' \
  --exclude='GraphiteDawnCache' \
  --exclude='BrowserMetrics' \
  --exclude='Crashpad' \
  --exclude='**/Cache/**' \
  --exclude='**/Code Cache/**' \
  --exclude='**/GPUCache/**' \
  "$SRC/" "$DST/"

echo "Done. Next: npm run extract:sample   (or npm run extract)"
