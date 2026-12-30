#!/usr/bin/env bash
# Creates the project, Postgres, Valkey and the app in Coolify through its API, per
# deploy/runtime.json. Safe to run again: what exists by name is left alone, and an env
# variable that is set is never overwritten.
#
#   COOLIFY_URL=http://100.x.y.z:8000 COOLIFY_TOKEN=... DOMAIN=play.example.com \
#   IMAGE=ghcr.io/metasito/murlan TAG=... bash infra/coolify-resources.sh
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

echo "Coolify resources are in place. App uuid (for releases): $app"
