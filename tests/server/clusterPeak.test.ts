// tests/server/clusterPeak.test.ts — the launch peak is sized to the 1 GB Valkey tier, and
// raising it is an operator decision the boot check bounds, not a typo away.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLUSTER_PEAK_ENV,
  MAX_CLUSTER_MESSAGES_PER_SECOND,
  MIN_CLUSTER_MESSAGES_PER_SECOND,
  checkClusterPeakEnv,
  resolveMaxClusterMessagesPerSecond,
  streamBudgetBytes,
} from "../../server/store/clusterPeak.ts";
import runtime from "../../deploy/runtime.json" with { type: "json" };
import { streamMaxLen } from "../../server/store/redis.ts";

const MiB = 1024 * 1024;

test("unset or blank, the peak is the launch default in deploy/runtime.json", () => {
  assert.equal(resolveMaxClusterMessagesPerSecond(undefined), 200);
  assert.equal(resolveMaxClusterMessagesPerSecond(""), 200);
  assert.equal(resolveMaxClusterMessagesPerSecond("  "), 200);
});

test("the environment raises or lowers the peak within the proven range", () => {
  assert.equal(resolveMaxClusterMessagesPerSecond(String(MIN_CLUSTER_MESSAGES_PER_SECOND)), MIN_CLUSTER_MESSAGES_PER_SECOND);
  assert.equal(resolveMaxClusterMessagesPerSecond("500"), 500);
  assert.equal(resolveMaxClusterMessagesPerSecond(String(MAX_CLUSTER_MESSAGES_PER_SECOND)), MAX_CLUSTER_MESSAGES_PER_SECOND);
  assert.equal(checkClusterPeakEnv({ [CLUSTER_PEAK_ENV]: "500" }), 500);
});

test("boot rejects a peak outside the range or not a whole number", () => {
  for (const raw of ["0", "9", "1001", "-5", "1.5", "200x", "many"]) {
    assert.throws(
      () => checkClusterPeakEnv({ [CLUSTER_PEAK_ENV]: raw }),
      new RegExp(`${CLUSTER_PEAK_ENV}.*${MIN_CLUSTER_MESSAGES_PER_SECOND}.*${MAX_CLUSTER_MESSAGES_PER_SECOND}`),
      raw
    );
  }
});

test("the manifest's own default is held to the range, not trusted past it", () => {
  // deploy/runtime.json is edited by hand: a launch peak outside the proven
  // range must refuse at boot like an out-of-range environment value does,
  // instead of trimming every stream to a typo nobody range-checked.
  for (const manifest of [0, 9, 1001, 1.5, Number.NaN]) {
    assert.throws(
      () => resolveMaxClusterMessagesPerSecond(undefined, manifest),
      /deploy\/runtime\.json.*maxClusterMessagesPerSecond/,
      String(manifest)
    );
    assert.throws(
      () => resolveMaxClusterMessagesPerSecond("500", manifest),
      /deploy\/runtime\.json/,
      `a valid override does not excuse a broken manifest: ${manifest}`
    );
  }
  assert.equal(resolveMaxClusterMessagesPerSecond(undefined, 200), 200);
});

test("the stream cap follows the environment, so a raised peak really holds more", () => {
  const before = process.env[CLUSTER_PEAK_ENV];
  try {
    delete process.env[CLUSTER_PEAK_ENV];
    assert.equal(streamMaxLen(), 24_000);
    process.env[CLUSTER_PEAK_ENV] = "500";
    assert.equal(streamMaxLen(), 60_000);
  } finally {
    if (before === undefined) delete process.env[CLUSTER_PEAK_ENV];
    else process.env[CLUSTER_PEAK_ENV] = before;
  }
});

test("at the launch shape the derived stream budget fits the 1 GB tier with headroom", () => {
  // Pinned to the launch default (200), not whatever peak the environment
  // running this suite happens to carry.
  const budget = streamBudgetBytes(2, 200);
  assert.ok(budget <= 275 * MiB, `2 instances at the launch peak need ${(budget / MiB).toFixed(0)} MiB`);
  assert.ok(budget < 1024 * MiB / 2, "half the tier is still spare for fragmentation and small keys");
});

test("the store's maxmemory holds the launch budget without setting off the 85% memory alert", () => {
  assert.ok(streamBudgetBytes(2, runtime.maxClusterMessagesPerSecond) < 0.85 * runtime.keyValue.maxmemoryMb * MiB);
});

test("the old design peak does not fit that tier, which is why raising follows a resize", () => {
  assert.ok(streamBudgetBytes(2, 1000) > 850 * MiB);
  assert.ok(streamBudgetBytes(3, 200) > streamBudgetBytes(2, 200), "each instance adds its inbox");
});
