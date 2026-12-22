#!/usr/bin/env bash
# Files a red scheduled run in the tracker: one open issue per title, commented on by every later red run.
#
#   GH_TOKEN=… GH_REPO=… bash tools/ci/report-to-tracker.sh <title> <body file> <label>…
#   GH_TOKEN=… GH_REPO=… bash tools/ci/report-to-tracker.sh --close <title> <body file> <label>
#
# The first label finds the open issue; every label goes on a new one. `--close` is the green run's:
# it comments on the open issue and closes it, and does nothing when there is none.
set -euo pipefail

close=
if [ "$1" = --close ]; then close=1; shift; fi
title="$1"
body="$2"
key="$3"
shift 2

open=$(gh issue list --label "$key" --state open --limit 100 --json number,title \
  | jq -r --arg title "$title" 'map(select(.title == $title)) | .[0].number // empty')
if [ -n "$close" ]; then
  [ -z "$open" ] || { gh issue comment "$open" --body-file "$body"; gh issue close "$open"; }
elif [ -n "$open" ]; then
  gh issue comment "$open" --body-file "$body"
else
  labels=()
  for label in "$@"; do labels+=(--label "$label"); done
  gh issue create --title "$title" "${labels[@]}" --body-file "$body"
fi
