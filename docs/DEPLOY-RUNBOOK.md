# Deploy runbook

> **Host status:** undecided (`docs/adr/0006-the-host-is-no-longer-replit.md`, #1107).
> This file keeps only what holds on any host; host-specific steps are a stub below.

## Before a destructive schema change

A destructive `db:push` — a rename, a drop, a new unique index over data that may already
collide — is not undone by `ensureSchema()`'s additive boot-time DDL. Do this every time, on
whatever host is current:

1 — Back up. **Do not proceed without this.** It is the only way back if `db:push` makes a
choice you did not intend:

```bash
npm run db:backup
```

`scripts/backup-db.mjs` refuses non-zero if `pg_dump` is missing, the dump fails, or it
exits 0 having written an empty file. Timestamped file under `backups/` (gitignored — a
dump holds every account); pass a path to put it elsewhere.

2 — Check for case-colliding usernames (`users_username_lower_uq` on `lower(username)`).
Boot deletes nothing to make a unique index fit, so a collision refuses to start:

```bash
psql "$DATABASE_URL" -c \
  "SELECT lower(username), count(*) FROM users GROUP BY 1 HAVING count(*) > 1;"
```

Expected: `(0 rows)`. If not, delete the offending duplicate before continuing.

3 — Run the push, and **read what it proposes before answering**. No migration files —
`shared/schema.ts` is the source of truth, and for every column or index it can't match
it asks whether the new name is a **rename** or brand-new. Answer from what the change is:

```bash
npm run db:push
```

Answering "create" for a rename discards the old column's data; "rename" for a new object
carries old data onto it. If a push conflicts with existing rows, the recovery is the
README's reset (`ALLOW_DESTRUCTIVE=1 node scripts/reset-db.mjs --yes && npm run db:push`),
not a hand-written migration.

4 — Verify the change landed and that a second push is a no-op:

```bash
npm run db:push
```

Expected: no changes detected — the idempotence proof.

5 — Prove the built server boots against the migrated database. **Poll, do not sleep** —
a fixed sleep races `ensureSchema()` and reads as a false failure:

```bash
npm run expo:web:build && npm run server:build
NODE_ENV=production PORT=5051 node server_dist/index.mjs > /tmp/boot.log 2>&1 &
for i in $(seq 1 60); do curl -fsS http://127.0.0.1:5051/health && break || sleep 1; done
cat /tmp/boot.log
kill %1
```

Expected: `{"status":"ok","db":"connected","redis":"connected", ...}` and no thrown error
in the boot log. `/health` answers 200 once booted whether or not Postgres answers, so
read `db` in the body, not the status.

## Schema baseline

One baseline, no schema history (ADR-0028): `shared/schema.ts` as it stands is the schema,
and `server/store/schemaDdl.ts` applies at boot whatever the catalog shows missing —
enums, sequences, tables, columns, indexes — under an advisory lock, additive and
idempotent. A complete database runs no DDL. A schema change is one commit to
`shared/schema.ts`; the next boot (or migrator step) applies the additive part.

Boot never drops, deletes, retypes or renames anything, and it refuses a present column whose
type, nullability or default is not the baseline's. Destructive change — a rename, a drop, a
retype — is `npm run db:push` under § Before a destructive schema change, after a backup.
Before the first change that cannot be expressed additively against live data, versioned
migration files replace this scheme (ADR-0028 decision 4); that change does not land on boot
DDL.

## Changing schema or protocol once players exist

Pre-launch there is nothing to be compatible with: reshape freely, one baseline, no
compat columns, fields or version windows. From the first real player, every change is
expand–contract, in separate deploys, so old and new code both work at each step:

1. **Expand** — add the new column/field/table, nullable or defaulted, additive only
   (boot DDL can apply it). Readers tolerate its absence; writers dual-write if the old
   shape is still read. Never rename, retype or drop in this step.
2. **Migrate** — backfill in batches, switch reads to the new shape, prove it
   (counts/checksums, the old shape unread in logs/metrics).
3. **Contract** — only after no running code or supported client touches the old
   shape: drop it via § Before a destructive schema change. A column kept "just in
   case" past this point is debt with a date, not safety.

The same shape on the wire and in stored documents:

- **Additive first.** New protocol/HTTP fields are optional to senders and ignored by
  old readers (the loose-object readers in `shared/protocol.ts`); a field becomes
  required only once every supported client sends it. Removing or remeaning a field
  is a breaking change, never a quiet edit.
- **Version fields gate, they do not translate.** `PROTOCOL_VERSION` bumps on any wire
  change; `MIN_PROTOCOL_VERSION` rises only to turn away bundles a change actually
  breaks, and the handshake refuses them with `CLIENT_OUTDATED` so the player updates
  instead of desyncing. Stored documents carry their own stamp
  (`GAME_SCHEMA_VERSION`): a row at another version is refused whole, a newer one
  kept for the revision that wrote it — no reader ever guesses an old shape into the
  new one.
- **Negotiate at the edge, once.** The handshake's protocol version (and a client's
  app version on HTTP) is where capability is settled; handlers then speak one shape,
  not per-client branches scattered through game logic.
- **Impactless clients.** A server deploy must not strand a supported bundle: ship
  server tolerance before the client that needs it, keep `MIN_PROTOCOL_VERSION`
  behind until store rollout proves the old bundle is gone, and prefer a refused,
  update-prompting handshake over a half-working table.

## Pre-create a big index

Boot DDL runs inside one budget (`MURLAN_SCHEMA_DDL_TIMEOUT_MS`, five minutes default);
an index build over a table that has outgrown it fails the deploy — by design. Before
deploying a release adding an index on a large table, create it by hand under exactly
the name and definition `shared/schema.ts` declares, as the migrator (§ Database roles):

```bash
psql "$MIGRATOR_DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  'CREATE INDEX CONCURRENTLY IF NOT EXISTS "<index_name>" ON "<table>" ("<column>");'
psql "$MIGRATOR_DATABASE_URL" -c \
  "SELECT indexrelid::regclass, indisvalid FROM pg_index WHERE indexrelid = '<index_name>'::regclass;"
```

Expected: `indisvalid` is `t`; boot then builds nothing. An interrupted build leaving it
false makes the next boot refuse by name: drop it as the migrator
(`DROP INDEX CONCURRENTLY IF EXISTS "<index_name>"`) and boot recreates it. Raising
`MURLAN_SCHEMA_DDL_TIMEOUT_MS` for one deploy is the alternative — a deploy-time setting,
not a new default.

## Database roles

Two roles, least privilege (ADR-0028): `murlan_migrator` owns the schema and alone runs
DDL; `murlan_runtime` holds DML, sequence usage and function execute in `public`.
Nothing in `public` is PUBLIC-usable, and re-running the script normalises privileges
back to that set. Advisory locks need no grant (`pg_catalog`, PUBLIC-executable; table
ownership depends on it); predecessor termination works because every runtime session
is the same role.

Provision in this order; the order is part of the guarantee, not a preference:

1 — Run the script as the database owner, naming the database you mean to change. It is one
transaction and idempotent, and refuses a database nobody named (or a maintenance database):

```bash
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "SELECT set_config('murlan.expected_database', '<database name>', false)" \
  -f deploy/db-roles.sql
```

2 — Set each role's password from the secret store, then grant LOGIN. The script creates
them `NOLOGIN` with no passwords: a LOGIN role with no password can still authenticate
wherever pg_hba trusts the connection, so LOGIN comes after the password, one per role:

```bash
psql "$OWNER_DATABASE_URL" -c '\password murlan_migrator' -c 'ALTER ROLE murlan_migrator LOGIN;'
psql "$OWNER_DATABASE_URL" -c '\password murlan_runtime' -c 'ALTER ROLE murlan_runtime LOGIN;'
```

3 — Apply the schema as the migrator, before the new code serves (below), and only then
point the server's `DATABASE_URL` at the runtime role.

Re-run the script after any manual DDL done as another role, so its objects get the same
ownership and grants. A re-run never touches an existing role's LOGIN or password.

Deploying a release whose baseline the database does not yet hold is a migrator step,
before the new code serves:

```bash
MIGRATOR_DATABASE_URL=... node scripts/migrateSchema.ts
```

It refuses without that credential rather than falling back to `DATABASE_URL`, which is
then the runtime role's: a boot on a complete baseline runs no DDL, and a release
deployed without the migrator step fails at boot naming the missing privilege. Until a
host's pipeline has that step, `DATABASE_URL` must remain a credential that can apply DDL.

Prove the split with probes that change nothing. Expected `f|f|t`, then a lock taken
and released:

```bash
psql "$OWNER_DATABASE_URL" -Atc "
  SELECT has_schema_privilege('murlan_runtime', 'public', 'CREATE'),
         has_table_privilege('murlan_runtime', 'public.users', 'TRUNCATE'),
         has_table_privilege('murlan_runtime', 'public.users', 'INSERT');"
psql "$RUNTIME_DATABASE_URL" -Atc \
  "SELECT pg_try_advisory_lock(1, 1), pg_advisory_unlock(1, 1), count(*) FROM public.users;"
```

## Moving Postgres to a new major

The major is `deploy/runtime.json`'s `postgres`; every pin and client follows it. A dump
loads into the same or a newer major, never older, and `pg_dump` refuses a server newer
than itself, so the client moves first.

1 — Move the pins in one PR: `postgres`/`postgresImage` in `deploy/runtime.json`, `IMAGE`
in `scripts/dev-stack.mjs`, the service image in `soak.yml`/`mutation.yml` (`ci.yml`
reads the manifest). `postgresImage.test.ts` fails until they agree. Read the new
release's incompatibilities first.

2 — Rehearse, days before, against a copy:

```bash
pg_dump --version                                  # the TARGET major
DATABASE_URL="$OLD_DATABASE_URL" npm run db:backup
psql --single-transaction -v ON_ERROR_STOP=1 -f backups/murlan-<timestamp>.sql "$NEW_DATABASE_URL"
```

Then boot the built server against the copy (step 5 above, `DATABASE_URL="$NEW_DATABASE_URL"`):
`ensureSchema()` must find nothing to change, `/health` must say `"db":"connected"`. Time
dump + restore: together they are the maintenance window.

3 — Check `session` came across (absent from `shared/schema.ts`, so a table-list dump
would miss it):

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

6 — Keep the old database untouched until the new one has served a full day. Rolling
back is pointing `DATABASE_URL` back at it: writes since the move are lost, and no
new-major dump loads into it. Code needing the new major reverts in the same step.

**In place, with `pg_upgrade`** — Postgres 18+ clusters default to data checksums on,
and `pg_upgrade` refuses clusters that disagree: if `SHOW data_checksums` says `off`,
create the new one with `initdb --no-data-checksums`, or enable first with
`pg_checksums --enable` while stopped. No old database remains: rehearse the dump anyway.

**What needs 19:** the app and admin pools connect with `transaction_timeout`
(`server/store/pool.ts`), which Postgres 16 and older refuse at connect. The server does not boot
against them.

## Bloat

Every move rewrites its `active_games` row; dead rows are normal and autovacuum clears
them. Look when the table is large for its live rows:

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

**The database** — `db:push` is *not* undone by reverting code; a reverted server
expects the old shape. Restore the pre-change dump:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" -f backups/murlan-<timestamp>.sql
```

One transaction, so a dump that fails partway exits non-zero and leaves the database as it was.

Restoring undoes every write since the dump, not just the schema change — the trade it
exists to make available, not one to reach for by default.

**The code** — host-specific; § Host-specific steps. A build older than the argon2id password hash
rejects every password a login has already upgraded, so a rollback past it locks those accounts out
until they reset.

**Rolling back past the service worker (ADR-0030): switch it off first.** An older server answers `/sw.js`
with a 404, which leaves an installed worker in place. Set `WEB_SERVICE_WORKER=off`, restart, and leave it for
as long as most players take to come back, then roll back (§ The service worker).

**Rolling back past an envelope version bump: drain first.** Only the current
`GAME_SCHEMA_VERSION` (`shared/persistedEnvelope.ts`) is restored. An older build refuses
newer rows and leaves them untouched: not lost, but frozen — unreachable, pending results
unsettled. So drain first: stop new tables on the newer build, let its live tables finish
under it (a row stays at its version until the table ends), and confirm none remain above
the rollback build's version, substituting it for `<version>`:

```bash
psql "$DATABASE_URL" -Atc "SELECT count(*) FROM active_games WHERE CASE
  WHEN game_state->>'schemaVersion' ~ '^[0-9]+$'
  THEN (game_state->>'schemaVersion')::int > <version> ELSE false END;"
```

Expected: `0`. Rows remaining stay frozen until a build reading their version serves
again — but a settled row untouched over 24 hours is swept
(`ABANDONED_GAME_MAX_AGE_MS`), while one holding pending results is kept.

## Secrets

The server refuses to boot without these (`server/http/bootEnv.ts`):

- `DATABASE_URL` — production: exactly one `sslmode`, at `verify-full`. A lesser mode
  (incl. `disable`) boots only with `DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1` on a
  private network, logged at boot; a host URL with no `sslmode` needs `?sslmode=disable`
  added before the flag means anything. Major: `deploy/runtime.json`'s `postgres`
- `REDIS_URL` — Valkey 9.1+ with `maxmemory-policy noeviction` (`deploy/runtime.json`);
  production `rediss://`, or `redis://` only with
  `REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1` on a private network (logged). An ACL user
  needs `DELIFEQ`, `SET … IFEQ`, `XADD`, `INFO`, `EVALSHA`. After provisioning check
  `INFO memory` reads `noeviction` — an evicting store drops owners/inboxes silently.
  The server checks at every connect, logs and counts `store_misconfigured_total` on a
  mismatch, but still starts
- `SESSION_COOKIE_SECRET`, `SOCKET_TICKET_SECRET`, `RATE_LIMIT_SECRET` — one per purpose,
  ≥32 bytes in production, every named secret distinct from every other purpose's
  (previous and metrics pair included). Set-but-empty refuses in every environment.
  Rotate by deploying the new value with the old as `<name>_PREVIOUS` (verification
  only), waiting out the longest credential it signed (30 days session, 60 s ticket),
  then dropping it. `RATE_LIMIT_SECRET` has no previous — rotating resets counts.
  `METRICS_TOKEN_PREVIOUS` is the same window for `/metrics`.
- `PUBLIC_HOST` — production only: the bare hostname the app is served from. Browsers on
  `https://$PUBLIC_HOST` and on each origin in the optional comma-separated `ALLOWED_ORIGINS`
  may call the API
- `METRICS_TOKEN` — production only: the bearer token `/metrics` answers (§ Health and
  metrics). Elsewhere it is optional, and while it is unset `/metrics` answers 401 to everyone

`PORT` is read when the host assigns one and defaults to 5000; never hardcode it.

`MURLAN_MAX_CLUSTER_MESSAGES_PER_SECOND` moves the cluster peak within 10–1,000 (boot
refuses outside). Resize the store before raising it (§ Key-value store memory).

`MURLAN_ARGON2_MAX_WAITING` moves how many password derivations may wait (two run at
once, one on a single core; default 16, range 0–1,024, boot refuses else). Past the bound, auth sheds at once
with 429 + `Retry-After`, spending no rate-limit budget. Raising it is the rollback if
real logins shed (`argon2_shed_total`); each waiter holds its request open.

`MURLAN_MAX_SOCKETS` caps the websockets one instance holds (default 4,000), and
`MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP` those one address has open before signing in
(default 300; boot refuses anything but a positive integer for either). A refused client
retries. Raise one if `socket_cap_refusals_total` climbs with real players; the address is
`proxyHops` deep in `X-Forwarded-For`, so a wrong hop count puts every player on one address.

Missing either only logs a warning and skips the send (`server/http/mail.ts`):

- `RESEND_API_KEY` — Resend API key for `server/http/mail.ts`
- `MAIL_FROM_ADDRESS` — the verified "from" address Resend sends as

These prove the app owns `/join/<CODE>` links (`server/http/appLinks.ts`). Unset, its
file answers 404 and that platform's links open the web app:

- `APPLE_TEAM_ID` — the Apple developer team id; with it,
  `/.well-known/apple-app-site-association` names `<APPLE_TEAM_ID>.<app.json ios.bundleIdentifier>`
- `ANDROID_CERT_SHA256` — the SHA-256 fingerprint of the Android signing certificate, colon-separated
  hex; with it, `/.well-known/assetlinks.json` names it for `app.json`'s `android.package`

The runtime shape any host must provide is `deploy/runtime.json` (Node/Postgres majors,
image, proxy hops, SIGTERM grace, connections per instance);
`tests/server/deployRuntime.test.ts` pins the code against it.

## What holds on any host

- **The `session` table.** `createTableIfMissing: false`; `schemaDdl.ts` creates it at
  boot, and `drizzle.config.ts` excludes it from `db:push` — otherwise a push adding a
  table asks if it is a *rename* of `session`, and yes logs out every account. Clearing
  rows is fine; dropping it under a running server breaks logins until restart. The
  retention sweep prunes expired rows (batched, leader-locked, `sessions_pruned_total`);
  the store's own prune timer stays off.
- **`app.set("trust proxy", …)`**, sized by `proxyHops`. Without it behind a TLS
  terminator, Express never sees the connection as secure: `Set-Cookie` is dropped and
  rate limiting collapses every client into one bucket.
- **HTTP/2 at the least to the player, HTTP/3 where the host has it.** The host's TLS terminator speaks
  it, not the app: Express does not run on `node:http2`. One that answers a browser with HTTP/1.1 is not
  chosen. Check the live address after each change of host; it prints `2`, and the second line names `h3`
  where it is offered:

  ```bash
  curl -sS -o /dev/null -w '%{http_version}\n' https://<host>/
  curl -sSI https://<host>/ | grep -i alt-svc
  ```
- **Build steps needing native compilation.** Native binaries are built in EAS Cloud
  (`eas.json`) regardless of where the backend runs — the two are independent.

Express serves the API and, when `dist/` exists, the web build as an SPA; without one
`/` answers 503 (`configureWebBuild()`).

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

## The service worker

A browser that has been here keeps a worker and one build's files (ADR-0030). `/sw.js` is written at boot
from `dist/`, with `Cache-Control: no-cache`; a proxy or CDN in front must not cache it for longer.

To take it away from every player, set `WEB_SERVICE_WORKER=off` and restart: `/sw.js` then answers a script
that deletes what was kept and unregisters itself. No build is needed. A browser asks for `/sw.js` at each
visit, so each player is rid of it on their next one, and open tabs are not reloaded. Check with
`curl -s https://<host>/sw.js | grep unregister`. Unset it and restart to have it back.

## The container

`Dockerfile` is the whole container deploy, naming no host: `docker build -t murlan .`
builds web + server on the manifest's Node; the image holds only what
`scripts/assemble-server.mjs` assembles, runs as `node`, listens on `PORT`. The host sets:

- **The SIGTERM grace**, `deploy/runtime.json`'s `sigtermGraceMs`: Docker's own default is 10 s, too
  short for the table hand-off (`docker run --stop-timeout 12`).
- **The probes** (§ Health and metrics): the image's `HEALTHCHECK` asks `/health/live` only.
- **512 MB of memory at least.** Node takes its heap limit from the container's: about half, 268 MB
  under 512 MB, which leaves room for the 180–220 MB the process holds outside its heap. 800 sockets
  playing peaked at 315 MB. Under 256 MB the default heap limit is the whole container.
- **No heap flags.** `--max-old-space-size-percentage=50` is the default up to 2 GB, and the heap never
  passed 106 MB. `--max-semi-space-size` at 16 and 32 MB cut collection from 4.5% of the time to 3.0%
  and 2.2%, took the median pause from 3.5 to 10 and 15 ms, held 25–80 MB more, and
  moved neither the CPU per move nor the ack p99.
- **Postgres directly, not through a transaction-mode pooler.** A table's ownership is a session
  advisory lock, the pools set session options at connect, and the write each move makes is a named
  prepared statement (`server/store/activeGameStore.ts`).

The image carries V8's compiled code for every module the server loads (`NODE_COMPILE_CACHE`, about
150 ms of CPU less at boot), and the server's packages are a layer of their own, unchanged by a
release that changes no dependency if the builder kept its cache; a fresh builder makes it anew.

`scripts/assemble-server.mjs <dir>` makes the same directory for a file host. Neither
holds a checkout, so `/api/admin/version`'s `commit` reads `unknown`: tag the image with
the commit. `npm ci --omit=dev` also brings the Expo packages, about 1.6 GB.

## Store listings

- **Privacy-policy URL**, for both App Store Connect and Google Play: `https://$PUBLIC_HOST/privacy`.
  The terms of use are at `https://$PUBLIC_HOST/terms`.
- **Account-deletion URL** (Google Play's Data safety form): `https://$PUBLIC_HOST`, the web build
  of the app. A player signs in there and deletes the account from Settings → "Delete account".
- The questionnaire answers are `docs/STORE-LISTING.md`; the App Store texts, pictures and steps are
  `docs/app-store/README.md`. A change to `docs/PRIVACY.md` or `docs/TERMS.md` also goes to the public site it describes.

## Key-value store memory

Size `maxmemory` to the streams at their cap, `noeviction`: a full store refuses writes
instead of dropping an owner or inbox unseen. Every stream trims to `streamMaxLen()` =
peak × `CLUSTER_GAP_SECONDS`, by count never age, so the cap is what the plan pays for.
Measured (Valkey 9.1.3, two-instance soak): a 120,000-entry stream holds **208.4 MiB**,
about 1,821 B an entry.

**Launch sizing (owner, 2026-12-27):** peak defaults to `deploy/runtime.json`'s
**200/s** — a stream's cap is 24,000 entries, about 42 MiB.
`MURLAN_MAX_CLUSTER_MESSAGES_PER_SECOND` moves it within 10–1,000.

```
maxmemory >= (instances + 2) x peak x 120 x 1,821 B + 64 MiB
```

- `instances`: one inbox per running instance.
- `+ 1`: the adapter's room stream. The soak wrote nothing to it (delivery is addressed), but any
  broadcast through the adapter lands there; it is sized as full.
- `+ 1`: a rolling deploy. A retired instance's inbox outlives it by up to `CLUSTER_GAP_SECONDS`
  while its replacement's fills; at the peak that window carries at most one cap's worth.
- `64 MiB`: presence, table owners and limit counters (small keys, each with a TTL), and client
  output buffers (a 100-entry `XREAD` of state deliveries is about 330 KB a reader).

Launch shape (two instances, 200/s): about **231 MiB** — a 1 GB tier is ample. Set
`maxmemory` to usable memory, plan RAM above it by fragmentation
(`mem_fragmentation_ratio`). `tests/server/clusterPeak.test.ts` pins the budget.

**Raising the peak: resize first, then raise.** At 1,000/s, two instances need ~897 MiB
`maxmemory`, plan ≥1.25 GiB. Order: (1) move to a plan clearing the formula, (2) confirm
`used_memory`/`maxmemory` and zero evictions, (3) then raise the peak and roll. Add one
stream's worth (peak × 120 × 1,821 B) per further instance; alert on usage and evictions.

## Health and metrics

`server/http/health.ts` answers four paths — none reads the session, uses the app pool,
logs, or waits on Postgres/Redis: readiness answers from the last bounded background probe.

| Path | 200 when | For |
| --- | --- | --- |
| `GET /health/live` | the process can answer at all | the host's liveness probe: restart on failure |
| `GET /health/ready` | booted, not draining, and the event loop not lagging (`notReady` in `server/http/health.ts` holds the threshold) | the host's readiness probe: take out of rotation on 503 |
| `GET /health` | the same as `/health/ready`, with the same body | `.github/workflows/health.yml`, CI's boot step and § Before a destructive schema change, until the host probe is switched |
| `GET /metrics` | the request carries `Authorization: Bearer $METRICS_TOKEN`; 401 with no body otherwise | a Prometheus scraper |

Ready body: `{status, db, redis, probedMsAgo, uptime}`, plus `reason` on a 503. `db` and
`redis` are `connected`/`down` as of the last probe and **never change the status code**:
both are fleet-shared, so failing on them empties rotation at once.

**Host-probe switch.** When #1107 picks the host: liveness → `/health/live`, readiness →
`/health/ready`, `scripts/probe-health.mjs` → `/health/ready`; only then may `/health`
go, every reader moved first. Readiness threshold: several consecutive failures; load
balancer fails open when all are unready. `probe-health.mjs` passes only a 200 with
`status` ok and both links `connected`.

**Alerts** attach to `/metrics` once #1107 picks a scraper; rules and rationale in
`deploy/alerts.yml`, SLOs in `docs/BACKEND-HARNESS.md`. Likeliest to meet:

- `round_results_pending_age_seconds` above 60: a finished round's result has not landed.
  The age is already a duration, so the rule carries no extra `for:`.
- Any increase in `store_misconfigured_total` (10 m window) or in `store_evicted_keys`
  (15 m window): the key-value store is not the one `deploy/runtime.json` names, or it lost
  state. Both are increases, not `> 0` — the eviction gauge is cumulative since the store
  started, so `> 0` would page forever over history.
- `presence_sweeps_failed_total` increasing by more than 2 in 15 m: one dead instance's keys
  fail its sweep on every 3 s beat, which trips that in seconds, while a single transient
  failure does not. The others are still swept; the logged `member` names the instance whose
  keys to inspect.
- Sustained saturation, each held long enough that a transient does not page:
  `event_loop_lag_p99_seconds` above 0.05 for 5 m, `pg_pool_waiting` above 0 for 5 m,
  `pg_connection_headroom` below 0 for 5 m, stream lag above 1 s within 10 m (the window
  is the memory; that rule has no `for:`), and the adapter stream unread for over 30 s
  for 1 m despite its 3 s heartbeats — read beside the instances'
  readiness. `redis_reconnects_total` climbing has no rule of its own; it is the diagnostic
  to read beside those, not an alert.

Game families carry no alert until launch gives a baseline (`tables_live`,
`sockets_connected`, `socket_closes_total`, `rejoins_total`, `graces_expired_total`,
`seat_bot_takeovers_total`, `afk_moves_total`, `table_takeovers_total`), except
`table_action_seconds` p95, the latency SLO alert.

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

`app.json` carries `version` and no `ios.buildNumber`/`android.versionCode`, deliberately:
`eas.json`'s `appVersionSource: "remote"` moves both to EAS, where local values are
ignored ([Expo](https://docs.expo.dev/build-reference/app-versions/)). Putting them back
leaves a number that reads as authoritative and drifts from the store counter. Nothing to
bump: `production` sets `autoIncrement: true`; the first build initialises the counter at `1`.

Reading or correcting them — a submission made outside EAS is the case that needs it:

```bash
eas build:version:set     # overwrite the remote counter
eas build:version:sync    # copy the remote values down into app.json
```

`sync` is for looking, not a step: it writes the fields into `app.json`; revert after
reading. `version` stays local and moves when the product does.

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
- **Node:** `eas.json` names the version, since EAS reads no `.node-version` and its images carry an older major.
- **Prebuilt pods:** EAS links Expo's binaries of some libraries, built without `package.json`'s flags or `patches/`.
  `expo.autolinking.ios.buildFromSource` lists the ones that must compile here; `tools/ci/easPods.rb` checks it
  against Expo's resolver. The rest stay prebuilt: `ios.usePrecompiledModules: false` would compile every Expo module too.
- **ccache** (`EAS_USE_CACHE`) is on for development and preview only: a store binary compiles clean.
- **Machines** are EAS's default size. `resourceClass: "large"` is faster, needs a paid plan and costs more a build.
- **Android's predictive back stays off** (`android.predictiveBackGestureEnabled`): on Android 13 to 15 it stops
  `onBackPressed`, and React Native 0.88 listens another way only from 16 on, so `lib/useBackGuard.ts` would go
  unheard and a swipe would leave the match.
- `.github/workflows/eas-build.yml` waits for EAS to finish, so its run's outcome is the
  build's; the binary itself is on expo.dev.

## Host-specific steps: pending #1107 (ADR-0006)

Where `psql`/`pg_dump` run, what triggers deploy, live verification, previous-build
rollback and the backup schedule are undecided until #1107. Rewrite then. What it runs
is settled: § The container.
