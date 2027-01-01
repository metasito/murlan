#!/usr/bin/env bash
# ios.sh <out dir> <dir of builds> [build,…]: plays the `realTable` bench in each build on $SIMULATOR_UDID, then profiles `now`.
# Without a list it plays `before` against `now`; with one, once in each and in the first again, filming the screen from the fifth round.
set -uo pipefail
out=$1; builds=$2; arms=${3:-}
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
mkdir -p "$out"
failed=0

# limit <seconds> <command…>: macOS has no `timeout`.
limit() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }

# stop <signal> <pid>: ten seconds to go by itself.
stop() {
  kill "-$1" "$2" 2>/dev/null
  for _ in {1..20}; do kill -0 "$2" 2>/dev/null || break; sleep 0.5; done
  kill -9 "$2" 2>/dev/null
  wait "$2" 2>/dev/null
}

aim() {
  node -e '
    const fs = require("fs"), file = process.argv[1] + "/EXConstants.bundle/app.config";
    const config = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify({ ...config, extra: { ...config.extra, benchHost: "127.0.0.1", benchOnly: process.argv.slice(2) } }));
  ' "$@"
}

app_of() { echo "$builds/$1/$APP_EXE.app"; }

start() {
  limit 20 xcrun simctl terminate "$SIMULATOR_UDID" "$APP_ID" 2>/dev/null
  limit 60 xcrun simctl uninstall "$SIMULATOR_UDID" "$APP_ID"
  limit 120 xcrun simctl install "$SIMULATOR_UDID" "$1"
  node "$root/scripts/bench/diagnostics-collector.mjs" "$2" > "$out/collector.log" 2>&1 &
  collector=$!
  for _ in {1..40}; do curl -sf -m 2 http://127.0.0.1:5099/ > /dev/null && break; sleep 0.5; done
  limit 60 xcrun simctl launch "$SIMULATOR_UDID" "$APP_ID" -AppleLanguages "(sq)" -AppleLocale sq_AL
}

ended() { grep -q '"k":"run".*"phase":"end"' "$1" 2>/dev/null; }

play() {
  local record="$out/ios.$1.$2.ndjson" film= most=420
  [ -z "$arms" ] || most=320
  start "$(app_of "$1")" "$record"
  python3 "$here/threads.py" "$out/ios.$1.$2.threads.ndjson" "$APP_EXE\.app/|backboardd|SimRenderServer|SimMetalHost" &
  local sampler=$! until=$((SECONDS + most))
  until ended "$record"; do
    [ -e "$out/ios.$1.$2.png" ] || ! grep -q '"name":"bomb"' "$record" 2>/dev/null || limit 15 xcrun simctl io "$SIMULATOR_UDID" screenshot "$out/ios.$1.$2.png" > /dev/null 2>&1
    if [ -n "$arms" ] && [ -z "$film" ] && grep -q '"k":"run"' "$record" 2>/dev/null; then
      # A script's background jobs ignore the interrupt that ends a film, unless job control is on.
      set -m
      xcrun simctl io "$SIMULATOR_UDID" recordVideo --codec h264 --force "$out/ios.$1.$2.mp4" > "$out/film.log" 2>&1 &
      film=$!
      echo "ios.$1.$2 film asked for at wall $(node -p "Date.now()")" | tee -a "$out/films.txt"
      set +m
    fi
    [ $SECONDS -lt $until ] || { echo "::error::ios.$1.$2 never ended."; failed=1; break; }
    sleep 1
  done
  [ -z "$film" ] || stop INT "$film"
  stop TERM "$sampler"
  stop TERM "$collector"
  echo "::group::ios.$1.$2 words"
  grep -hE '"k":"(word|round|moment|scenario|crash)"' "$record"
  echo "::endgroup::"
  limit 60 xcrun simctl spawn "$SIMULATOR_UDID" log show --last 6m --style compact --predicate "process == \"$APP_EXE\" AND (eventMessage CONTAINS[c] \"image\" OR eventMessage CONTAINS[c] \"webp\")" > "$out/ios.$1.$2.images.log" 2>&1
  echo "ios.$1.$2 done"
}

if [ -n "$arms" ]; then
  read -ra list <<< "${arms//,/ }"
  for arm in "${list[@]}"; do aim "$(app_of "$arm")" playWords; done
  sleep 20
  for arm in "${list[@]}"; do play "$arm" 0; done
  play "${list[0]}" 1
  exit $failed # TEMPORARY #2528: nothing here is profiled.
else
  aim "$(app_of before)" realTable; aim "$(app_of now)" realTable surfaceProof
  sleep 20
  play before 0; play now 0; play now 1; play before 1
fi

for template in "Animation Hitches" "Metal System Trace"; do
  name="${template// /-}"
  start "$(app_of now)" "$out/profile.log"
  sleep 14
  pid=$(pgrep -x "$APP_EXE" | head -1)
  [ -e "$out/sample-app.txt" ] || limit 60 sample "$pid" 10 1 -mayDie -file "$out/sample-app.txt" > /dev/null 2>&1
  limit 90 xcrun xctrace record --template "$template" --device "$SIMULATOR_UDID" --attach "$APP_EXE" --time-limit 12s --output "$out/$name.trace" > "$out/$name.txt" 2>&1
  limit 60 xcrun xctrace export --input "$out/$name.trace" --toc > "$out/$name.toc.xml" 2>> "$out/$name.txt"
  for schema in $(grep -oE 'schema="[a-z-]*(hitch|gpu|display|frame)[a-z-]*"' "$out/$name.toc.xml" | cut -d'"' -f2 | sort -u | head -12); do
    limit 60 xcrun xctrace export --input "$out/$name.trace" --xpath "/trace-toc/run/data/table[@schema=\"$schema\"]" > "$out/$name.$schema.xml" 2>> "$out/$name.txt"
  done
  rm -rf "$out/$name.trace"
  stop TERM "$collector"
done
exit $failed
