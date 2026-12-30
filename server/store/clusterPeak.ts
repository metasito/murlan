// server/store/clusterPeak.ts — how much cross-instance traffic the streams are sized to hold.
// deploy/runtime.json carries the launch default; the environment may move it inside the range
// the sizing in docs/operations/DEPLOY-RUNBOOK.md covers. Its own module so the boot check does not have
// to live in server/http/bootEnv.ts.
import runtime from "../../deploy/runtime.json" with { type: "json" };

export const CLUSTER_PEAK_ENV = "MURLAN_MAX_CLUSTER_MESSAGES_PER_SECOND";

/** Below this a stream's two-minute cap holds too little to ride out a peer's restart. */
export const MIN_CLUSTER_MESSAGES_PER_SECOND = 10;
/** The original design peak: past it the runbook's sizing formula has no measured entry size. */
export const MAX_CLUSTER_MESSAGES_PER_SECOND = 1000;

/** How long Redis may be unreachable before a stream starts dropping what it missed. */
export const CLUSTER_GAP_SECONDS = 120;

/** Measured on Valkey 9.1.3 with real inbox entries (docs/operations/DEPLOY-RUNBOOK.md, key-value sizing). */
const STREAM_ENTRY_BYTES = 1_821;
/** Presence, table owners, limit counters and client output buffers. */
const SMALL_KEYS_BYTES = 64 * 1024 * 1024;

/**
 * The peak in force: the environment's, or deploy/runtime.json's launch default when unset.
 * Anything else refuses, rather than trimming every stream to a typo's cap.
 */
export function resolveMaxClusterMessagesPerSecond(
  raw: string | undefined,
  manifest: number = runtime.maxClusterMessagesPerSecond
): number {
  // The manifest is hand-edited like the environment is: its launch peak is
  // held to the same range, checked even under a valid override, so a broken
  // default refuses at boot instead of surfacing when the override goes away.
  if (
    !Number.isInteger(manifest) ||
    manifest < MIN_CLUSTER_MESSAGES_PER_SECOND ||
    manifest > MAX_CLUSTER_MESSAGES_PER_SECOND
  ) {
    throw new Error(
      `deploy/runtime.json maxClusterMessagesPerSecond must be a whole number from ` +
        `${MIN_CLUSTER_MESSAGES_PER_SECOND} to ${MAX_CLUSTER_MESSAGES_PER_SECOND}, got ${JSON.stringify(manifest)}`
    );
  }
  if (raw === undefined || raw.trim() === "") return manifest;
  const parsed = Number(raw);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_CLUSTER_MESSAGES_PER_SECOND ||
    parsed > MAX_CLUSTER_MESSAGES_PER_SECOND
  ) {
    throw new Error(
      `${CLUSTER_PEAK_ENV} must be a whole number from ${MIN_CLUSTER_MESSAGES_PER_SECOND} to ` +
        `${MAX_CLUSTER_MESSAGES_PER_SECOND}, got ${JSON.stringify(raw)}`
    );
  }
  return parsed;
}

export function maxClusterMessagesPerSecond(env: Record<string, string | undefined> = process.env): number {
  return resolveMaxClusterMessagesPerSecond(env[CLUSTER_PEAK_ENV]);
}

/** Boot's range check: an out-of-range peak stops the server before it trims a stream to it. */
export function checkClusterPeakEnv(env: Record<string, string | undefined> = process.env): number {
  return maxClusterMessagesPerSecond(env);
}

/**
 * What the key-value store must hold with every stream at its cap: one inbox per instance,
 * the adapter's stream, and a retired instance's inbox through a rolling deploy, plus the
 * small keys. The runbook sizes `maxmemory` from this; the test pins the launch shape.
 */
export function streamBudgetBytes(
  instances: number,
  perSecond: number = maxClusterMessagesPerSecond()
): number {
  return (instances + 2) * perSecond * CLUSTER_GAP_SECONDS * STREAM_ENTRY_BYTES + SMALL_KEYS_BYTES;
}
