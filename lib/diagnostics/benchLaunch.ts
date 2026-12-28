import type { Href } from "expo-router";

export const isBenchHost = (host: unknown): host is string => typeof host === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

export function benchTargetHost(param: string | undefined, domain: string | undefined): string | null {
  const host = param ?? (domain ? new URL(domain).hostname : "127.0.0.1");
  return isBenchHost(host) ? host : null;
}

const SCENARIO_NAME = /^[A-Za-z][A-Za-z0-9]*$/;

const namesIn = (list: unknown): string[] => (Array.isArray(list) ? list.filter((n): n is string => typeof n === "string" && SCENARIO_NAME.test(n)) : []);

export function benchLaunchHref(extra: unknown): Href | null {
  const { benchHost: host, benchSkip, benchOnly } = (extra ?? {}) as { benchHost?: unknown; benchSkip?: unknown; benchOnly?: unknown };
  if (!isBenchHost(host)) return null;
  const skip = namesIn(benchSkip);
  const only = namesIn(benchOnly);
  return `/bench?host=${host}&scenario=${only.length ? only.join(",") : "all"}${skip.length ? `&skip=${skip.join(",")}` : ""}` as Href;
}
