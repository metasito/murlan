# Deploy runbook

> **Host status:** Replit is no longer the host, and the next one is undecided
> (`docs/adr/0006-the-host-is-no-longer-replit.md`, #1107). This file keeps only what holds on
> any host — the database procedure, the env contract, the app-store build numbers and what a
> native build needs. Every step that depended on Replit specifically (the shell, the Deploy
> button, the Scheduled Deployment, redeploying a previous build) is cut to a stub below, to be
> rewritten once #1107 lands.

## Before a destructive schema change

A destructive `db:push` — a rename, a drop, a new unique index over data that may already
collide — is not undone by `ensureSchema()`'s additive boot-time DDL. Do this every time, on
whatever host is current:

1 — Back up. **Do not proceed without this.** It is the only way back if `db:push` makes a
choice you did not intend:

```bash
npm run db:backup
```

`scripts/backup-db.mjs` shells out to `pg_dump` and refuses non-zero if it is missing, if the
dump fails, or if it exits 0 having written an empty file — the last being the one a runbook
step would otherwise trust. It writes a timestamped file under `backups/`, which is gitignored
because a dump holds every account; pass a path to put it elsewhere.

2 — Check for case-colliding usernames. `shared/schema.ts` declares
`users_username_lower_uq`, a unique index on `lower(username)`, and it is not in
`schemaDdl.ts`'s `DEDUPE_ON_BOOT` set — so unlike a handful of other indexes, boot does *not*
delete the colliding rows for you, and `CREATE UNIQUE INDEX` throws, refusing to start, if two
existing rows collide under it:

```bash
psql "$DATABASE_URL" -c \
  "SELECT lower(username), count(*) FROM users GROUP BY 1 HAVING count(*) > 1;"
```

Expected: `(0 rows)`. If not, delete the offending duplicate before continuing.

3 — Run the push, and **read what it proposes before answering**. `drizzle-kit push` has no
migration files — `shared/schema.ts` is the source of truth, and for every column or index it
can't match up it asks whether the new name is a **rename** of the old one or a brand-new one.
Answer from what the change actually is:

```bash
npm run db:push
```

Answering "create" where the intent was a rename discards the old column's data and leaves a
dead column behind; answering "rename" where the intent was a genuinely new object carries
old data onto it. If a push conflicts with existing rows (for example a new unique index over
data that already contains duplicates), the intended recovery is the reset command in the README's Database section (`ALLOW_DESTRUCTIVE=1 node scripts/reset-db.mjs --yes && npm run db:push`), not a
hand-written migration.

4 — Verify the change landed and that a second push is a no-op:

```bash
npm run db:push
```

Expected: `db:push` reports no changes detected — that is the idempotence proof, not just a
formality.

5 — Prove the built server boots against the migrated database before it serves traffic.
**Poll, do not sleep** — a fixed sleep races `ensureSchema()` applying its own statements on
top of the push, and a `curl` that runs too early reads as a false failure:

```bash
npm run expo:web:build && npm run server:build
NODE_ENV=production PORT=5051 node server_dist/index.mjs > /tmp/boot.log 2>&1 &
for i in $(seq 1 60); do curl -fsS http://127.0.0.1:5051/health && break || sleep 1; done
cat /tmp/boot.log
kill %1
```

Expected: `{"status":"ok","db":"connected","redis":"connected", ...}` from `/health`
(`server/http/health.ts`), and the boot log shows no thrown error. `/health` answers 200 once the
server has booted whether or not Postgres answers it, so read `db` in the body, not the status.

## Moving Postgres to a new major

The major is `deploy/runtime.json`'s `postgres`; every image pin, CI's client and this machine's
`pg_dump` follow it. A dump loads into the same major or a newer one, never an older one, and
`pg_dump` refuses a server newer than itself, so the client moves first.

1 — Move the pins in one pull request: `postgres` and `postgresImage` in `deploy/runtime.json`,
`IMAGE` in `scripts/dev-stack.mjs`, and the service image in `soak.yml` and `mutation.yml`. `ci.yml`
reads its image and its client from the manifest. `postgresImage.test.ts` fails until all of them
agree, and CI runs the integration suites on the new major. Read the new release's incompatibilities
first.

2 — Rehearse, days before, against a copy:

```bash
pg_dump --version                                  # the TARGET major
DATABASE_URL="$OLD_DATABASE_URL" npm run db:backup
psql --single-transaction -v ON_ERROR_STOP=1 -f backups/murlan-<timestamp>.sql "$NEW_DATABASE_URL"
```

Then boot the built server against the copy as § Before a destructive schema change step 5 does,
with `DATABASE_URL="$NEW_DATABASE_URL"`: `ensureSchema()` must find nothing to change and `/health`
must say `"db":"connected"`. Time the dump and the restore: together they are the maintenance window.

3 — Check that `session` came across. The dump is the whole database, so it carries the table; it is
absent from `shared/schema.ts`, so a dump built from a list of tables would not:

```bash
psql "$NEW_DATABASE_URL" -c "SELECT count(*) FROM session;"
```

`ensureSchema()` creates it empty when it is missing, which signs every account out. Never drop it
under a running server.

4 — The window. Announce it, then stop every instance: a write that lands after the dump is lost.
Take the final dump, restore it into a **new, empty** database of the new major, and run
`psql "$NEW_DATABASE_URL" -c "ANALYZE;"`, since a restored database has no planner statistics.

5 — Point `DATABASE_URL` at the new database and start **one** instance. Check `/health`,
`SELECT version()`, a login with an account that existed before, one replay, and
`pg_connection_headroom` at 0 or above on `/metrics`. Then start the rest.

6 — Keep the old database running, untouched, until the new one has served a full day. Rolling back is
stopping every instance and pointing `DATABASE_URL` back at it: whatever was written since the move
is lost, and no dump of the new major will load into it. A server whose code needs the new major
(below) goes back to its previous build in the same step.

**In place, with `pg_upgrade`** — a host's own upgrade button, or a server we run. Postgres 18 and
later create clusters with data checksums on, and `pg_upgrade` refuses two clusters that disagree:
when `SHOW data_checksums` on the old one says `off`, create the new one with
`initdb --no-data-checksums`, or turn them on first with `pg_checksums --enable` while the old one is
stopped. There is no old database left to go back to, so take and rehearse the dump all the same.

**What needs 19:** the app and admin pools connect with `transaction_timeout`
(`server/store/pool.ts`), which Postgres 16 and older refuse at connect. The server does not boot
against them.

## A database from before uuid ids

Every id is a native `uuid`. A database created while ids were `varchar`, and any dump of one, holds
the old column types, and `ensureSchema()` refuses to start on it: it names the first such column.
In development nothing is worth keeping: `node scripts/dev-stack.mjs down`, then `up`.

To keep the rows, move the data and not the schema. The ids are already uuids in text, so they load
as they are. Stop every instance first.

1. Create an empty database and start one instance of the new build against it, so `ensureSchema()`
   makes the tables. Stop it once `/health` says `"db":"connected"`.
2. Copy the rows:

```bash
pg_dump --data-only --no-owner --file=data.sql "$OLD_DATABASE_URL"
psql --single-transaction -v ON_ERROR_STOP=1 -f data.sql "$NEW_DATABASE_URL"
psql "$NEW_DATABASE_URL" -c "ANALYZE;"
```

3. Compare `SELECT count(*) FROM users;` on both, then point `DATABASE_URL` at the new one.

Keep the old database untouched until the new one has proved itself: going back means the old build and
the old `DATABASE_URL` together, and loses what was played since.

`data.sql` holds every account: delete it afterwards. A backup taken before the change is restored the
same way: into a scratch database first, then these steps from there.

## Bloat

Every move rewrites its table's `active_games` row, so dead rows are normal and autovacuum clears
them. Look when the table is large for the few live rows it holds:

```bash
psql "$DATABASE_URL" -c "SELECT relname, n_live_tup, n_dead_tup, last_autovacuum,
  pg_size_pretty(pg_total_relation_size(relid)) AS size
  FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10;"
```

When `n_dead_tup` stays far above `n_live_tup` across several autovacuums, or `size` never comes
back down, rewrite the table while the server runs:

```bash
psql "$DATABASE_URL" -c "REPACK (CONCURRENTLY) active_games;"
```

It holds an exclusive lock only for the final swap, needs free disk for a second copy, a free
replication slot (`max_repack_replication_slots`) and `wal_level` at `replica` or above. Never
`VACUUM FULL` or a plain `REPACK` under a running server: both lock the table for the whole rewrite.

## Rolling back

**The database** — a change applied by `npm run db:push` is *not* undone by reverting the
code. A reverted server expects the old shape and will not find it, because the code that
wrote the new one has been rolled back but the schema it left behind has not. Restore the
pre-change dump instead:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" -f backups/murlan-<timestamp>.sql
```

One transaction, so a dump that fails partway exits non-zero and leaves the database as it was.

Restoring the dump undoes every write since it was taken, not just the schema change — any
game played, account created, or match finished in that window is gone with it. That is the
trade the dump exists to make available, not one to reach for by default.

**The code** — host-specific; § Host-specific steps. A build older than the argon2id password hash
rejects every password a login has already upgraded, so a rollback past it locks those accounts out
until they reset.

## Secrets

The server refuses to boot without these (`server/http/bootEnv.ts`):

- `DATABASE_URL` — in production it must carry an `sslmode` (`?sslmode=require`;
  `sslmode=disable` is an explicit opt-out). The major is `deploy/runtime.json`'s `postgres`
- `REDIS_URL` — Valkey 9.1 or newer with `maxmemory-policy noeviction` (`deploy/runtime.json`'s
  `keyValue`); `rediss://` for TLS. A host-supplied ACL user must be allowed `DELIFEQ`, `SET … IFEQ`,
  `XADD`, `INFO` and `EVALSHA`. After provisioning, record the store's `INFO server` and check
  its `maxmemory_policy` (`INFO memory`) reads `noeviction`: an evicting store drops table owners
  and inboxes without a sound. The server checks both at every connect and logs an error and
  counts `store_misconfigured_total` on a mismatch, but still starts
- `SESSION_SECRET` — also used to sign socket auth tickets
- `PUBLIC_HOST` — production only: the bare hostname the app is served from. Browsers on
  `https://$PUBLIC_HOST` and on each origin in the optional comma-separated `ALLOWED_ORIGINS`
  may call the API
- `METRICS_TOKEN` — production only: the bearer token `/metrics` answers (§ Health and
  metrics). Elsewhere it is optional, and while it is unset `/metrics` answers 401 to everyone

`PORT` is read when the host assigns one and defaults to 5000; never hardcode it.

Missing either of these does not stop the server from booting — `server/http/mail.ts` logs a
warning and skips the send, so signup and email verification still complete without them:

- `RESEND_API_KEY` — Resend API key for `server/http/mail.ts`
- `MAIL_FROM_ADDRESS` — the verified "from" address Resend sends as

These prove the app owns the host's `/join/<CODE>` links (`server/http/appLinks.ts`, #1089).
Neither is needed to boot; while one is unset its file answers 404 and that platform's links open
the web app instead:

- `APPLE_TEAM_ID` — the Apple developer team id; with it,
  `/.well-known/apple-app-site-association` names `<APPLE_TEAM_ID>.<app.json ios.bundleIdentifier>`
- `ANDROID_CERT_SHA256` — the SHA-256 fingerprint of the Android signing certificate, colon-separated
  hex; with it, `/.well-known/assetlinks.json` names it for `app.json`'s `android.package`

The runtime shape any host must provide is `deploy/runtime.json`: the Node and Postgres
majors, the image CI and dev run that Postgres from, the number of proxy hops in front of the app (`trustProxySetting()` in
`server/http/cors.ts`), the SIGTERM grace period, and the Postgres connection budget per
instance. `tests/server/deployRuntime.test.ts` pins the code against this file.

## What holds on any host

- **The `session` table.** `connect-pg-simple` runs with `createTableIfMissing: false`, so
  `server/store/schemaDdl.ts` creates it at boot instead — nothing else can, because
  `drizzle.config.ts` excludes it from `db:push`. Without that exclusion, a push that adds
  any new table asks whether the new one is a *rename* of `session`, and answering yes
  renames it and logs out every account. Clearing its rows is fine (`scripts/reset-db.mjs`
  does exactly that); dropping it under a running server breaks every login until restart.
- **`app.set("trust proxy", …)`** in `server/app.ts`, sized by `deploy/runtime.json`'s
  `proxyHops`. Any host that terminates TLS in front of the app needs this — without it
  Express never considers the connection secure, `Set-Cookie` is silently dropped in
  production, and `express-rate-limit` collapses every client into one bucket.
- **Build steps needing native compilation.** Native binaries are built in EAS Cloud
  (`eas.json`) regardless of where the backend runs — the two are independent.

Express serves the API and, when `dist/` exists, the exported Expo web build as an SPA.
With no web build present `/` answers a plain-text 503 saying the web build is missing. Both
paths are in `configureWebBuild()`.

`ALLOW_RESET=1 node scripts/reset-password.mjs <username>` sets a new random password on one
account and prints it once. Run it from a checkout, not from the bundle: it loads
`server/http/passwordHash.ts`, the server's own hashing.

Nothing in the app grants `/admin`; an account becomes an administrator by hand:

```bash
psql "$DATABASE_URL" -c "UPDATE users SET is_admin = true WHERE username = '<username>';"
```

`/privacy` and `/terms` serve `docs/PRIVACY.md` and `docs/TERMS.md`, read once at boot from the
`docs/` folder beside `server_dist/` (`server/http/legalPages.ts`). A deploy ships `docs/` with
the bundle, or the server refuses to start.

## The container

`Dockerfile` is the whole deploy for a host that runs containers, and names none: `docker build -t
murlan .` builds the web app and the server on `deploy/runtime.json`'s Node, and the image holds only
what `scripts/assemble-server.mjs` puts together: both builds, the legal pages, the assets and the
server's own packages at the lockfile's versions. It runs as the unprivileged `node` user with the
§ Secrets environment, and listens on `PORT`. Two things stay the host's to set:

- **The SIGTERM grace**, `deploy/runtime.json`'s `sigtermGraceMs`: Docker's own default is 10 s, too
  short for the table hand-off (`docker run --stop-timeout 12`).
- **The probes** (§ Health and metrics): the image's `HEALTHCHECK` asks `/health/live` only.

`scripts/assemble-server.mjs <dir>` makes the same directory for a host that takes files instead of
an image. Neither holds a git checkout, so `/api/admin/version`'s `commit` reads `unknown`: tag the
image with the commit. A host that installs for itself can run `npm ci --omit=dev`, which brings the
Expo app's packages too, about 1.6 GB.

## Store listings

- **Privacy-policy URL**, for both App Store Connect and Google Play: `https://$PUBLIC_HOST/privacy`.
  The terms of use are at `https://$PUBLIC_HOST/terms`.
- **Account-deletion URL** (Google Play's Data safety form): `https://$PUBLIC_HOST`, the web build
  of the app. A player signs in there and deletes the account from Settings → "Delete account".
- The questionnaire answers and listing copy are `docs/STORE-LISTING.md`.

## Key-value store memory

Size the plan's `maxmemory` to the streams at their cap, with `maxmemory-policy noeviction`: a
full store then refuses writes (degraded mode) instead of dropping an owner or an inbox unseen.

Every stream is trimmed to `streamMaxLen()` = `maxClusterMessagesPerSecond` × `CLUSTER_GAP_SECONDS`
= 1,000 × 120 = 120,000 entries (`server/store/redis.ts`), and keeps that many for as long as it
lives, however slowly they came. Measured on Valkey 9.1.3 with real inbox entries from a
two-instance soak (`docs/research/2026-11-02-latest-stable/valkey/RESULTS.md`): one stream at its
cap holds **208.4 MiB** (`used_memory`), about 1,820 B an entry.

```
maxmemory >= (instances + 2) x 210 MiB + 64 MiB
```

- `instances`: one inbox per running instance.
- `+ 1`: the adapter's room stream. The soak wrote nothing to it (delivery is addressed), but any
  broadcast through the adapter lands there; it is sized as full.
- `+ 1`: a rolling deploy. A retired instance's inbox outlives it by up to `CLUSTER_GAP_SECONDS`
  while its replacement's fills; at the design peak that window carries at most one cap's worth.
- `64 MiB`: presence, table owners and limit counters (small keys, each with a TTL), and client
  output buffers (a 100-entry `XREAD` of state deliveries is about 330 KB a reader).

At the design peak with two instances that is 4 × 210 + 64 = 904 MiB: set `maxmemory` to
**1 GiB**. The plan's RAM must sit above `maxmemory` by the allocator's fragmentation
(`mem_fragmentation_ratio` in `INFO memory`); take a plan of at least 1.25 GiB. Add 210 MiB of
`maxmemory` per further instance.

## Health and metrics

`server/http/health.ts` answers four paths. None reads the session or uses the app's Postgres
pool, none writes a request-log line, and none waits on Postgres or Redis: `/health` and
`/health/ready` answer at once from the last background probe, each probe bounded by
`PROBE_DEADLINE_MS` in that file.

| Path | 200 when | For |
| --- | --- | --- |
| `GET /health/live` | the process can answer at all | the host's liveness probe: restart on failure |
| `GET /health/ready` | booted, not draining, and the event loop not lagging (`notReady` in `server/http/health.ts` holds the threshold) | the host's readiness probe: take out of rotation on 503 |
| `GET /health` | the same as `/health/ready`, with the same body | `.github/workflows/health.yml`, CI's boot step and § Before a destructive schema change, until the host probe is switched |
| `GET /metrics` | the request carries `Authorization: Bearer $METRICS_TOKEN`; 401 with no body otherwise | a Prometheus scraper |

The ready body is `{status, db, redis, probedMsAgo, uptime}`, plus a `reason` (`booting`, `draining` or
`event_loop_lag`) on a 503. `db` (a `SELECT 1` on the health pool) and `redis` (a `PING` on a
connection of its own) are each `connected` or `down` as of the probe `probedMsAgo` milliseconds
ago, and **never change the status code**: both are shared by every instance, so a blip failing them would take the whole
fleet out of rotation at once.

**The host-probe switch.** When #1107 picks the host, point its liveness probe at
`/health/live` and its readiness probe at `/health/ready`, and change `scripts/probe-health.mjs`
to `/health/ready`. Only then may `/health` go, with every reader in the table above moved first.
Give the readiness probe a failure threshold of several consecutive failures rather than one, and
use a load balancer that keeps routing to every instance when all of them are unready at once
(fail open), so a cause every instance shares cannot empty the pool. The event-loop gate already
waits out a short burst before going unready, and a short recovery before coming back
(`lagGate` in `server/http/health.ts`). `scripts/probe-health.mjs` passes only a 200 whose body
says `status` ok and both links `connected`.

**Alerts** attach to `/metrics`, on the host's scraper, once #1107 picks one:

- `round_results_pending_age_seconds` above 60 (D17 in
  `docs/research/2026-11-01-system-audit/TICKETS.md`): a finished round's result has not landed.
- `store_misconfigured_total` above 0, or `store_evicted_keys` above 0: the key-value store is not
  the one `deploy/runtime.json` names, or it lost state.
- `presence_sweeps_failed_total` climbing every beat: one dead instance's keys fail its sweep each
  time. The others are still swept; the logged `member` names the instance whose keys to inspect.
- `event_loop_lag_p99_seconds`, `pg_pool_waiting`, `pg_connection_headroom` below 0, and
  `redis_reconnects_total`, `redis_stream_lag_seconds` and `redis_stream_read_age_seconds` climbing, read beside the instances'
  readiness.

The game's own families carry no alert until launch gives them a baseline: `tables_live`,
`sockets_connected`, `socket_closes_total` (by reason, #870), `rejoins_total`, `graces_expired_total`,
`seat_bot_takeovers_total`, `afk_moves_total`, `table_takeovers_total` and `table_action_seconds`.

Each feature registers its own metric on `@prometheus-io/client`'s default registry, which `/metrics` serves.

## Backups

`npm run db:backup` (§ Before a destructive schema change) is meant to also run on a schedule,
independent of any deploy, so nobody has to remember it:

- **Run command:** `npm run db:backup && npm run db:backup:prune`
- **Schedule:** once daily; the exact hour doesn't matter, only that it runs.
- **Storage:** wherever `backups/` persists between runs on the current host — a dump nobody
  can find tomorrow is not a backup.

`scripts/prune-backups.mjs` deletes dumps older than `BACKUP_RETENTION_DAYS` (default 14),
read from the timestamp already in each dump's filename. It never deletes the most recent
dump regardless of age — a lapsed schedule must not leave zero backups behind.

A restore brings back every account deleted since that dump was taken: re-run those deletions
before the restored database serves anyone.

Where the schedule itself runs is host-specific; § Host-specific steps.

## Store build numbers

`app.json` carries `version` and no `ios.buildNumber` or `android.versionCode`, and that is
deliberate. `eas.json` sets `appVersionSource: "remote"`, which moves both to EAS's servers:
[Expo's reference](https://docs.expo.dev/build-reference/app-versions/) is explicit that
under it "the build version values stored in app config are ignored and not updated when the
version is incremented remotely". Putting them back would leave a number in the tree that
reads as authoritative, is never consulted, and drifts from the counter the stores enforce.

Nothing to bump per submission. The `production` profile sets `autoIncrement: true`, so each
`eas build --profile production` raises both by one. Because there is no local value to seed
from, the first such build initialises the remote counter at `1`.

Reading or correcting them — a submission made outside EAS is the case that needs it:

```bash
eas build:version:set     # overwrite the remote counter
eas build:version:sync    # copy the remote values down into app.json
```

`sync` is for looking, not a step: it writes the two fields into `app.json`, which is the
state this section exists to avoid. Revert it once you have read the numbers.

`version` is unrelated and stays local. It is what the product calls itself, and it moves
when the product does — not when a build does.

## Native builds

- `EXPO_PUBLIC_DOMAIN` — a native build has no page origin to fall back on, so
  `lib/query-client.ts` throws without it. Set it on expo.dev as an EAS environment variable
  for the environment each store profile builds with, once the host exists (#1107). A bare
  host gets `https://`.
- `EXPO_PUBLIC_DIAGNOSTICS` and any `EXPO_PUBLIC_E2E_*` never reach a store build:
  diagnostics adds cleartext traffic and a microphone prompt to the native project
  (`modules/murlan-diagnostics/app.plugin.js`), and the e2e flags inline test-only behaviour.
  `tests/tooling/appVersions.test.ts` keeps them out of `eas.json`'s store profiles; nothing
  can check the EAS environment variables, so never set them there.
- `.github/workflows/eas-build.yml` waits for EAS to finish, so its run's outcome is the
  build's; the binary itself is on expo.dev.

## Host-specific steps: pending #1107 (ADR-0006)

Everything that depended on a specific host — where to run `psql`/`pg_dump` from, what
triggers a build and deploy, how to verify a live deployment, where a previous build is kept
for fast rollback, and where the daily backup schedule executes — is undecided until #1107
picks the next host. Rewrite this section once it does. What it runs is settled: § The container.
