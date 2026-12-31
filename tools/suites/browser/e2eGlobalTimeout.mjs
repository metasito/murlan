const DEFAULT_MS = 23 * 60_000;

/** Never off: 0 or garbage falls back to the default. CI has its job's own timeout. */
export function localGlobalTimeoutMs(env) {
  if (env.CI) return undefined;
  const n = Number(env.E2E_GLOBAL_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MS;
}
