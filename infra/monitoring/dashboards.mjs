// Grafana's dashboards, one per topic. coolify-monitoring.mjs provisions them; every SQL query
// runs as the login grafana-role.sql grants (tests/integration/monitoringQueries.test.ts).

export const GAME = "game.murlanroyale.com";
export const SITE = "https://murlanroyale.com";

const PROM = { type: "prometheus", uid: "prom" };
const DB = { type: "grafana-postgresql-datasource", uid: "db" };

// Colour: `base` until the first step, then what each step says.
const steps = (base, ...more) => ({ mode: "absolute", steps: [{ color: base, value: null }, ...more.map(([value, color]) => ({ value, color }))] });

const panel = (title, description, size, type, datasource, targets, defaults = {}, options = {}) => ({
  title,
  description,
  type,
  size,
  datasource,
  fieldConfig: { defaults, overrides: [] },
  options,
  targets,
});
const prom = (pairs, instant) => pairs.map(([expr, legendFormat], i) => ({ refId: "ABCDEF"[i], expr, legendFormat, ...(instant && { instant: true, range: false, format: "table" }) }));
const query = (rawSql, format = "table") => [{ refId: "A", rawQuery: true, editorMode: "code", format, rawSql }];

const statOptions = { graphMode: "none", colorMode: "background", reduceOptions: { calcs: ["lastNotNull"], fields: "", values: false } };
const stat = (title, description, expr, defaults = { thresholds: steps("blue") }) =>
  panel(title, description, [4, 4], "stat", PROM, prom([[expr, title]]), defaults, statOptions);
const count = (title, description, rawSql, thresholds = steps("blue"), unit = "short") =>
  panel(title, description, [4, 4], "stat", DB, query(rawSql), { thresholds, unit }, statOptions);
const graph = (title, description, pairs, unit = "short", width = 12) =>
  panel(title, description, [width, 7], "timeseries", PROM, prom(pairs), { unit, min: 0, noValue: "None yet", ...(unit === "short" && { custom: { axisSoftMax: 4 } }) });
const bars = (title, description, rawSql, width = 12) =>
  panel(title, description, [width, 7], "timeseries", DB, query(rawSql, "time_series"), { min: 0, decimals: 0, custom: { drawStyle: "bars", fillOpacity: 60 } });
const table = (title, description, rawSql, width = 24, height = 8) =>
  panel(title, description, [width, height], "table", DB, query(rawSql), { custom: { inspect: true } });
const text = (title, content, height) => ({ type: "text", title, size: [24, height], options: { mode: "markdown", content } });

/** Left to right, wrapping at Grafana's 24 columns. */
function place(panels) {
  let x = 0;
  let y = 0;
  let row = 0;
  return panels.map(({ size: [w, h], ...rest }, i) => {
    if (x + w > 24) {
      x = 0;
      y += row;
      row = 0;
    }
    const placed = { id: i + 1, ...rest, gridPos: { x, y, w, h } };
    x += w;
    row = Math.max(row, h);
    return placed;
  });
}

const dashboard = (uid, title, from, panels) => ({
  uid,
  title,
  tags: ["murlan"],
  refresh: "1m",
  time: { from, to: "now" },
  // The bar at the top of every dashboard that goes to the others.
  links: [{ type: "dashboards", tags: ["murlan"], asDropdown: false, includeVars: false, keepTime: false, title: "Topics" }],
  panels: place(panels),
});

const serverErrors = (limit) => `SELECT last_seen AS "last seen", day_count AS "that day", count AS "in all", message, cause, location, sample
FROM error_groups ORDER BY last_seen DESC LIMIT ${limit}`;

export function dashboards({ coolify, at }) {
  // A blank line between rows: Markdown joins adjacent lines into one paragraph.
  const links = `**Play** &nbsp; [game](https://${GAME}) · [ready check](https://${GAME}/health/ready) · [app admin: suspend, rename](https://${GAME}/admin) · [website](${SITE})

**Run** &nbsp; [Coolify](${coolify}) · [what is firing](${at(9090)}/alerts) · [silence an alert](${at(9093)}) · [Tailscale](https://login.tailscale.com/admin/machines)

**Ship** &nbsp; [Release](https://github.com/metasito/murlan/actions/workflows/release.yml) · [images](https://github.com/metasito/murlan/pkgs/container/murlan) · [CI](https://github.com/metasito/murlan/actions) · [issues](https://github.com/metasito/murlan/issues)

**Accounts** &nbsp; [Cloudflare tunnel](https://one.dash.cloudflare.com) · [Cloudflare DNS](https://dash.cloudflare.com) · [Hetzner](https://console.hetzner.cloud) · [Resend](https://resend.com/emails) · [Expo](https://expo.dev) · [App Store Connect](https://appstoreconnect.apple.com)

**Broken?** &nbsp; [incidents](https://github.com/metasito/murlan/blob/main/docs/operations/OPERATIONS.md#incidents) · [restore the database](https://github.com/metasito/murlan/blob/main/docs/operations/OPERATIONS.md#restore-the-database) · [roll back](https://github.com/metasito/murlan/blob/main/docs/operations/OPERATIONS.md#roll-back-by-hand) · [server is gone](https://github.com/metasito/murlan/blob/main/docs/operations/OPERATIONS.md#the-server-is-gone)`;

  return [
    dashboard("murlan", "Overview", "now-6h", [
      text("Quick links", links, 7),
      stat("Game", "Can a player use it: app, database, Valkey and tunnel.", 'min(probe_success{job="health"})', {
        mappings: [{ type: "value", options: { 0: { text: "DOWN" }, 1: { text: "UP" } } }],
        thresholds: steps("red", [1, "green"]),
      }),
      stat("Problems", "Alerts firing now. The known missing-backup one is left out.", 'count(ALERTS{alertstate="firing", alertname!="MurlanBackupAgeUnknown"}) or vector(0)', { thresholds: steps("green", [1, "red"]) }),
      stat("Players online", "Open connections.", "sum(sockets_connected)"),
      stat("Live matches", "Tables being played.", "sum(tables_live)"),
      count("Server errors today", "Log lines at error level since midnight UTC.", "SELECT coalesce(sum(day_count), 0) FROM error_groups WHERE last_seen >= date_trunc('day', now() AT TIME ZONE 'UTC')", steps("green", [1, "orange"])),
      count("App crashes, 24 h", "Errors reported by players' devices.", "SELECT count(*) FROM client_errors WHERE occurred_at >= (now() AT TIME ZONE 'UTC') - interval '1 day'", steps("green", [1, "orange"])),
      {
        ...panel("What is firing", "Empty is good. What to do about each is on the Prometheus alerts page (quick links, what is firing).", [24, 5], "table", PROM, prom([['ALERTS{alertstate="firing", alertname!="MurlanBackupAgeUnknown"}', ""]], true), { noValue: "Nothing is firing" }),
        transformations: [{ id: "organize", options: { excludeByName: { Time: true, __name__: true, alertstate: true, Value: true, slo: true } } }],
      },
      graph("Players and matches", "How busy the game is.", [["sum(sockets_connected)", "players"], ["sum(tables_live)", "matches"]]),
      graph("How fast a move is", "95 of 100 moves are faster than this. Target: under 0.25 s. Empty while nobody plays.", [["histogram_quantile(0.95, sum by (le) (rate(table_action_seconds_bucket[5m])))", "p95"]], "s"),
      table("Latest server errors", "Newest first. The whole list is under Errors and reports.", serverErrors(5), 24, 6),
      panel("Running build", "The commit now serving.", [24, 3], "stat", PROM, prom([["murlan_build_info", "{{commit}}"]]), {}, { textMode: "name", graphMode: "none" }),
    ]),

    dashboard("murlan-players", "Players", "now-30d", [
      count("Accounts", "All accounts.", "SELECT count(*) FROM users"),
      count("New, 7 days", "Accounts made in the last week.", "SELECT count(*) FROM users WHERE created_at >= now() - interval '7 days'"),
      count("Played today", "Players with a finished round in 24 h.", "SELECT count(DISTINCT user_id) FROM round_history WHERE finished_at >= (now() AT TIME ZONE 'UTC') - interval '1 day'"),
      count("Played this week", "Players with a finished round in 7 days.", "SELECT count(DISTINCT user_id) FROM round_history WHERE finished_at >= (now() AT TIME ZONE 'UTC') - interval '7 days'"),
      count("Seen, not playing", "Opened the game this week but finished no round.", `SELECT count(*) FROM users u WHERE u.last_seen >= (now() AT TIME ZONE 'UTC') - interval '7 days'
AND NOT EXISTS (SELECT 1 FROM round_history m WHERE m.user_id = u.id AND m.finished_at >= (now() AT TIME ZONE 'UTC') - interval '7 days')`),
      count("Rooms open now", "Waiting or in progress.", "SELECT count(*) FROM rooms WHERE status <> 'finished'"),
      bars("New accounts a day", "", `SELECT date_trunc('day', created_at) AS time, count(*) AS accounts FROM users WHERE $__timeFilter(created_at) GROUP BY 1 ORDER BY 1`),
      bars("Active players a day", "", `SELECT date_trunc('day', finished_at) AS time, count(DISTINCT user_id) AS players FROM round_history WHERE $__timeFilter(finished_at) GROUP BY 1 ORDER BY 1`),
      table("How far players get, per day", "How many times each step was taken, and by how many players.", `SELECT day::text AS day, name AS step, count AS times, players FROM usage_daily WHERE $__timeFilter(day) ORDER BY day DESC, name LIMIT 200`, 12),
      table("Do new players play?", "By the week they joined.", `SELECT date_trunc('week', u.created_at)::date::text AS "joined week", count(*) AS joined,
count(*) FILTER (WHERE EXISTS (SELECT 1 FROM round_history m WHERE m.user_id = u.id)) AS "finished a round"
FROM users u WHERE u.created_at >= now() - interval '60 days' GROUP BY 1 ORDER BY 1 DESC`, 12),
      table("Newest accounts", "Suspend or rename on the app admin page.", `SELECT username, created_at AS joined, last_seen AS "last seen", email_verified_at IS NOT NULL AS "email checked", suspended_at IS NOT NULL AS suspended
FROM users ORDER BY created_at DESC LIMIT 50`, 12),
      table("Ladder", "Best ratings, newest season first.", `SELECT r.season, u.username, r.rating, r.rounds FROM user_ratings r JOIN users u ON u.id = r.user_id ORDER BY r.season DESC, r.rating DESC LIMIT 50`, 12),
      table("How tables play out", "By number of players, in the chosen period.", `SELECT player_count AS "players at table", count(*) AS results, round(avg(points)::numeric, 1) AS "average points", count(*) FILTER (WHERE abandoned) AS abandoned
FROM round_history WHERE $__timeFilter(finished_at) GROUP BY 1 ORDER BY 1`, 12, 6),
      table("Rooms by status", "", `SELECT status::text AS status, count(*) AS rooms FROM rooms GROUP BY 1 ORDER BY 2 DESC`, 12, 6),
    ]),

    dashboard("murlan-errors", "Errors and reports", "now-30d", [
      table("Server errors", "Our fault, one row per cause. Open a cell's eye icon to read the full line.", serverErrors(100), 24, 10),
      table("Who a server error hit", "Where the error concerned one account. Deleting the account removes it here.", `SELECT h.last_seen AS "last seen", u.username, h.count AS times, g.message, g.cause
FROM error_group_users h JOIN users u ON u.id = h.user_id JOIN error_groups g ON g.fingerprint = h.fingerprint ORDER BY h.last_seen DESC LIMIT 100`),
      table("Caused by a player", "Nothing to fix here, and never counted as a server error. An address refused: the mail provider will not deliver to what the player typed.", `SELECT day::text AS day, 'E-mail address refused' AS what, count AS times, players
FROM usage_daily WHERE name = 'mail.sendFailed.recipient' AND $__timeFilter(day) ORDER BY day DESC`, 24, 6),
      table("App crashes, by cause", "From players' devices, in the chosen period, and who hit each. An iPhone or Android stack is read with npm run crash (OPERATIONS.md, App crashes).", `SELECT max(c.occurred_at) AS "last seen", count(*) AS times, string_agg(DISTINCT u.username, ', ') AS who, min(c.message) AS message,
min(c.screen) AS screen, string_agg(DISTINCT c.platform, ', ') AS platforms, (array_agg(c.app_version ORDER BY c.occurred_at DESC))[1] AS "latest version", (array_agg(c.stack ORDER BY c.occurred_at DESC))[1] AS "latest stack"
FROM client_errors c LEFT JOIN users u ON u.id = c.user_id WHERE $__timeFilter(c.occurred_at) GROUP BY c.fingerprint ORDER BY 1 DESC LIMIT 100`, 24, 10),
      table("Bug reports", "What players wrote.", `SELECT b.created_at AS at, u.username, b.description, b.screen, b.app_version AS version, b.platform, b.locale, b.resolved
FROM bug_reports b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC LIMIT 100`),
      table("Player reports", "One player reporting another.", `SELECT p.created_at AS at, p.reported_username AS reported, u.username AS by, p.reason, p.details, p.mailed_at IS NOT NULL AS mailed
FROM player_reports p LEFT JOIN users u ON u.id = p.reporter_id ORDER BY p.created_at DESC LIMIT 100`),
      table("Suspended accounts", "Restore them on the app admin page.", `SELECT username, suspended_at AS since FROM users WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC`, 24, 6),
    ]),

    dashboard("murlan-server", "Game server", "now-6h", [
      graph("Move time by kind", "95th percentile.", [["histogram_quantile(0.95, sum by (le, kind) (rate(table_action_seconds_bucket[5m])))", "{{kind}}"]], "s"),
      graph("Server delay", "Wait before the server gets to new work. Above 50 ms players feel it.", [["max(event_loop_lag_p99_seconds)", "delay"]], "s"),
      graph("Connections", "Accounts online and open websockets.", [["sum(sockets_connected)", "players"], ["sum(websockets_open)", "websockets"]]),
      graph("Why players disconnect", "Per 5 minutes.", [["sum by (reason) (increase(socket_closes_total[5m]))", "{{reason}}"]]),
      graph("Coming back", "Rejoins per 5 minutes; anything but OK is a refusal.", [["sum by (code) (increase(rejoins_total[5m]))", "{{code}}"]]),
      graph("Players replaced", "Per 5 minutes.", [["sum(increase(seat_bot_takeovers_total[5m]))", "bot took a seat"], ["sum(increase(afk_moves_total[5m]))", "moved for them"], ["sum(increase(graces_expired_total[5m]))", "did not return in time"]]),
      graph("Results waiting to be saved", "Should fall back to 0 at once.", [["sum(round_results_pending)", "rounds"], ["max(round_results_pending_age_seconds)", "oldest, seconds"]]),
      graph("Dropped or refused", "All should be 0. Per 5 minutes.", [["sum(increase(state_acks_missed_total[5m]))", "updates not confirmed"], ["sum(increase(argon2_shed_total[5m]))", "sign-ins refused, busy"], ["sum(increase(socket_cap_refusals_total[5m]))", "connections over the limit"], ["sum(increase(telemetry_rows_dropped_total[5m]))", "diagnostics lost"], ["sum(increase(table_takeovers_total[5m]))", "tables recovered"]]),
    ]),

    dashboard("murlan-machine", "Machine and data", "now-24h", [
      stat("Disk used", "The server's disk. A full disk stops the database.", '1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"}', { unit: "percentunit", thresholds: steps("green", [0.7, "orange"], [0.85, "red"]) }),
      stat("Memory used", "Of the whole server.", "1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes", { unit: "percentunit", thresholds: steps("green", [0.8, "orange"], [0.9, "red"]) }),
      stat("Server up for", "Since the last reboot.", "time() - node_boot_time_seconds", { unit: "s", thresholds: steps("blue") }),
      stat("Certificate expires in", "Red under 14 days.", "min(probe_ssl_earliest_cert_expiry - time())", { unit: "s", thresholds: steps("red", [14 * 86400, "green"]) }),
      stat("Valkey memory used", "Of its limit. A full store refuses writes.", "max(store_used_memory_bytes / clamp_min(store_maxmemory_bytes, 1))", { unit: "percentunit", thresholds: steps("green", [0.7, "orange"], [0.85, "red"]) }),
      count("Database size", "", "SELECT pg_database_size(current_database())", steps("blue"), "bytes"),
      graph("Processor", "Share of all cores in use.", [['1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m]))', "used"]], "percentunit"),
      graph("Memory", "", [["node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes", "used"], ["node_memory_MemTotal_bytes", "total"]], "bytes"),
      graph("Database connections", "Waiting above 0 means players are queueing.", [["sum(pg_pool_total)", "open"], ["sum(pg_pool_idle)", "idle"], ["sum(pg_pool_waiting)", "waiting"], ["min(pg_connection_headroom)", "spare on the server"]]),
      graph("Valkey problems", "All should be 0.", [["sum(increase(redis_reconnects_total[5m]))", "reconnects"], ["max(store_evicted_keys)", "keys thrown away"], ["max(store_rejected_connections)", "connections refused"]]),
      graph("Page response time", "How long the public pages take to answer the probe.", [["probe_duration_seconds", "{{instance}}"]], "s"),
      graph("Disk over time", "", [['node_filesystem_size_bytes{mountpoint="/"} - node_filesystem_avail_bytes{mountpoint="/"}', "used"]], "bytes"),
    ]),
  ];
}
