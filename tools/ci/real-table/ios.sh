#!/usr/bin/env bash
# ios.sh <out dir> <before.app> <now.app>: plays the `realTable` bench in each build in turn on $SIMULATOR_UDID, then profiles the second.
set -uo pipefail
out=$1; before=$2; now=$3
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
mkdir -p "$out"
failed=0

aim() {
  node -e '
    const fs = require("fs"), file = process.argv[1] + "/EXConstants.bundle/app.config";
    const config = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify({ ...config, extra: { ...config.extra, benchHost: "127.0.0.1", benchOnly: process.argv.slice(2) } }));
  ' "$@"
}

start() {
  xcrun simctl terminate "$SIMULATOR_UDID" "$APP_ID" 2>/dev/null
  xcrun simctl uninstall "$SIMULATOR_UDID" "$APP_ID"
  xcrun simctl install "$SIMULATOR_UDID" "$1"
  node "$root/scripts/diagnostics-collector.mjs" "$2" > "$out/collector.log" 2>&1 &
  collector=$!
  until curl -sf http://127.0.0.1:5099/ > /dev/null; do sleep 0.5; done
  xcrun simctl launch "$SIMULATOR_UDID" "$APP_ID"
}

ended() { grep -q '"k":"run".*"phase":"end"' "$1" 2>/dev/null; }

play() {
  local record="$out/ios.$2.$3.ndjson"
  start "$1" "$record"
  python3 "$here/threads.py" "$out/ios.$2.$3.threads.ndjson" "$APP_EXE\.app/|backboardd|SimRenderServer|SimMetalHost" &
  local sampler=$! i=0
  until ended "$record"; do
    i=$((i + 1))
    [ -e "$out/ios.$2.$3.png" ] || ! grep -q '"name":"bomb"' "$record" 2>/dev/null || xcrun simctl io "$SIMULATOR_UDID" screenshot "$out/ios.$2.$3.png" > /dev/null 2>&1
    [ $i -lt 420 ] || { echo "::error::ios.$2.$3 never ended."; failed=1; break; }
    sleep 1
  done
  kill "$sampler" "$collector"
  wait "$sampler" "$collector" 2>/dev/null
  echo "ios.$2.$3 done"
}

aim "$before" realTable; aim "$now" realTable surfaceProof
sleep 20
play "$before" before 0; play "$now" now 0; play "$now" now 1; play "$before" before 1

export SIMCTL_CHILD_MTL_HUD_ENABLED=1 SIMCTL_CHILD_MTL_HUD_LOGGING_ENABLED=1
start "$now" "$out/profile.log"
sleep 14
pid=$(pgrep -x "$APP_EXE" | head -1)
sample "$pid" 20 1 -mayDie -file "$out/sample-app.txt" > /dev/null 2>&1
sleep 20
for template in "Animation Hitches" "Metal System Trace" "Time Profiler"; do
  name="${template// /-}"
  xcrun xctrace record --template "$template" --attach "$pid" --time-limit 12s --output "$out/$name.trace" > "$out/$name.txt" 2>&1
  xcrun xctrace export --input "$out/$name.trace" --toc > "$out/$name.toc.xml" 2>> "$out/$name.txt"
  rm -rf "$out/$name.trace"
done
xcrun simctl spawn "$SIMULATOR_UDID" log show --last 3m --style compact --predicate 'eventMessage CONTAINS[c] "metal-HUD"' > "$out/metal-hud.txt" 2>&1
kill "$collector"
exit $failed
