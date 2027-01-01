#!/usr/bin/env bash
# A booted simulator's widget and poster extensions alone hold about 7 GB of a 7 GB runner, so
# the flows page, and a tap synthesized while the runner is that starved is lost (#1378 B).
# No flow uses any of these. A daemon may be idle now, so it need only be known to launchd;
# every one, and every extension running now, must be gone before the app is installed.
#
#   SIMULATOR_UDID=… bash tools/ci/stop-simulator-services.sh
set -e

SERVICES="com.apple.apsd com.apple.chronod com.apple.PosterBoard com.apple.siriactionsd com.apple.mediaanalysisd \
  com.apple.photoanalysisd com.apple.healthd com.apple.healthappd com.apple.intelligenceplatformd \
  com.apple.mobileassetd com.apple.fitnessintelligenced com.apple.fitnesscoachingd \
  com.apple.amsengagementd com.apple.suggestd com.apple.email.maild com.apple.icloudmailagent \
  com.apple.remindd com.apple.nanotimekitcompaniond com.apple.homed com.apple.weatherd \
  com.apple.ScreenTimeAgent com.apple.siriinferenced"
EXTENSIONS='simruntime/.*\.appex/'

pid_of() { printf '%s\n' "$listed" | awk -v label="$1" '$3 == label && $1 != "-" { print $1 }'; }
listed=$(xcrun simctl spawn "$SIMULATOR_UDID" launchctl list)
pids=""
for label in $SERVICES; do
  printf '%s\n' "$listed" | awk -v label="$label" '$3 == label { found = 1 } END { exit !found }' ||
    { echo "::error::The simulator has no $label to stop."; exit 1; }
  pids="$pids $(pid_of "$label")"
done
extensions=$(pgrep -f "$EXTENSIONS" | tr '\n' ' ')
[ -n "$extensions" ] || { echo "::error::The simulator runs no app extension to stop."; exit 1; }
pids="$pids $extensions"
stoppers=""
for label in $SERVICES; do
  (
    xcrun simctl spawn "$SIMULATOR_UDID" launchctl disable "system/$label"
    xcrun simctl spawn "$SIMULATOR_UDID" launchctl bootout "system/$label" || :
  ) &
  stoppers="$stoppers $!"
done
for stopper in $stoppers; do wait "$stopper"; done
pkill -f "$EXTENSIONS" || :
for _ in $(seq 1 30); do
  alive=""
  for pid in $pids; do kill -0 "$pid" 2> /dev/null && alive="$alive $pid"; done
  listed=$(xcrun simctl spawn "$SIMULATOR_UDID" launchctl list)
  for label in $SERVICES; do [ -z "$(pid_of "$label")" ] || alive="$alive $label"; done
  [ -z "$alive" ] && { echo "Stopped$pids."; exit 0; }
  sleep 1
done
for pid in $alive; do ps -o pid=,command= -p "$pid" 2> /dev/null || :; done
echo "::error::Still running after being stopped:$alive"
exit 1
