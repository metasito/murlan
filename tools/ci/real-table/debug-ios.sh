#!/usr/bin/env bash
# debug-ios.sh <out dir> <dir of builds> <build>…: drives .maestro/_recycling.yaml and an exchange through each Debug build on $SIMULATOR_UDID.
# `before` has to die of a view given back wrongly, or the walk proves nothing; `now` has to live and to end the walk.
set -uo pipefail
out=$1; builds=$2; shift 2
flows="$(cd "$(dirname "$0")/../../.." && pwd)/.maestro"
reports="$HOME/Library/Logs/DiagnosticReports"
broken="Attempt to (un)?mount|Assertion failure|Terminating app due to uncaught exception"
failed=0

for build in "$@"; do
  dir="$out/$build"
  mkdir -p "$dir"
  touch "$dir/since"
  xcrun simctl terminate "$SIMULATOR_UDID" "$APP_ID" 2>/dev/null
  xcrun simctl uninstall "$SIMULATOR_UDID" "$APP_ID"
  xcrun simctl install "$SIMULATOR_UDID" "$builds/$build/$APP_EXE.app" || exit 1
  xcrun simctl spawn "$SIMULATOR_UDID" log stream --style compact --predicate "process == \"$APP_EXE\"" > "$dir/app.log" 2>&1 &
  log=$!
  maestro --device "$SIMULATOR_UDID" test -e MAESTRO_APP_ID="$APP_ID" --debug-output "$dir/maestro" "$flows/_recycling.yaml" "$flows/exchange-phase.yaml" > "$dir/maestro.txt" 2>&1 &
  walk=$!
  while kill -0 "$walk" 2>/dev/null; do
    if grep -qaE "$broken" "$dir/app.log"; then sleep 5; kill "$walk" 2>/dev/null; break; fi
    sleep 2
  done
  wait "$walk"; walked=$?
  xcrun simctl io "$SIMULATOR_UDID" screenshot "$dir/end.png" > /dev/null 2>&1
  # The host writes a crash report some seconds after the crash.
  sleep 15
  kill "$log" 2>/dev/null
  find "$reports" -name "$APP_EXE*.ips" -newer "$dir/since" -exec cp {} "$dir/" \; 2>/dev/null
  told=$(grep -aE "$broken" "$dir/app.log" | head -5)
  crash=$(find "$dir" -maxdepth 1 -name '*.ips' | head -1)
  tail -25 "$dir/maestro.txt"
  printf '%s: walk ended %s\n%s\n%s\n' "$build" "$walked" "${told:-no assertion}" "${crash:-no crash report}"
  if [ "$build" = before ]; then
    grep -qa "Attempt to unmount a view" "$dir/app.log" "$dir"/*.ips 2>/dev/null || { echo "::error::before did not die of a view given back wrongly, so now's walk proves nothing."; failed=1; }
  elif [ -n "$told$crash" ] || [ "$walked" != 0 ]; then
    echo "::error::$build crashed, or did not end the walk."
    failed=1
  fi
done
exit $failed
