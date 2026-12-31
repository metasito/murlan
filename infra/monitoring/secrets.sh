#!/usr/bin/env bash
# On the server, as root: copies the two secrets monitoring reads out of the running app into
# root-only storage. Run again after METRICS_TOKEN or RESEND_API_KEY changes, and on a new server
# before coolify-monitoring.mjs.
set -euo pipefail

dir=/etc/murlan/monitoring
app=$(docker ps -q --filter label=coolify.type=application --filter label=coolify.resourceName=murlan | head -1)
[ -n "$app" ] || { echo "secrets: the app is not running" >&2; exit 1; }
install -d -m 700 "$dir"
for pair in METRICS_TOKEN:metrics-token RESEND_API_KEY:resend-key; do
  value=$(docker exec "$app" printenv "${pair%:*}") || value=
  [ -n "$value" ] || { echo "secrets: the app has no ${pair%:*}" >&2; exit 1; }
  file=$dir/${pair#*:}
  # A directory is what Docker leaves where a mounted file was missing.
  [ ! -d "$file" ] || { echo "secrets: $file is a directory: delete it by hand, then run again" >&2; exit 1; }
  printf %s "$value" > "$file"
  chown 65534:65534 "$file"
  chmod 400 "$file"
done
echo "secrets: written to $dir"
