// tests/tooling/sloAlerts.test.ts — an alert on a metric nobody exports is
// a page that never arrives. Every metric deploy/alerts.yml names must be
// one server/shared/metrics.ts registers (or a named exception below).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const alerts = readFileSync(new URL("../../deploy/alerts.yml", import.meta.url), "utf8");
const metrics = readFileSync(new URL("../../server/shared/metrics.ts", import.meta.url), "utf8");

/** Metrics the scraper/host supplies, not the server: `up`, and what the backup job, the restore test and the update check stamp. */
const EXTERNAL = new Set(["up", "murlan_backup_last_success_timestamp_seconds", "murlan_restore_test_passed_timestamp_seconds", "murlan_reboot_required", "murlan_security_updates_waiting", "murlan_update_check_timestamp_seconds"]);
const PROMQL = new Set([
  "rate", "increase", "sum", "max", "min", "avg", "by", "le", "absent",
  "histogram_quantile", "clamp_min", "time", "and", "or", "job",
  "max_over_time",
]);

function exportedMetrics(): Set<string> {
  const names = new Set<string>();
  for (const match of metrics.matchAll(/name:\s*"([a-z0-9_]+)"/g)) names.add(match[1]!);
  for (const match of metrics.matchAll(/name:\s*`([a-z0-9_]+)\$\{/g)) names.add(match[1]!);
  for (const match of metrics.matchAll(/mirror\("([a-z0-9_]+)"/g)) names.add(match[1]!);
  // pg_pool_<state> is built from the state list beside it.
  for (const state of ["total", "idle", "waiting"]) names.add(`pg_pool_${state}`);
  // store_<field> gauges are built from the field table.
  for (const match of metrics.matchAll(/\["[a-z_]+",\s*"(store_[a-z_]+)"/g)) names.add(match[1]!);
  return names;
}

test("every metric an alert names is exported, external, or PromQL", () => {
  const exported = exportedMetrics();
  assert.ok(exported.size > 15, `only found ${exported.size} exported metrics; the scan is blind`);
  const exprLines: string[] = [];
  const lines = alerts.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s+)expr:\s*(.*)$/.exec(lines[i]!);
    if (!match) continue;
    if (match[2] !== "|") {
      exprLines.push(match[2]!);
      continue;
    }
    const indent = match[1]!.length;
    while (i + 1 < lines.length && (lines[i + 1]!.trim() === "" || lines[i + 1]!.length - lines[i + 1]!.trimStart().length > indent)) {
      exprLines.push(lines[++i]!);
    }
  }
  const exprs = exprLines.join("\n").replace(/"[^"]*"/g, "");
  const named = new Set([...exprs.matchAll(/[a-z][a-z0-9_]{2,}/g)].map((m) => m[0]));
  const unknown = [...named].filter((name) => {
    if (PROMQL.has(name) || EXTERNAL.has(name) || exported.has(name)) return false;
    // Histogram series ride the registered base name.
    return ![...exported].some((base) => name === `${base}_bucket` || name === `${base}_sum` || name === `${base}_count`);
  });
  assert.deepEqual(unknown, [], "alerts name metrics the server does not export");
});

test("each alert carries severity, summary and a runbook that exists in the repo", () => {
  const blocks = alerts.split(/^\s+- alert: /m).slice(1);
  assert.ok(blocks.length >= 10, `${blocks.length} alerts`);
  for (const block of blocks) {
    const name = block.split("\n")[0];
    assert.match(block, /severity: (page|ticket)/, name);
    assert.match(block, /summary: "/, name);
    const runbook = /runbook: "([^"#]+)/.exec(block)?.[1];
    assert.ok(runbook, `${name} has no runbook`);
    assert.doesNotThrow(() => readFileSync(new URL(`../../${runbook}`, import.meta.url)), `${name}: ${runbook}`);
  }
});

test("every alerted metric has an absent() rule or a named reason it cannot", () => {
  // A metric that stops being exported silences its alert, which reads as
  // health. The exceptions are the ones absent() cannot judge: the action
  // histogram is absent until the first action on a quiet server, the store
  // memory gauges are present-but-NaN when INFO stops answering (covered by
  // store_evicted_keys' NaN rule), and read-age rides the lag metric's
  // absence (both streams are always exported together).
  const EXCEPTIONS = new Map([
    ["table_action_seconds_bucket", "absent until the first table action"],
    ["store_used_memory_bytes", "present-but-NaN; covered by store_evicted_keys"],
    ["store_maxmemory_bytes", "present-but-NaN; covered by store_evicted_keys"],
    ["redis_stream_read_age_seconds", "exported with redis_stream_lag_seconds"],
    ["murlan_reboot_required", "stamped with murlan_update_check_timestamp_seconds"],
    ["murlan_security_updates_waiting", "stamped with murlan_update_check_timestamp_seconds"],
  ]);
  const absentCovered = new Set([...alerts.matchAll(/absent\(([a-z0-9_]+)/g)].map((m) => m[1]!));
  assert.ok(absentCovered.size >= 8, `only ${absentCovered.size} absent() rules; the scan is blind`);
  const exprs = [...alerts.matchAll(/^\s+expr: (.+)$/gm)].map((m) => m[1]!).join("\n").replace(/"[^"]*"/g, "");
  const named = new Set(
    [...exprs.matchAll(/[a-z][a-z0-9_]{2,}/g)].map((m) => m[0]).filter((name) => !PROMQL.has(name))
  );
  const uncovered = [...named].filter((name) => !absentCovered.has(name) && !EXCEPTIONS.has(name));
  assert.deepEqual(uncovered, [], "alerted metrics with no absent() rule and no named exception");
});

test("the fireable-risk rules keep the shapes promtool proves", () => {
  const block = (name: string) => {
    const at = alerts.indexOf(`- alert: ${name}`);
    assert.ok(at !== -1, name);
    return alerts.slice(at, alerts.indexOf("\n      - alert:", at + 1) === -1 ? undefined : alerts.indexOf("\n      - alert:", at + 1));
  };
  // The lag gauge decays to 0 after 30s unread: a `for:` on a plain
  // comparison can never elapse, so the window must carry the memory.
  const lag = block("MurlanStreamLag");
  assert.match(lag, /max_over_time\(redis_stream_lag_seconds\[10m\]\) > 1/);
  assert.doesNotMatch(lag, /^\s+for:/m, "a for: on the decaying lag gauge is un-fireable");
  // Cumulative since store start: `> 0` pages forever over history.
  assert.match(block("MurlanStoreEvicting"), /increase\(store_evicted_keys\[15m\]\) > 0/);
  // The promtool suite names every rule family whose silence is the risk,
  // and CI runs it (lint job) — a test file nothing executes is a claim.
  const promTests = readFileSync(new URL("../../deploy/alerts.test.yml", import.meta.url), "utf8");
  assert.match(promTests, /rule_files:\s*\n\s*- alerts\.yml/);
  for (const name of [
    "MurlanScrapeTargetMissing", "MurlanMetricMissing", "MurlanStreamLag",
    "MurlanStreamReaderStuck", "MurlanStoreEvicting", "MurlanStoreMisconfigured",
    "MurlanBackupAgeUnknown", "MurlanBackupStale", "MurlanRestoreTestFailing", "MurlanInstanceDown",
  ]) {
    assert.match(promTests, new RegExp(`alertname: ${name}`), `${name} has no promtool test`);
  }
  const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /promtool" test rules deploy\/alerts\.test\.yml/, "CI does not run the promtool suite");
  assert.match(ci, /promtool" check rules deploy\/alerts\.yml/, "CI does not check the rules file");
});
