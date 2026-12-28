# Backend harness

Repo-side tooling for the always-on backend: a capacity number, a restore
and an alert threshold before any host is chosen. Nothing here picks a
vendor, deploys, or changes production configuration; each section names
what it proves and what it cannot.

## Load

`tests/soak/load-sockets.ts` answers "how many sockets does one instance
hold" with legal-move bots in tables of four, against a server it did not
start. It times register→ticket→connect and every move ack, and counts
what the auth limiter sheds instead of retrying around it.

```bash
npm run load:sockets -- --dry-run --sockets 500          # plan only, opens nothing
npm run load:sockets -- --url http://127.0.0.1:5000 --sockets 500 --duration-sec 120 --gate
npm run load:sockets -- --url https://staging.example --staging-confirm staging.example --sockets 500 --gate
```

- Safety is in `tests/soak/loadStats.ts`, unit-tested: hard caps (2,000
  sockets, 600 s, 100 connects/s), sockets a multiple of four, no
  credentials in the URL, a non-local target refused until its hostname
  is typed back with `--staging-confirm`, a production hostname refused
  outright. No flag raises a cap; raising one is a reviewed code change.
- Client gates (`--gate` makes them exit 1): every requested socket
  connected; every requested table actually playing (room created, every
  join answered, every seat dealt `game:state`); every playing table
  acking at least one move; at least one round observed to finish (the
  bots vote the rematch); move-ack p99 < 250 ms; error rate < 0.1%; zero
  timed-out operations (a timed-out ack leaves no latency sample, so the
  p99 gate is blind to the slowest answers); zero mid-run disconnects —
  a seat the server drops is load it did not hold, and reconnection is
  off, so it never returns (the harness's own shutdown close is not
  counted). A run that measured nothing fails.
- Every step carries a deadline — register, ticket, connect, room
  create, join, deal, move ack, the ramp and table-start phases as
  wholes — and acks sent before the hold ends are drained for a full ack
  timeout before the report. Sockets close in `finally` on every path.
- Read beside the run, from `/metrics` and the host: event-loop lag p99
  (< 50 ms sustained), `pg_pool_waiting` 0, `pg_connection_headroom` ≥ 0,
  `redis_stream_lag_seconds` p99 < 1 s, CPU < 70%, memory < 75%. A green
  client report with a red pool is not a ceiling.
- Publish the ceiling as a manifest with the run: build SHA, instance
  size, sockets/tables, payload bytes, moves/s, server-side readings.
  Autoscale at ≤ 60% of the breaking point. Until such a run exists,
  "500 sockets/instance" is an assumption wherever it appears.
- Not covered: instance kill at peak, slow/dead consumers, store
  pauses. Those need process/store control and belong to the staging
  rehearsal.

## Backups

Vendor-neutral: these run against a `DATABASE_URL` and a directory.
Targets: **RPO ≤ 1 h** once real accounts exist (managed PITR or hourly
dumps — the host decision owns which), **RTO ≤ 1 h** measured by drill,
dumps encrypted off-host in the EU with access logged — a dump holds
password hashes, emails and live sessions.

- Scheduled dump: `npm run db:backup:encrypted`
  (`scripts/backup-encrypted.mjs`) — custom-format `pg_dump` streamed
  through AES-256-GCM under `BACKUP_ENCRYPTION_KEY` (base64 32 bytes;
  `openssl rand -base64 32`, stored outside the database and off the
  host). Plaintext exists only in the pipe; every failure path removes
  its sealed `.partial`s; no key, no dump — there is no plaintext
  fallback. Empty/stub output is refused even on a zero pg_dump exit.
  Writes `.dump.enc` + `.sha256` + `.json` manifest (taken-at as the
  dump starts, bytes, checksum, and an HMAC over all three under a key
  derived from the backup key — the checksum alone would let anyone who
  can write the sidecars re-label the dump newer than a deletion and
  move the tombstone cutoff past it). Sidecars land before the dump.
  Move all three off-host together, versioned. `npm run db:backup:prune`
  prunes plain and encrypted dumps alike, always keeping the newest of
  each kind. Plain `npm run db:backup` remains the pre-deploy dump of
  `docs/DEPLOY-RUNBOOK.md`.
- Verify: `npm run db:restore:verify -- --dump <file> --scratch-url
  <url> --tombstones <ledger> [--dry-run]` — `--tombstones` and the
  manifest are both required, dry run included (an empty ledger file is
  how "no deletions" is said). Checksum and manifest HMAC, a full
  decrypt-to-discard pass so the GCM tag verifies before any byte
  reaches a database, `pg_restore --list`, then `pg_restore --clean`
  fed from the decrypt pipe into a scratch database — name ending
  `_scratch`/`_restore_verify`/`_verify`, libpq query parameters that
  could redirect the connection refused, never `DATABASE_URL` under any
  spelling. Then row counts, tombstone replay, and a per-account check
  that the replayed account is gone from users, sessions, replays and
  the error log. Timed, so a drill produces RTO evidence. Schedule it
  against the newest dump; drill quarterly and once before launch.
- Deletion tombstones: a restore resurrects every account deleted after
  the dump. The ledger is append-only JSONL **outside the database** —
  `{"userId":"<uuid>","deletedAt":"<ISO with zone>"}` per deletion,
  written by the deletion path (wiring that write is a server change,
  not in this harness) and shipped with the backups. Replay applies
  deletions at or after the dump's taken-at, in FK order mirroring
  `server/http/deleteAccount.ts`, including `round_replays` and
  `server_errors`. Malformed or zone-less lines fail the verify rather
  than being skipped. Until the write is wired: re-run post-dump
  deletions before a restored database serves anyone.
- Not covered: PITR/WAL archiving and EU residency are host properties.
  Backup-age alerting is in § SLOs.

## SLOs

Definitions first, vendor second: `deploy/alerts.yml` is loadable by any
Prometheus-compatible scraper, and `tests/tooling/sloAlerts.test.ts`
holds every metric it names to one `server/shared/metrics.ts` exports.
Every always-exported metric also has an `absent()` rule (present-but-NaN
counts as missing for the store gauges), because a metric that disappears
silences its alert like health; exceptions are named in the test.
`deploy/alerts.test.yml` is a promtool suite, run in CI's lint job,
proving the silence-prone rules fire: stream lag through
`max_over_time`, a stuck adapter reader by read age, evictions by
`increase()`, the misconfigured counter from its seeded zeroes. Scrape
`/metrics` privately with its bearer token; test-fire each alert to the
owner once a scraper exists.

| SLO | Target | Measured by | Alert |
|---|---|---|---|
| Availability | 99.9%/mo | Synthetic login+socket+move probe (host-side, to wire) + `up` | `MurlanInstanceDown` |
| Move-ack success | ≥ 99.95% | Probe acks; `state_acks_missed_total` is the in-server proxy until then | `MurlanStateAcksMissed` |
| Table action latency | p95 < 250 ms in-region | `table_action_seconds` histogram | `MurlanActionP95Slow`, `MurlanEventLoopLag` (lag p99 > 50 ms) |
| RPO | ≤ 1 h | Backup job's last-success stamp | `MurlanBackupStale` (> 2 h), `MurlanBackupAgeUnknown` until the job publishes it |
| RTO | ≤ 1 h | Timed restore drill (§ Backups) | Drill report, quarterly |
| Launch cost | Alarm ceiling $90/mo | Host billing alarms at 50/80/100% + forecast | Host-side; no repo metric can see a bill |

Store/DB guardrails alert beside the SLOs, at the thresholds
`deploy/alerts.yml` states beside each rule: store misconfigured or
newly evicting (page), store memory > 85% for 10 m, stream lag > 1 s in
10 m or a stuck stream reader, missing metrics (absent 10 m; the scrape
target 5 m), presence sweeps failing more than twice in 15 m,
`pg_pool_waiting` > 0 for 5 m, connection headroom < 0 for 5 m, pending
round results older than 60 s.

Known gaps: no move-ack success metric and no backup-age exporter yet,
and the synthetic probe needs a vantage point outside the fleet. Each
is a host-selection wiring job; the `absent()` backup alert stays a
ticket until then so it cannot page before launch.

## Dependency audit

The gate existed (`tools/ci/audit-gate.mjs`, red on a high/critical
production advisory with a non-major fix, PR-scoped to touched
packages); what was missing was it running against the redesign branch
on a schedule — `ci.yml`'s schedule audits the default branch.
`.github/workflows/audit.yml` is that gate named for redesign: its
pull-request trigger is live in any PR into `redesign/murlan-royale`
carrying the file, but its weekly schedule is not. `.github/dependabot.yml`
is likewise written and inert: once active it raises patch/minor updates
grouped per ecosystem — npm, github-actions, docker for the Dockerfile's
digest-pinned base image — into redesign, majors ungrouped, nothing
auto-merges. The Docker build's `npm ci --no-audit` stands: the PR audit
is the audit.

That inertness is the current state: GitHub runs scheduled (and manually
dispatched) workflows only from the default branch and reads
`dependabot.yml` only from there, so while both files exist only on
`redesign/murlan-royale` there is **no weekly scheduled audit of
redesign and no Dependabot coverage at all**. Both start when these
files reach `main` — the redesign merge, or a cherry-pick ahead of it;
their branch targeting already points back at redesign.

## perMessageDeflate

Off, by a load run it failed on 2026-12-28 (`SOCKET_WIRE_OPTIONS` in
`server/socket/socket.ts`).

Decision rule, written before measuring: it becomes a *candidate* only
if, at ~2 KB state payloads, wire saving ≥ 35% **and** added CPU
≤ 0.05 ms/message. Adoption additionally requires a load run (§ Load)
against a staging build with it enabled showing move-ack p99 regression
< 10% and lag p99 still < 50 ms. Failing either bench gate is a "no"
with numbers — socket payload is ~10 KB/s/table, so bandwidth alone
never justifies CPU on the event loop.

`npm run bench:deflate` (`scripts/bench-deflate.mjs`) measures
raw-deflate wire bytes and CPU per message at 1.5/2/2.5 KB, zlib levels
1/3/6, with and without context takeover. It cannot measure ack latency
or lag; its verdict vocabulary stops at "candidate".

The load run: 100 tables of bots with a think time, the server on one core
under 1 GB, Postgres and Valkey beside it, off and on alternated. "On" is
level 1, memLevel 7, 1 KB threshold, no context takeover either way,
concurrency 4.

| | bytes/move | ack p50 | ack p99 | CPU/move | peak RSS |
|---|---|---|---|---|---|
| ~150 moves/s, off (3 runs) | 6.8 KB | 2.6–4.7 ms | 13–66 ms | 1.5–1.8 ms | 247–249 MB |
| ~150 moves/s, on (3 runs) | 2.7 KB | 7.6–14.4 ms | 62–159 ms | 2.0–2.2 ms | 291–295 MB |
| ~400 moves/s, off (3 runs) | 6.0 KB | 5.3–10.8 ms | 68–154 ms | 1.3–1.7 ms | 261–279 MB |
| ~350 moves/s, on (3 runs) | 2.5 KB | 21–80 ms | 182–320 ms | 1.6–1.8 ms | 290–308 MB |

p99 rose by 66% or more in every pair, against the 10% allowed: `ws` queues
each message through zlib on the thread pool, and an ack waits behind the
state sent before it. Keeping the context with a 2 KB window saved more
(1.6 KB/move) and was no faster (p99 124 and 266 ms against 38 and 46). It
would also have saved an iPhone nothing: React Native's SocketRocket does
not offer the extension. A state holds the viewer's hand beside names other
players chose, so a compressed length would say something about a secret to
whoever watches the wire; without a gain there is no reason to accept that.

## Logs

Written synchronously, pino's default. Buffering (`sync: false`,
`minLength: 4096`) saved at most 2.5 µs of the 10 a line costs, and no line
is written per move. In exchange a process that ran out of heap or was
killed lost all ten of its last ten lines; written synchronously, none.
