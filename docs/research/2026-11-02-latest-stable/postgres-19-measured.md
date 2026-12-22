# Postgres 16.15 against 19.0, measured (2026-12-22, #1913)

What `postgres-19.md` predicted, checked on the GA image.

**Read the numbers with this in mind.** The machine has 4 cores and was shared with other work the
whole time: load average 9 to 29. Runs of the two majors alternate, and which goes first alternates
too, so both saw the same load, but the spread is wide and a difference under about 15 % is not
visible here. Medians, with (min–max).

## Verdict

- No behaviour differs: every reproduction in `sim/repro` gives the same outcome on both.
- Moves a second are equal, at 8 and at 32 tables.
- One query pattern is slower on 19, and the cause is a setting, not a plan: a sequential scan that
  finds its pages outside shared buffers waits for an I/O worker (§ `explain.sql`). At the median it costs under a
  millisecond on the affected lookup, and only while the CPU is overcommitted.
- 16 clients of `select 1` were 12 % slower on 19 at the median. That is inside the noise above, but
  19 lost 21 of the 30 pairs, so it should be repeated on a quiet machine.
- `uuid` with `uuidv7()` beats `varchar` with v4 on every count ADR-0016 expected.

## Set-up

- 19: `mirror.gcr.io/library/postgres:19-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8`.
- 16: `mirror.gcr.io/library/postgres:16-alpine@sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea`.
- Both containers run stock settings plus the log collector, which `load.sh` reads. Stock differs:
  19 has data checksums on, `lz4` TOAST, `io_method=worker` and JIT off; 16 has checksums off, `pglz`
  and JIT on.
- The game server in `load.sh` and `sim/repro` is the same build for both: the one before the pools
  carried `transaction_timeout`, since 16 refuses that setting at connect.
- `sim/` is `docs/research/2026-11-01-system-audit/sim/`.

## pgbench, `sim/select1.sql`

`pgbench -h localhost -p <port> -U postgres -n -f sim/select1.sql -c <C> -j <min(C,4)> -T 3 postgres`,
pgbench 19.0 for both, 30 pairs. The ratio is taken inside each pair.

| Clients | 16, tps | 19, tps | 19 ÷ 16, median (middle half) | Pairs 19 won |
|---|---|---|---|---|
| 1 | 11,998 (1,781–34,427) | 15,815 (1,574–37,752) | 1.12 (0.69–1.72) | 17 of 30 |
| 8 | 11,423 (6,044–25,499) | 9,414 (5,299–25,435) | 0.93 (0.78–1.19) | 13 of 30 |
| 16 | 13,648 (7,738–27,364) | 11,015 (6,482–29,953) | 0.88 (0.79–1.00) | 9 of 30 |
| 8, a committed 3 KB jsonb upsert | 2,370 (1,633–4,129) | 2,452 (1,507–4,113) | 1.02 (0.85–1.13) | 16 of 30 |

An earlier set of 7 pairs of 10 s gave 1.06, 0.86 and 0.96 for the first three rows: the order
changes from set to set.

## `sim/load.sh`

`PGPORT=<port> REDIS_URL=<own Valkey> PGLOG=<server log> bash sim/load.sh <tables> 1`, 5 pairs each.

| | 8 tables, 16 | 8 tables, 19 | 32 tables, 16 | 32 tables, 19 |
|---|---|---|---|---|
| Moves a second | 51.8 (50.5–54.1) | 50.4 (49.2–53.9) | 203.1 (195.6–209.3) | 200.3 (197.5–210.9) |
| Broadcast p50, ms | 8.6 | 9.8 | 46.8 | 48.5 |
| Broadcast p99, ms | 45.4 | 41.0 | 149.6 | 171.3 |
| Statements a move | 1.15 (1.03–1.24) | 1.30 (1.24–1.43) | 0.94 | 1.01 |
| Commits a move | 0.95 (0.84–1.03) | 1.10 (1.04–1.23) | 0.70 | 0.77 |

The extra statements are all one statement. Counted from the server log at 8 tables, the
`active_games` upsert ran 2,216 times a run on 19 and 1,669 on 16; every other statement ran equally
often, to within a few. A table's snapshot waits while its last write is in flight and the newer one
replaces it, so more upserts for the same moves means fewer were merged. Writes finishing sooner would
do that, but the write's own latency was not measured in this run, so the reason is not proven.

## `sim/explain.sql`

`psql -p <port> -d murlan_repro_explain -f sim/explain.sql`, seeded once per major from the same seed.
The clusters were restarted before each block of 11 runs, the first run of a block dropped: 60 runs on
16, 30 on 19 as shipped, 30 on 19 with `io_method=sync`. Execution time, ms.

| | 16 | 19 | 19, `io_method=sync` |
|---|---|---|---|
| E1 | 0.184 (0.126–4.48) | 1.012 (0.210–15.4) | 0.188 (0.129–5.20) |
| E2 | 0.074 (0.050–0.246) | 0.066 (0.045–0.125) | 0.077 (0.049–0.522) |
| E3 | 0.083 (0.058–0.606) | 0.068 (0.055–0.140) | 0.077 (0.062–0.203) |
| E4 | 11.5 (6.3–28.2) | 13.6 (7.3–24.1) | 11.6 (6.9–18.2) |
| E5 | 298 (199–506) | 369 (222–508) | 320 (224–700) |
| E6 | 246 (131–434) | 253 (164–416) | 214 (124–366) |
| E7 | 446 (301–809) | 457 (297–785) | 414 (279–587) |
| E8 | 0.758 (0.668–6.62) | 0.728 (0.614–4.57) | 0.726 (0.658–4.25) |
| E9 | 2.74 (1.99–6.51) | 2.95 (2.12–7.38) | 2.68 (2.26–8.06) |
| E10 | 0.091 (0.071–0.950) | 0.092 (0.075–0.164) | 0.091 (0.076–0.221) |
| E11 | 0.045 (0.038–0.146) | 0.045 (0.036–0.200) | 0.046 (0.034–0.214) |

**E1 is the one real difference.** It is a sequential scan of a few pages that the run before had
pushed out of shared buffers. 19 hands those reads to an I/O worker process, and with every core busy
the backend waits for that worker to be scheduled. With `io_method=sync` the backend reads for itself
and 19 matches 16. E4 and E5 lean the same way, inside the noise. In production the lookup's pages stay
in shared buffers, so nothing here argues for changing the default; on a small host whose CPU is
saturated, `io_method=sync` is the setting to try.

Two plans changed: E5's `NOT IN` is a hash anti join, and E7 uses skip scan on
`events_name_occurred_idx` (6 index searches) although `events_occurred_idx` exists.

## `sim/repro/db` and `sim/repro/srv`

All 27 runs exit 0 on both majors with the same outcomes, including ownership reclaim, the 30 s schema
lock, concurrent boots, both hand-offs and results surviving a kill at `round_over`. The rest of each run is
timing noise: the round-ending ack was 2.6–38.8 ms on 16 and 3.6–10.9 ms on 19, and the lock moved to the
other instance in 23 and 22 ms.

One size differs: 1,000 `active_games` envelopes take 1,403,300 bytes under 16's `pglz` and 1,592,591
under 19's `lz4`, 13 % more (the table 1,688 kB and 2,040 kB). `lz4` trades size for speed, and the table
holds only tables in play.

## Ids: `uuid` and `uuidv7()` against `varchar` and v4

On 19, a scratch table shaped like `events` (a primary key, a `user_id` foreign key to 50,000 rows, both
its indexes), one `INSERT … SELECT` of 1,000,000 rows after a `CHECKPOINT`, 5 rounds, order alternating.
Recorded, not a decision: ADR-0016 adopted them.

| | `varchar` + v4 | `uuid` + v4 | `uuid` + `uuidv7()` |
|---|---|---|---|
| Insert, s | 41.3 (32.8–44.8) | 33.5 (28.0–43.8) | 29.8 (20.8–33.9) |
| WAL, MB | 497.6 | 377.6 | 363.0 |
| Primary key index, MB | 76.7 | 39.8 | 31.6 |
| `user_id` index, MB | 12.8 | 10.1 | 9.8 |
| Table with indexes, MB | 237.3 | 149.7 | 141.2 |

`uuidv7()` was the fastest in all 5 rounds. WAL, table and primary-key sizes vary by under 3 % between rounds.

## What `postgres-19.md` left unverified

- 19.0 is GA. Docker Hub's `19-alpine` and `19.0-alpine` are one index, and `mirror.gcr.io` serves it
  under the same digest.
- `apt.postgresql.org` carries `postgresql-client-19` 19.0 in `main` for both `noble-pgdg` and
  `resolute-pgdg`.
- The Alpine build has `lz4`: `SHOW default_toast_compression` answers `lz4`, `SHOW password_encryption`
  answers `scram-sha-256`.
- `REPACK (CONCURRENTLY)` runs at the stock `wal_level=replica`.
- `initdb --no-data-checksums` exists; it is an `initdb` option, not one of `pg_upgrade`'s.
- The longest round-over transaction across the integration suites took 107 ms (median 9.6 ms, 158
  commits), against the app pool's 15 s `transaction_timeout`.
