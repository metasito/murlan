// Creates or updates the "monitoring" service in Coolify: Prometheus (deploy/alerts.yml),
// Alertmanager (e-mail through Resend), a blackbox probe of the public pages and Grafana.
// Safe to run again. Settings from the environment or ~/.murlan-deploy.env:
// COOLIFY_URL, COOLIFY_TOKEN, ALERT_EMAIL. The two secrets are files on the server
// (docs/operations/OPERATIONS.md § Monitoring), never values here.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const settingsFile = path.join(homedir(), ".murlan-deploy.env");
if (existsSync(settingsFile)) process.loadEnvFile(settingsFile);
const COOLIFY_URL = process.env.COOLIFY_URL;
const COOLIFY_TOKEN = process.env.COOLIFY_TOKEN;
const ALERT_EMAIL = process.env.ALERT_EMAIL;
if (!COOLIFY_URL || !COOLIFY_TOKEN || !ALERT_EMAIL) throw new Error("set COOLIFY_URL, COOLIFY_TOKEN and ALERT_EMAIL");

const GAME = "game.murlanroyale.com";
const SITE = "https://murlanroyale.com";
// Ports bind to the tailnet address only. The server needs net.ipv4.ip_nonlocal_bind=1
// (setup-vm.sh), or a reboot that starts Docker before Tailscale leaves these down.
const TAILNET_IP = new URL(COOLIFY_URL).hostname;
// Prometheus and Alertmanager have no login: refuse any address outside Tailscale's 100.64.0.0/10.
const [first, second] = TAILNET_IP.split(".").map(Number);
if (first !== 100 || second < 64 || second > 127) throw new Error(`COOLIFY_URL must hold the server's Tailscale IPv4, not ${TAILNET_IP}`);
const SECRETS = "/etc/murlan/monitoring";
const at = (port) => `http://${TAILNET_IP}:${port}`;

// Inline Compose configs, not Coolify's file mounts: those keep a file's first content for good.
// The name carries the content's hash, so a changed file recreates its container.
const configs = {};
const file = (name, target, content) => {
  const source = `${name.replace(".", "-")}-${createHash("sha256").update(content).digest("hex").slice(0, 8)}`;
  // Compose reads `$` in content as a variable.
  configs[source] = { content: content.replaceAll("$", () => "$$") };
  return { source, target };
};
const json = (value) => JSON.stringify(value, null, 2);

// The app never reads its own adapter heartbeats, so with one server this rule fires for good.
// Load it again when a second server runs.
const oneServerRules = readFileSync(path.join(root, "deploy/alerts.yml"), "utf8")
  .replace(/^ {6}- alert: MurlanStreamReaderStuck\r?\n(?:(?! {6}- alert:| {2}- name:| {6}#).*\n|\r?\n)*/m, "");

const prometheus = {
  global: { scrape_interval: "30s", evaluation_interval: "30s" },
  rule_files: ["/etc/prometheus/alerts.yml", "/etc/prometheus/probes.yml"],
  alerting: { alertmanagers: [{ static_configs: [{ targets: ["alertmanager:9093"] }] }] },
  scrape_configs: [
    {
      // Through the public address, so that "down" means down for players too.
      job_name: "murlan",
      scheme: "https",
      authorization: { credentials_file: "/run/secrets/metrics-token" },
      static_configs: [{ targets: [GAME] }],
    },
    ...[
      ["health", "health", `https://${GAME}/health/ready`],
      ["pages", "page", SITE],
    ].map(([job, module, target]) => ({
      job_name: job,
      metrics_path: "/probe",
      params: { module: [module] },
      static_configs: [{ targets: [target] }],
      relabel_configs: [
        { source_labels: ["__address__"], target_label: "__param_target" },
        { source_labels: ["__param_target"], target_label: "instance" },
        { target_label: "__address__", replacement: "blackbox:9115" },
      ],
    })),
  ],
};

const rule = (alert, expr, wait, severity, summary) => ({
  alert,
  expr,
  for: wait,
  labels: { severity },
  annotations: { summary, runbook: "docs/operations/OPERATIONS.md#incidents" },
});
const probeRules = {
  groups: [
    {
      name: "murlan-probes",
      rules: [
        rule("MurlanNotReady", 'probe_success{job="health"} == 0', "3m", "page", "Players cannot use the game. In Coolify check that murlan, murlan-postgres, murlan-valkey and cloudflared are running."),
        rule("MurlanProbeDown", 'up{job=~"health|pages"} == 0', "5m", "page", "Monitoring cannot check the game or the website. Restart the monitoring service in Coolify."),
        rule("MurlanWebsiteDown", 'probe_success{job="pages"} == 0', "10m", "ticket", "murlanroyale.com is not loading. Check GitHub Pages and the DNS in Cloudflare."),
        rule("MurlanCertificateExpiring", "probe_ssl_earliest_cert_expiry - time() < 14 * 86400", "1h", "ticket", "An HTTPS certificate expires within 14 days. Check it renews, in Cloudflare or GitHub Pages."),
      ],
    },
  ],
};

const blackbox = {
  modules: {
    health: { prober: "http", timeout: "10s", http: { preferred_ip_protocol: "ip4", fail_if_body_not_matches_regexp: ['"db":"connected","redis":"connected"'] } },
    page: { prober: "http", timeout: "10s", http: { preferred_ip_protocol: "ip4" } },
  },
};

const alertmanager = {
  global: {
    smtp_smarthost: "smtp.resend.com:587",
    smtp_from: "alerts@murlanroyale.com",
    smtp_auth_username: "resend",
    smtp_auth_password_file: "/run/secrets/resend-key",
  },
  route: {
    receiver: "email",
    group_by: ["alertname"],
    repeat_interval: "24h",
    routes: [
      // True until backups leave the server. 120h is the longest Alertmanager remembers a sent mail.
      { matchers: ['alertname="MurlanBackupAgeUnknown"'], receiver: "email", repeat_interval: "120h" },
      { matchers: ['severity="page"'], receiver: "email", repeat_interval: "3h" },
    ],
  },
  receivers: [{ name: "email", email_configs: [{ to: ALERT_EMAIL, send_resolved: true }] }],
};

const datasource = {
  apiVersion: 1,
  datasources: [{ name: "Prometheus", uid: "prom", type: "prometheus", url: "http://prometheus:9090", isDefault: true }],
};
const provider = { apiVersion: 1, providers: [{ name: "murlan", type: "file", options: { path: "/var/lib/grafana-dashboards" } }] };

// A blank line between rows: Markdown joins adjacent lines into one paragraph.
const links = `**Play** &nbsp; [game](https://${GAME}) · [ready check](https://${GAME}/health/ready) · [app admin](https://${GAME}/admin) · [website](${SITE})

**Run** &nbsp; [Coolify](${COOLIFY_URL}) · [what is firing](${at(9090)}/alerts) · [silence an alert](${at(9093)}) · [Tailscale](https://login.tailscale.com/admin/machines)

**Ship** &nbsp; [Release](https://github.com/metasito/murlan/actions/workflows/release.yml) · [images](https://github.com/metasito/murlan/pkgs/container/murlan) · [CI](https://github.com/metasito/murlan/actions) · [issues](https://github.com/metasito/murlan/issues)

**Accounts** &nbsp; [Cloudflare tunnel](https://one.dash.cloudflare.com) · [Cloudflare DNS](https://dash.cloudflare.com) · [Hetzner](https://console.hetzner.cloud) · [Resend](https://resend.com/emails) · [Expo](https://expo.dev) · [App Store Connect](https://appstoreconnect.apple.com)

**Broken?** &nbsp; [incident table](https://github.com/metasito/murlan/blob/main/docs/operations/OPERATIONS.md#incidents)`;

// Colour: `base` until the first step, then what each step says.
const steps = (base, ...more) => ({ mode: "absolute", steps: [{ color: base, value: null }, ...more.map(([value, color]) => ({ value, color }))] });
const panel = (title, description, gridPos, type, targets, defaults = {}, options = {}) => ({
  title,
  description,
  type,
  gridPos,
  datasource: { type: "prometheus", uid: "prom" },
  fieldConfig: { defaults, overrides: [] },
  options,
  targets: targets.map(([expr, legendFormat], i) => ({ refId: "ABCD"[i], expr, legendFormat })),
});
const stat = (title, description, x, expr, defaults) =>
  panel(title, description, { x, y: 7, w: 4, h: 4 }, "stat", [[expr, title]], defaults, { graphMode: "none", colorMode: "background" });
const graph = (title, description, x, y, targets, unit = "short") =>
  panel(title, description, { x, y, w: 12, h: 7 }, "timeseries", targets, { unit, min: 0 });
const dashboard = {
  uid: "murlan",
  title: "Murlan control room",
  refresh: "30s",
  time: { from: "now-6h", to: "now" },
  panels: [
    { type: "text", title: "Quick links", gridPos: { x: 0, y: 0, w: 24, h: 7 }, options: { mode: "markdown", content: links } },
    stat("Game", "Can a player use it: app, database, Valkey and tunnel.", 0, 'min(probe_success{job="health"})', {
      mappings: [{ type: "value", options: { 0: { text: "DOWN" }, 1: { text: "UP" } } }],
      thresholds: steps("red", [1, "green"]),
    }),
    stat("Problems", "Alerts firing now. The known missing-backup one is left out.", 4, 'count(ALERTS{alertstate="firing", alertname!="MurlanBackupAgeUnknown"}) or vector(0)', { thresholds: steps("green", [1, "red"]) }),
    stat("Players online", "Open connections.", 8, "sum(sockets_connected)", { thresholds: steps("blue") }),
    stat("Live matches", "Tables being played.", 12, "sum(tables_live)", { thresholds: steps("blue") }),
    stat("Certificate expires in", "Red under 14 days.", 16, "min(probe_ssl_earliest_cert_expiry - time())", { unit: "s", thresholds: steps("red", [14 * 86400, "green"]) }),
    stat("Valkey memory used", "Of its limit. A full store refuses writes.", 20, "max(store_used_memory_bytes / clamp_min(store_maxmemory_bytes, 1))", { unit: "percentunit", thresholds: steps("green", [0.7, "orange"], [0.85, "red"]) }),
    graph("Players and matches", "How busy the game is.", 0, 11, [["sum(sockets_connected)", "players"], ["sum(tables_live)", "matches"]]),
    graph("How fast a move is", "95 of 100 moves are faster than this. Target: under 0.25 s. Empty while nobody plays.", 12, 11, [["histogram_quantile(0.95, sum by (le) (rate(table_action_seconds_bucket[5m])))", "p95"]], "s"),
    graph("Server delay", "Wait before the server gets to new work. Above 50 ms players feel it.", 0, 18, [["max(event_loop_lag_p99_seconds)", "delay"]], "s"),
    graph("Database connections", "Waiting above 0 means players are queueing.", 12, 18, [["sum(pg_pool_total)", "open"], ["sum(pg_pool_idle)", "idle"], ["sum(pg_pool_waiting)", "waiting"]]),
    graph("Disconnects and rejoins", "Per 5 minutes, by reason.", 0, 25, [["sum by (reason) (increase(socket_closes_total[5m]))", "{{reason}}"], ["sum(increase(rejoins_total[5m]))", "rejoins"]]),
    graph("Page response time", "How long the public pages take to answer the probe.", 12, 25, [["probe_duration_seconds", "{{instance}}"]], "s"),
    panel("Running build", "The commit now serving.", { x: 0, y: 32, w: 24, h: 3 }, "stat", [["murlan_build_info", "{{commit}}"]], {}, { textMode: "name", graphMode: "none" }),
  ],
};

const restart = "unless-stopped";
// Long syntax: Coolify's Links menu turns "ip:port:port" into a broken address.
const port = (published, target) => ({ host_ip: TAILNET_IP, published: String(published), target });
// Without one, Coolify reports the service as "running:unknown".
const healthy = (url) => ({ test: ["CMD", "wget", "-q", "-O", "/dev/null", url], interval: "30s", timeout: "5s", retries: 5 });
const compose = {
  services: {
    prometheus: {
      image: "prom/prometheus:v3.17.0",
      restart,
      healthcheck: healthy("http://localhost:9090/-/healthy"),
      command: ["--config.file=/etc/prometheus/prometheus.yml", "--storage.tsdb.path=/prometheus", "--storage.tsdb.retention.time=30d", "--storage.tsdb.retention.size=4GB"],
      ports: [port(9090, 9090)],
      mem_limit: "600m",
      volumes: [
        "prometheus-data:/prometheus",
        `${SECRETS}/metrics-token:/run/secrets/metrics-token:ro`,
      ],
      configs: [
        file("prometheus.yml", "/etc/prometheus/prometheus.yml", json(prometheus)),
        file("alerts.yml", "/etc/prometheus/alerts.yml", oneServerRules),
        file("probes.yml", "/etc/prometheus/probes.yml", json(probeRules)),
      ],
    },
    alertmanager: {
      image: "prom/alertmanager:v0.35.1",
      restart,
      healthcheck: healthy("http://localhost:9093/-/healthy"),
      ports: [port(9093, 9093)],
      mem_limit: "128m",
      volumes: [
        "alertmanager-data:/alertmanager",
        `${SECRETS}/resend-key:/run/secrets/resend-key:ro`,
      ],
      configs: [
        file("alertmanager.yml", "/etc/alertmanager/alertmanager.yml", json(alertmanager)),
      ],
    },
    blackbox: {
      image: "prom/blackbox-exporter:v0.30.0",
      restart,
      healthcheck: healthy("http://localhost:9115/-/healthy"),
      mem_limit: "64m",
      command: ["--config.file=/etc/blackbox.yml"],
      configs: [file("blackbox.yml", "/etc/blackbox.yml", json(blackbox))],
    },
    grafana: {
      image: "grafana/grafana:13.4.1",
      restart,
      healthcheck: healthy("http://localhost:3000/api/health"),
      ports: [port(3000, 3000)],
      mem_limit: "400m",
      environment: [
        "GF_SECURITY_ADMIN_PASSWORD=${SERVICE_PASSWORD_GRAFANA}",
        "GF_USERS_ALLOW_SIGN_UP=false",
        "GF_ANALYTICS_REPORTING_ENABLED=false",
        "GF_ANALYTICS_CHECK_FOR_UPDATES=false",
        "GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false",
        "GF_NEWS_NEWS_FEED_ENABLED=false",
        // Alertmanager does the alerting and the bundled app plugins are unused: both cost memory.
        "GF_UNIFIED_ALERTING_ENABLED=false",
        "GF_PLUGINS_PREINSTALL_DISABLED=true",
        // Each data source is its own process: only Prometheus is used here.
        "GF_PLUGINS_DISABLE_PLUGINS=loki,tempo,jaeger,zipkin,cloudwatch,elasticsearch,influxdb,opentsdb,graphite,parca,mysql,mssql,stackdriver,grafana-postgresql-datasource,grafana-azure-monitor-datasource,grafana-pyroscope-datasource,grafana-testdata-datasource,grafana-advisor-app,grafana-assistantonboarding-app,grafana-exploretraces-app,grafana-lokiexplore-app,grafana-metricsdrilldown-app,grafana-pyroscope-app",
        "GOMEMLIMIT=200MiB",
        "GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH=/var/lib/grafana-dashboards/murlan.json",
      ],
      volumes: [
        "grafana-data:/var/lib/grafana",
      ],
      configs: [
        file("datasource.yml", "/etc/grafana/provisioning/datasources/murlan.yml", json(datasource)),
        file("provider.yml", "/etc/grafana/provisioning/dashboards/murlan.yml", json(provider)),
        file("dashboard.json", "/var/lib/grafana-dashboards/murlan.json", json(dashboard)),
      ],
    },
  },
  configs,
  volumes: { "prometheus-data": {}, "alertmanager-data": {}, "grafana-data": {} },
};

async function api(method, route, body) {
  const res = await fetch(`${COOLIFY_URL}/api/v1${route}`, {
    method,
    headers: { Authorization: `Bearer ${COOLIFY_TOKEN}`, Accept: "application/json", "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text}`);
  return JSON.parse(text);
}

// JSON is YAML, so the compose file needs no YAML writer.
const raw = Buffer.from(json(compose)).toString("base64");
const description = "Alerts by e-mail, graphs and quick links. Tailnet only. Built by infra/monitoring/coolify-monitoring.mjs.";
const existing = (await api("GET", "/services")).find((s) => s.name === "monitoring");
let uuid = existing?.uuid;
if (uuid) {
  await api("PATCH", `/services/${uuid}`, { description, docker_compose_raw: raw });
} else {
  const [server] = await api("GET", "/servers");
  const project = (await api("GET", "/projects")).find((p) => p.name === "murlan");
  ({ uuid } = await api("POST", "/services", {
    name: "monitoring",
    description,
    server_uuid: server.uuid,
    project_uuid: project.uuid,
    environment_name: "production",
    docker_compose_raw: raw,
  }));
}
await api("POST", `/services/${uuid}/restart`);
console.log(`monitoring ${uuid} restarting. Grafana ${at(3000)} · Prometheus ${at(9090)} · Alertmanager ${at(9093)}`);
