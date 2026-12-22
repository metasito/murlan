# Server

Loaded when you read anything under `server/`. When a rule number is cited and you cannot see
the rule, it lives in `docs/agents/RULES.md`; invariants here are pinned by the test named on
each line.

## Production — breaking any of these takes it down

The host is being chosen (#1107; ADR-0006 retired Replit). `deploy/runtime.json` is the contract
any host must meet — Node and Postgres majors, the key-value store's engine (Valkey), major and
eviction policy, SIGTERM grace, proxy hops, connections per instance, the cluster's design peak —
and the server and tests read it.

- **Boot fails fast without its env** (`server/http/bootEnv.ts`): `SESSION_SECRET`,
  `DATABASE_URL` and `REDIS_URL` always; in production also `PUBLIC_HOST`, `METRICS_TOKEN`, and a
  `DATABASE_URL` carrying an `sslmode`. `PORT` defaults to 5000.
- **Readiness never follows a shared dependency** (`server/http/health.ts`): Postgres and Redis
  are reported in `/health/ready`'s body and never fail it, or one blip pulls every instance out
  of rotation at once (`tests/integration/health.test.ts`).
- **One Node, `deploy/runtime.json`'s, runs dev, CI and production** (`.node-version` matches it).
  `server:build`'s `--target` lowers *syntax* only, so a builtin newer than that Node compiles at
  exit 0 and throws in production. CI's `build` job boots the bundle on it and is the one that
  catches it.
- **`server/store/schemaDdl.ts` is the only thing that creates tables**, at boot, from
  `shared/schema.ts`. Keep every statement additive and idempotent. The one exception: a unique
  index named in `DEDUPE_ON_BOOT` is preceded by a delete of the rows it would reject, or
  `CREATE UNIQUE INDEX` fails and the server does not start; `tests/server/schemaDdl.test.ts`
  allows that delete only for a listed index and only on its own key. A second creator is how
  `session` came to exist on one database and nowhere else.
- **`session` table**: `createTableIfMissing: false`, absent from `shared/schema.ts`, excluded from
  drizzle-kit by `tablesFilter`. Clear its rows; never drop it while the server runs.
- **An id is a `uuid` column**, so Postgres raises `22P02` on anything else: one from a client is
  parsed with `rowId()` (`shared/text.ts`), and a `bot:<seat>` key or an erased opponent (`""`) never
  reaches a query. `uuidv7()` never goes on `users`, `rooms` or `friends`: it discloses when the row
  was made.
- **Before a schema change** — `pg_dump` first, and read `db:push`'s rename-or-drop prompt
  (`docs/DEPLOY-RUNBOOK.md`) rather than accepting it. Until there are real accounts, a reshape
  loses nothing — reject a design for losing data only once there is data; the habit is built
  ahead of it. Order a change by design, not deploy cost: derive from existing rows
  → ride an existing jsonb column → new table → new column.

## Server invariants — each is a bug that shipped

Verify against source before changing any.

- **Server authority.** The server validates every move and broadcasts sanitized state; never
  trust client state for an outcome.
- **Ticket auth only.** The handshake accepts a live session or a single-use ticket; a bare
  `handshake.auth.userId` is an impersonation vector (`tests/integration/auth.test.ts`).
- **Register every listener before the first `await`** in the socket connection handler.
  Socket.io drops events with no listener, and the client emits `game:rejoin` synchronously on
  connect.
- **One socket per userId**, via `lib/socket.ts`; `SocketContext` owns the lifecycle.
- **A winner is an engine player id (`player_N`)** — the only identity every client can map at
  every moment `game:round_over` can arrive, and the only one surviving a vacated seat.
- **Every Postgres connection is opened by `server/store/pool.ts`.** `pg-pool` listens on a client
  only while it is idle, so a backend terminated under a checked-out one (a transaction between
  statements) was an unhandled `error` that exited the process
  (`tests/server/pgConnections.test.ts`, `tests/integration/postgresRestart.test.ts`).
- **Every Redis connection is opened by `server/store/redis.ts`** (`tests/server/pgConnections.test.ts`),
  the socket adapter's `duplicate()`s included: it gives each one its error listener and the
  watch that replaces a half-open link (`tests/integration/redisBlackhole.test.ts`). Losing Redis
  stops cross-instance traffic only; a table on one instance plays on
  (`tests/integration/redisDegraded.test.ts`).
- **Lua reaches the store from `server/http/rateLimit.ts` only** (`tests/server/storeScriptsScan.test.ts`):
  everything else is one of Valkey's own commands (`DELIFEQ`, `SET … IFEQ`, `XADD … NOMKSTREAM`).
- **Every transaction goes through `transaction()` (`server/store/db.ts`), never drizzle's own.**
  Drizzle's leaves a client whose `BEGIN` failed checked out for good, so two such failures wedged
  a two-slot pool (`tests/server/transactionScan.test.ts`).
