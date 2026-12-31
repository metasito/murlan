#!/usr/bin/env bash
# Creates the project, Postgres, Valkey and the app in Coolify through its API, per
# deploy/runtime.json. Safe to run again: what exists by name is left alone, and an env
# variable that is set is never overwritten.
#
#   COOLIFY_URL=http://localhost:8000 COOLIFY_TOKEN=... DOMAIN=play.example.com \
#   IMAGE=ghcr.io/metasito/murlan TAG=... bash infra/coolify-resources.sh
#
# Optional: TUNNEL_TOKEN (creates the cloudflared service), RESEND_API_KEY with MAIL_FROM (the
# game's mail and Coolify's alert mail). It also makes Traefik trust the tunnel's forwarded
# addresses.
#
# The token needs read, read:sensitive (to read the database URLs), write and deploy.
set -euo pipefail

: "${COOLIFY_URL:?}" "${COOLIFY_TOKEN:?}" "${DOMAIN:?}" "${IMAGE:?}" "${TAG:?}"
runtime="$(dirname "$0")/../deploy/runtime.json"
pg_image=$(jq -r .postgresImage "$runtime")
kv_image="valkey/valkey:$(jq -r .keyValue.major "$runtime")-alpine"
kv_conf=$(jq -r '.keyValue | "maxmemory-policy \(.maxmemoryPolicy)\nmaxmemory \(.maxmemoryMb)mb"' "$runtime")
grace=$(jq -r '.sigtermGraceMs / 1000 | ceil + 3' "$runtime")

api() { # method path [json]
  local out
  # Callers capture stdout, so Coolify's reason for a refusal has to go to stderr.
  out=$(curl --fail-with-body -sS -X "$1" "$COOLIFY_URL/api/v1$2" \
    -H "Authorization: Bearer $COOLIFY_TOKEN" -H "Accept: application/json" \
    -H "Content-Type: application/json" ${3:+--data "$3"}) || { echo "$1 $2: $out" >&2; return 1; }
  printf '%s\n' "$out"
}
# uuid of the item named $2 in the list at $1, or nothing.
find_uuid() { api GET "$1" | jq -r --arg n "$2" '[.[] | select(.name == $n) | .uuid][0] // empty'; }

server=$(api GET /servers | jq -r '.[0].uuid')
project=$(find_uuid /projects murlan)
[ -n "$project" ] || project=$(api POST /projects '{"name":"murlan"}' | jq -r .uuid)
base=$(jq -n --arg s "$server" --arg p "$project" '{server_uuid:$s, project_uuid:$p, environment_name:"production"}')

# Coolify refuses tag@digest, and picks the data directory from the tag when it creates the
# database: create by tag, then pin the digest, then start.
pg_tagged=${pg_image%@*}
postgres=$(find_uuid /databases murlan-postgres)
[ -n "$postgres" ] || postgres=$(api POST /databases/postgresql "$(jq --arg i "$pg_tagged" \
  '. + {name:"murlan-postgres", image:$i, postgres_db:"murlan", instant_deploy:false}' <<<"$base")" | jq -r .uuid)
db=$(api GET "/databases/$postgres")
# Still on the bare tag: new, or a run that stopped here.
if [ "$(jq -r .image <<<"$db")" = "$pg_tagged" ]; then
  api PATCH "/databases/$postgres" "$(jq -n --arg i "${pg_tagged%:*}@${pg_image#*@}" '{image:$i}')" >/dev/null
fi
# Asked separately, so a run that stopped between the pin and the start still starts it. Coolify
# refuses to start a running database.
[[ $(jq -r .status <<<"$db") == running* ]] || api POST "/databases/$postgres/start" >/dev/null

valkey=$(find_uuid /databases murlan-valkey)
[ -n "$valkey" ] || valkey=$(api POST /databases/redis "$(jq --arg i "$kv_image" --arg c "$kv_conf" \
  '. + {name:"murlan-valkey", image:$i, redis_conf:($c | @base64), instant_deploy:true}' <<<"$base")" | jq -r .uuid)
# A store without the settings has no memory limit.
if [ -z "$(api GET "/databases/$valkey" | jq -r '.redis_conf // empty')" ]; then
  api PATCH "/databases/$valkey" "$(jq -n --arg c "$kv_conf" '{redis_conf:($c | @base64)}')" >/dev/null
  api POST "/databases/$valkey/restart" >/dev/null
  echo "set the Valkey limit and restarted it"
fi

# Coolify's local dumps, for quick recovery. The off-server backup is install-backups.sh.
if [ "$(api GET "/databases/$postgres/backups" | jq length)" = 0 ]; then
  api POST "/databases/$postgres/backups" \
    '{"frequency":"hourly","enabled":true,"database_backup_retention_amount_locally":72}' >/dev/null
  echo "scheduled hourly dumps"
fi

# No published port, custom name or IP (each makes a deploy stop the old container first).
# The health check must be on: with it off, Coolify calls a "Docker Image" app healthy at once
# and stops the old container, whatever the image's HEALTHCHECK says.
app=$(find_uuid /applications murlan)
[ -n "$app" ] || app=$(api POST /applications/dockerimage "$(jq --arg i "$IMAGE" --arg t "$TAG" \
  --arg d "https://$DOMAIN" --argjson g "$grace" \
  '. + {name:"murlan", docker_registry_image_name:$i, docker_registry_image_tag:$t, ports_exposes:"5000",
        domains:$d, is_force_https_enabled:false, stop_grace_period:$g,
        health_check_enabled:true, health_check_type:"cmd", health_check_command:"node /app/scripts/health.mjs",
        health_check_interval:5, health_check_timeout:3, health_check_retries:12, health_check_start_period:30,
        autogenerate_domain:false, instant_deploy:false}' <<<"$base")" | jq -r .uuid)

internal_url() {
  local url
  url=$(api GET "/databases/$1" | jq -r '.internal_db_url // empty')
  [ -n "$url" ] || { echo "no internal_db_url: the token needs read:sensitive" >&2; exit 1; }
  echo "$url"
}
database_url=$(internal_url "$postgres")
redis_url=$(internal_url "$valkey")
existing=$(api GET "/applications/$app/envs" | jq -r '.[].key')

set_env() { # key value
  grep -qx "$1" <<<"$existing" && return 0
  api POST "/applications/$app/envs" "$(jq -n --arg k "$1" --arg v "$2" '{key:$k, value:$v, is_literal:true}')" >/dev/null
  echo "set $1"
}
separator='?'
[[ $database_url == *\?* ]] && separator='&'
set_env DATABASE_URL "${database_url}${separator}sslmode=disable"
set_env DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK 1
set_env REDIS_URL "$redis_url"
set_env REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK 1
set_env PUBLIC_HOST "$DOMAIN"
for secret in SESSION_COOKIE_SECRET SOCKET_TICKET_SECRET RATE_LIMIT_SECRET METRICS_TOKEN; do
  set_env "$secret" "$(openssl rand -hex 32)"
done

describe() { api PATCH "$1" "$(jq -n --arg d "$2" '{description:$d}')" >/dev/null; }
describe "/applications/$app" "The game - web, API and live matches. Released by the GitHub Release workflow, never by hand here."
describe "/databases/$postgres" "Accounts, results, history. The record. Hourly dumps, kept on this server only."
describe "/databases/$valkey" "Live matches and messages between instances. noeviction, not backed up by design."

if [ -n "${TUNNEL_TOKEN:-}" ]; then
  tunnel=$(find_uuid /services cloudflared)
  [ -n "$tunnel" ] || tunnel=$(api POST /services "$(jq '. + {name:"cloudflared", type:"cloudflared", instant_deploy:false}' <<<"$base")" | jq -r .uuid)
  # Asked separately, so a run that stopped after creating it still gives it the token and starts it.
  if [[ $(api GET "/services/$tunnel" | jq -r '.status // empty') != running* ]]; then
    api PATCH "/services/$tunnel/envs" "$(jq -n --arg v "$TUNNEL_TOKEN" '{key:"CLOUDFLARE_TUNNEL_TOKEN", value:$v}')" >/dev/null
    api POST "/services/$tunnel/start" >/dev/null
  fi
  describe "/services/$tunnel" "The only way in from the internet, a Cloudflare tunnel to Traefik. Manage at one.dash.cloudflare.com"
fi

if [ -n "${RESEND_API_KEY:-}" ]; then
  : "${MAIL_FROM:?the address mail is sent from}"
  set_env RESEND_API_KEY "$RESEND_API_KEY"
  set_env MAIL_FROM_ADDRESS "$MAIL_FROM"
  api PATCH /notifications/email "$(jq -n --arg k "$RESEND_API_KEY" --arg f "$MAIL_FROM" '{resend_enabled:true,
    resend_api_key:$k, resend_from_address:$f, resend_from_name:"Murlan Server",
    deployment_failure_email_notifications:true, backup_failure_email_notifications:true,
    scheduled_task_failure_email_notifications:true, server_disk_usage_email_notifications:true,
    server_unreachable_email_notifications:true, restart_limit_reached_email_notifications:true,
    docker_cleanup_failure_email_notifications:true}')" >/dev/null
  echo "Coolify mails failures. Send the test mail from Notifications."
fi

# Behind the tunnel every player would otherwise share one address (OPERATIONS.md, step 6).
# Safe only while no port is open to the internet. Changed through the API: Coolify rewrites the
# proxy's file from its own copy on every restart.
proxy=$(api GET "/servers/$server/proxy" | jq -r '.configuration // empty')
[ -n "$proxy" ] || { echo "Coolify has no proxy configuration yet: start the proxy (Servers > Proxy), then run again" >&2; exit 1; }
if ! grep -q forwardedHeaders.trustedIPs <<<"$proxy"; then
  proxy=$(sed -E "s#^( *)- '--entrypoints\.http\.address=:80'#&\n\1- '--entrypoints.http.forwardedHeaders.trustedIPs=127.0.0.1/32,10.0.0.0/8,172.16.0.0/12,fd00::/8'#" <<<"$proxy")
  grep -q forwardedHeaders.trustedIPs <<<"$proxy" || { echo "add the trustedIPs line to the proxy by hand: --entrypoints.http.forwardedHeaders.trustedIPs" >&2; exit 1; }
  api PUT "/servers/$server/proxy/configuration" "$(jq -n --arg c "$proxy" '{configuration:$c}')" >/dev/null
  api POST "/servers/$server/proxy/restart" >/dev/null
  echo "Traefik now trusts the tunnel"
fi

echo "Coolify resources are in place. App uuid (for releases): $app"
