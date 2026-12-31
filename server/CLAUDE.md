# Server

Under `server/`. Rule numbers live in `docs/agents/RULES.md`; invariants
are pinned by the test named on each line.

## Production — breaking any of these takes it down

One VM running Coolify (ADR-0032, `docs/operations/HOSTING.md`). `deploy/runtime.json` is the contract any host must meet —
Node/Postgres majors, Valkey + eviction policy, SIGTERM grace, proxy hops, connections
per instance, cluster peak — read by server and tests.

- **Boot fails fast without its env** (`bootEnv.ts`): `DATABASE_URL`, `REDIS_URL`, a
  secret per purpose (`SESSION_COOKIE_SECRET`, `SOCKET_TICKET_SECRET`,
  `RATE_LIMIT_SECRET`; set-but-empty refuses) always; production also `PUBLIC_HOST`,
  `METRICS_TOKEN`, secrets ≥32 bytes and distinct (previous included), one `sslmode` at
  `verify-full`, `rediss://` — lesser transports only under
  `*_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1`, warned. `PORT` defaults to 5000.
- **Readiness never follows a shared dependency** (`server/http/health.ts`): Postgres and Redis
  are reported in `/health/ready`'s body and never fail it, or one blip pulls every instance out
  of rotation at once (`tests/integration/health.test.ts`).
- **One Node runs dev, CI and production** (`.node-version` = manifest). `--target`
  lowers *syntax* only: a newer builtin compiles, then throws in production. CI's
  `build` job boots the bundle on it and catches that.
- **`migrations/` alone creates tables**, applied at boot by drizzle's migrator
  (`server/store/migrate.ts`): a database holding them all runs no DDL, so the DML-only runtime
  role boots; one behind that it may not change, or with a file skipped, refuses boot
  (ADR-0033). After editing `shared/schema.ts` run `npm run db:generate`, or before launch
  `npm run regen` (`docs/operations/HOSTING.md` § Before launch; `migrations.test.ts`).
- **`session` table**: `createTableIfMissing: false`, absent from `shared/schema.ts`, created by a custom
  migration. Clear rows; never drop it live.
- **Before a schema change** — read `docs/operations/DEPLOY-RUNBOOK.md` § Schema migrations; `pg_dump`
  before a destructive one. Pre-launch a reshape loses nothing; build the habit anyway.
  Order by design: derive from rows → existing jsonb → new table → new column.

## Server invariants — each is a bug that shipped

- **Server authority.** The server validates every move and broadcasts sanitized state; never
  trust client state for an outcome.
- **Ticket auth only.** The handshake accepts a live session or a single-use ticket; a bare
  `handshake.auth.userId` is an impersonation vector (`tests/integration/auth.test.ts`).
- **Every way in declares its protection.** A route: who may call it (`routesAuthenticated.test.ts`,
  `mountedRoutes.test.ts` for the whole app) and, on every write and every API read, how often (`tests/helpers/routeLimiters.ts`). An intent: its
  schema and its limit, which `onEvent` will not compile without. Request bodies are JSON only (`bodyLimit.test.ts`).
- **Register every listener before the first `await`** in the socket connection handler.
  Socket.io drops events with no listener, and the client emits `game:rejoin` synchronously on
  connect.
- **One socket per userId**, via `lib/socket.ts`; `SocketContext` owns the lifecycle.
- **A winner is an engine player id (`player_N`)** — the only identity every client can map at
  every moment `game:round_over` can arrive, and the only one surviving a vacated seat.
- **Every Postgres connection opens in `server/store/pool.ts`** — `pg-pool` listens only
  on idle clients, so a backend dying under a checked-out one was an unhandled `error`
  exiting the process (`pgConnections.test.ts`, `postgresRestart.test.ts`). Profiles pin
  `timezone=UTC`; the naive-timestamp parser reads UTC back (`pool.test.ts`).
- **Every Redis connection opens in `server/store/redis.ts`** (`pgConnections.test.ts`),
  adapter `duplicate()`s included: error listener + half-open watch
  (`redisBlackhole.test.ts`). Losing Redis stops cross-instance traffic only
  (`redisDegraded.test.ts`).
- **Lua reaches the store from `server/http/rateLimit.ts` only** (`tests/server/storeScriptsScan.test.ts`):
  everything else is one of Valkey's own commands (`DELIFEQ`, `SET … IFEQ`, `XADD … NOMKSTREAM`).
- **Every transaction goes through `transaction()` (`server/store/db.ts`), never drizzle's own.**
  Drizzle's leaves a client whose `BEGIN` failed checked out for good, so two such failures wedged
  a two-slot pool (`tests/server/transactionScan.test.ts`).
