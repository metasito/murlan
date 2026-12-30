#!/usr/bin/env node
/**
 * The one way a perf number reaches a PR body (rule 51): a manifest carrying
 * both SHAs, the rig with a simulator labelled as one, the throttle, the
 * build type, the raw samples, and percentiles computed from those samples.
 * Rendering refuses a manifest missing any of it, so a hand-typed table with
 * the inconvenient field left out is not producible by the documented path.
 *
 *   node scripts/bench/perf-manifest.mjs --create <input.json>   # adds percentiles
 *   node scripts/bench/perf-manifest.mjs <manifest.json>         # prints PR table
 *
 * Schema and workflow: docs/engineering/perf/README.md. Plain Node, no dependencies.
 */
import fs from "node:fs";
import { isInvokedDirectly } from "../lib/entry.mjs";

export const RIG_KINDS = ["device", "simulator", "browser"];
export const BUILD_TYPES = ["release", "profile", "debug"];
const SHA = /^[0-9a-f]{7,40}$/i;
const PERCENTILES = [50, 95, 99];
/** Below this a p95/p99 is one sample wearing a percentile's clothes. */
export const MIN_SAMPLES = 5;
const TABLE_SAFE = /^[^|\n\r]+$/;

/** Nearest-rank percentile: the smallest sample at or above `p` percent of them. */
export function percentile(samples, p) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error("percentile needs at least one sample");
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1];
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;

/** Every way `manifest` falls short of the schema, named by field. Empty is valid. */
export function validateManifest(manifest) {
  if (!isObject(manifest)) return ["manifest: not an object"];
  const problems = [];
  for (const field of ["baseSha", "headSha"]) {
    if (!nonEmpty(manifest[field]) || !SHA.test(manifest[field])) {
      problems.push(`${field}: missing or not a git SHA`);
    }
  }
  if (nonEmpty(manifest.baseSha) && manifest.baseSha.toLowerCase() === String(manifest.headSha).toLowerCase()) {
    problems.push("baseSha/headSha: the same commit on both sides measures nothing");
  }
  if (!isObject(manifest.rig)) {
    problems.push("rig: missing");
  } else {
    if (!RIG_KINDS.includes(manifest.rig.kind)) {
      problems.push(`rig.kind: must be one of ${RIG_KINDS.join("/")}, so a simulator is labelled`);
    }
    if (!nonEmpty(manifest.rig.label)) problems.push("rig.label: missing");
    else if (!TABLE_SAFE.test(manifest.rig.label)) problems.push("rig.label: no pipes or newlines — it is printed into a PR table");
  }
  if (!isObject(manifest.throttle)) {
    problems.push("throttle: missing");
  } else {
    if (!(typeof manifest.throttle.cpu === "number" && manifest.throttle.cpu >= 1)) {
      problems.push("throttle.cpu: must be a number >= 1 (1 means unthrottled, said out loud)");
    }
    if (!nonEmpty(manifest.throttle.network)) {
      problems.push('throttle.network: missing (write "unthrottled" if it was)');
    }
  }
  if (!BUILD_TYPES.includes(manifest.buildType)) {
    problems.push(`buildType: must be one of ${BUILD_TYPES.join("/")}`);
  }
  const samples = manifest.rawSamples;
  if (!isObject(samples) || Object.keys(samples).length === 0) {
    problems.push("rawSamples: missing or empty");
  } else {
    for (const [metric, values] of Object.entries(samples)) {
      if (!TABLE_SAFE.test(metric)) {
        problems.push(`rawSamples.${metric}: metric names carry no pipes or newlines`);
      }
      if (!Array.isArray(values) || values.length < MIN_SAMPLES) {
        problems.push(`rawSamples.${metric}: at least ${MIN_SAMPLES} samples, or the percentiles are one sample in disguise`);
      } else if (!values.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) {
        problems.push(`rawSamples.${metric}: samples must be finite numbers >= 0`);
      }
    }
  }
  if (!isObject(manifest.percentiles) || Object.keys(manifest.percentiles).length === 0) {
    problems.push("percentiles: missing or empty");
  } else if (isObject(samples)) {
    for (const metric of Object.keys(samples)) {
      const claimed = manifest.percentiles[metric];
      const values = samples[metric];
      if (!isObject(claimed)) {
        problems.push(`percentiles.${metric}: missing`);
      } else if (Array.isArray(values) && values.length > 0) {
        for (const p of PERCENTILES) {
          if (claimed[`p${p}`] !== percentile(values, p)) {
            problems.push(
              `percentiles.${metric}.p${p}: ${claimed[`p${p}`]} is not what rawSamples.${metric} gives (${percentile(values, p)})`,
            );
          }
        }
      }
    }
    for (const metric of Object.keys(manifest.percentiles)) {
      if (!(metric in samples)) problems.push(`percentiles.${metric}: no rawSamples for it`);
    }
  }
  return problems;
}

/** A manifest from measured input: percentiles are computed here, never typed. */
export function createManifest(input) {
  if (!isObject(input) || !isObject(input.rawSamples)) {
    throw new Error("cannot create a manifest without rawSamples");
  }
  const percentiles = {};
  for (const [metric, values] of Object.entries(input.rawSamples)) {
    percentiles[metric] = Object.fromEntries(
      PERCENTILES.map((p) => [`p${p}`, percentile(values, p)]),
    );
  }
  const manifest = { ...input, percentiles };
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(`invalid perf manifest:\n  ${problems.join("\n  ")}`);
  return manifest;
}

/** The PR-body table. Throws, naming every missing field, rather than rendering a partial claim. */
export function renderPrTable(manifest) {
  const problems = validateManifest(manifest);
  if (problems.length) {
    throw new Error(`refusing to render a perf table:\n  ${problems.join("\n  ")}`);
  }
  const lines = [
    `Perf: \`${manifest.baseSha}\` → \`${manifest.headSha}\` · ` +
      `${manifest.rig.kind}: ${manifest.rig.label} · ` +
      `${manifest.throttle.cpu}x CPU, ${manifest.throttle.network} · ${manifest.buildType} build`,
    "",
    "| metric | n | p50 | p95 | p99 |",
    "|---|---:|---:|---:|---:|",
  ];
  for (const metric of Object.keys(manifest.rawSamples).sort()) {
    const p = manifest.percentiles[metric];
    lines.push(
      `| ${metric} | ${manifest.rawSamples[metric].length} | ${p.p50} | ${p.p95} | ${p.p99} |`,
    );
  }
  // A bench manifest (scripts/bench/perf-from-bench.mjs) also carries what percentiles
  // cannot say: how many refreshes were missed outright, and the worst frame.
  if (isObject(manifest.frameSummary)) {
    for (const [scenario, s] of Object.entries(manifest.frameSummary).sort()) {
      if (isObject(s) && Number.isFinite(s.droppedFrames) && Number.isFinite(s.worst)) {
        lines.push("", `${scenario}: ${s.droppedFrames} dropped frames, worst ${s.worst} ms at ${s.hz} Hz`);
      }
    }
  }
  return lines.join("\n");
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [flag, file] = process.argv.slice(2);
  const create = flag === "--create";
  const path = create ? file : flag;
  if (!path) {
    console.error("usage: node scripts/bench/perf-manifest.mjs [--create] <manifest.json>");
    process.exit(2);
  }
  const parsed = JSON.parse(fs.readFileSync(path, "utf8"));
  try {
    console.log(create ? JSON.stringify(createManifest(parsed), null, 2) : renderPrTable(parsed));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
