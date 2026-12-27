// tests/soak/hostGuard.ts — where a harness that registers accounts and plays
// tables may point, stated so it can be tested.
//
// The load harness creates real accounts and real tables
// on whatever they are aimed at. A production hostname is refused outright —
// no flag talks the harness into it — and any other public host must be
// typed back with a confirmation flag, so a copied staging command cannot
// silently become a run against somewhere else. Loopback, private-network
// and obviously-disposable names need no confirmation: CI and a developer
// box are the common case, and friction there would only teach people to
// paste the confirmation without reading it.

const PROD_TOKENS = new Set(["prod", "production", "prd", "live"]);

/** Hostname without brackets, port or trailing dot, lower-cased. */
export function cleanHostname(raw: string): string {
  return raw.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/**
 * A hostname that says production in so many words: a `prod`, `production`,
 * `prd` or `live` label (or hyphenated part of one), not counting the TLD —
 * `murlan.live` is a domain, `live.murlan.example` is an environment.
 */
export function isProdHostname(raw: string): boolean {
  const host = cleanHostname(raw);
  const labels = host.split(".").filter(Boolean);
  const considered = labels.length > 1 ? labels.slice(0, -1) : labels;
  return considered.some((label) => label.split(/[-_]/).some((token) => PROD_TOKENS.has(token)));
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 127 || // loopback
    a === 10 || // private
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 169 && b === 254) // link-local
  );
}

/** This machine, the private network, a container/service name, or a name that cannot resolve in public DNS. */
export function isLocalHostname(raw: string): boolean {
  const host = cleanHostname(raw);
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host.startsWith("fe80:") || /^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (isPrivateIpv4(host)) return true;
  if (!host.includes(".")) return true; // a service/container name on a private network
  return [".local", ".test", ".invalid", ".internal", ".example"].some((suffix) => host.endsWith(suffix));
}

/**
 * Why `hostname` may not be targeted, or null when it may. `confirmed` is the
 * set of hostnames the operator typed back; production is refused even when
 * confirmed, because the confirmation exists to catch a wrong paste, not to
 * authorise load against live players.
 */
export function hostGuardError(
  hostname: string,
  confirmed: ReadonlySet<string>,
  what = "target",
  confirmFlag = "--confirm-host"
): string | null {
  const host = cleanHostname(hostname);
  if (isProdHostname(host)) {
    return `${what} ${host} names production; this harness registers accounts and plays tables, so it refuses production outright`;
  }
  if (!isLocalHostname(host) && !confirmed.has(host)) {
    return `${what} ${host} is not this machine or a private network: type it back with ${confirmFlag} ${host} to say this run is wanted there`;
  }
  return null;
}
