#!/usr/bin/env bash
# Photographs the gallery (tools/ci/gallery.mjs) on the emulator as the flows left it, then as a small phone of
# 360x640 dp. Both are tried before either failure counts.
#
#   GALLERY=true APP_ID=… RUNNER_TEMP=… bash tools/ci/android-gallery.sh
set -euo pipefail
[ "${GALLERY:-}" = true ] || exit 0

photograph() {
  node tools/ci/gallery.mjs flow "$1" > .maestro/_gallery.yaml
  local status=0
  maestro --device emulator-5554 test -e MAESTRO_APP_ID="$APP_ID" .maestro/_gallery.yaml || status=1
  node tools/ci/gallery.mjs collect "$1" "$HOME/.maestro/tests" "$RUNNER_TEMP/gallery" || status=1
  return $status
}

status=0
photograph android-phone || status=1
adb -s emulator-5554 shell wm size 720x1280
adb -s emulator-5554 shell wm density 320
photograph android-small || status=1
exit $status
