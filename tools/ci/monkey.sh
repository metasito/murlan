#!/usr/bin/env bash
# Random taps and swipes inside the app, the same ones for the same seed.
#
#   MONKEY_EVENTS=5000 MONKEY_SEED=1 APP_ID=… RUNNER_TEMP=… bash tools/ci/monkey.sh
set -euo pipefail
[ "${MONKEY_EVENTS:-0}" != 0 ] || exit 0

echo "$MONKEY_EVENTS events from seed $MONKEY_SEED"
adb -s emulator-5554 shell monkey -p "$APP_ID" -s "$MONKEY_SEED" --throttle 100 --pct-syskeys 0 -v "$MONKEY_EVENTS" \
  | tee "$RUNNER_TEMP/monkey.txt" || true
# Its exit status is the number of the event it died on, cut to a byte: 0 for event 256.
grep -q "Monkey finished" "$RUNNER_TEMP/monkey.txt" ||
  { echo "::error::The app crashed or hung under random input; seed $MONKEY_SEED repeats it."; exit 1; }
