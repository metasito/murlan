// tests/tooling/perfManifest.test.ts — a perf claim is only as good as the rig
// it was taken on: rule 51's before/after numbers must carry both SHAs, the
// rig (simulator labelled as one), the throttle, the build type and the raw
// samples the percentiles came from, or the PR table cannot be rendered at all.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  createManifest,
  percentile,
  renderPrTable,
  validateManifest,
} from "../../scripts/bench/perf-manifest.mjs";

const input = () => ({
  baseSha: "8684f2dc",
  headSha: "0123456789abcdef0123456789abcdef01234567",
  rig: { kind: "simulator", label: "iPhone 16 Pro simulator, iOS 26" },
  throttle: { cpu: 4, network: "1.6 Mbps" },
  buildType: "release",
  rawSamples: { frameMs: [10, 12, 11, 30, 13], ttiMs: [900, 950, 920, 940, 910] },
});

describe("the perf manifest", () => {
  test("creates a manifest whose percentiles come from its raw samples", () => {
    const manifest = createManifest(input());
    assert.deepEqual(validateManifest(manifest), []);
    assert.equal(manifest.percentiles.frameMs.p50, 12);
    assert.equal(manifest.percentiles.frameMs.p95, 30);
    assert.equal(manifest.percentiles.ttiMs.p99, 950);
  });

  test("renders a PR table naming both SHAs and labelling a simulator", () => {
    const table = renderPrTable(createManifest(input()));
    assert.match(table, /8684f2dc/);
    assert.match(table, /0123456789abcdef/);
    assert.match(table, /simulator/i);
    assert.match(table, /4x CPU/);
    assert.match(table, /release/);
    assert.match(table, /\| frameMs \| 5 \| 12 \| 30 \| 30 \|/);
  });

  // The floor: each field removed in turn must refuse, or a hand-typed table
  // with the inconvenient field left out is still producible by this path.
  test("refuses to render when any required field is missing or empty", () => {
    const manifest = createManifest(input());
    for (const field of ["baseSha", "headSha", "rig", "throttle", "buildType", "rawSamples", "percentiles"]) {
      const broken = { ...manifest, [field]: undefined };
      assert.throws(() => renderPrTable(broken), new RegExp(field), field);
    }
    assert.throws(() => renderPrTable({ ...manifest, rawSamples: {} }), /rawSamples/);
    assert.throws(() => renderPrTable({ ...manifest, rawSamples: { frameMs: [] } }), /frameMs/);
    assert.throws(() => renderPrTable(null), /manifest/);
    assert.throws(() => renderPrTable({}), /baseSha/);
  });

  test("refuses an unlabelled rig, a non-SHA, and percentiles the samples do not support", () => {
    const manifest = createManifest(input());
    assert.throws(
      () => renderPrTable({ ...manifest, rig: { kind: "phone", label: "mine" } }),
      /rig\.kind/,
    );
    assert.throws(
      () => renderPrTable({ ...manifest, rig: { kind: "device", label: "  " } }),
      /rig\.label/,
    );
    assert.throws(() => renderPrTable({ ...manifest, baseSha: "main" }), /baseSha/);
    assert.throws(
      () =>
        renderPrTable({
          ...manifest,
          percentiles: { ...manifest.percentiles, frameMs: { p50: 1, p95: 1, p99: 1 } },
        }),
      /percentiles\.frameMs/,
    );
    assert.throws(
      () => renderPrTable({ ...manifest, throttle: { cpu: 0, network: "1.6 Mbps" } }),
      /throttle\.cpu/,
    );
  });

  test("percentile is nearest-rank and refuses no samples", () => {
    assert.equal(percentile([5, 1, 3], 50), 3);
    assert.equal(percentile([5, 1, 3], 100), 5);
    assert.throws(() => percentile([], 50), /sample/);
  });
});
describe("a manifest cannot flatter itself", () => {
  test("same SHA both sides, too few samples, and table injection all refuse", () => {
    const manifest = createManifest(input());
    assert.throws(() => renderPrTable({ ...manifest, headSha: manifest.baseSha }), /same commit/);
    assert.throws(
      () => createManifest({ ...input(), rawSamples: { frameMs: [10] } }),
      /at least 5 samples/,
    );
    assert.throws(
      () => renderPrTable({ ...manifest, rig: { kind: "device", label: "phone\n| fake | 1 |" } }),
      /rig\.label/,
    );
    assert.throws(
      () => createManifest({ ...input(), rawSamples: { "a|b": [1, 2, 3, 4, 5] } }),
      /metric names/,
    );
  });
});

