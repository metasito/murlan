import runtime from "../../deploy/runtime.json" with { type: "json" };
import { HTTP } from "../../shared/http.ts";

/** The methods the player API mounts, read from its contract, plus the preflight's own. */
export const ALLOWED_METHODS = [...new Set([...Object.keys(HTTP).map((key) => key.split(" ")[0]!), "OPTIONS"])].join(", ");

/** The origin the app is served from, or `undefined` where the environment names none. */
export function publicOrigin(): string | undefined {
  return process.env.PUBLIC_HOST ? `https://${process.env.PUBLIC_HOST}` : undefined;
}

/**
 * Single source of truth for the CORS allowlist, shared by the Express
 * middleware and the socket.io server.
 */
export function allowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const own = publicOrigin();
  if (own) origins.add(own);
  for (const origin of process.env.ALLOWED_ORIGINS?.split(",") ?? []) {
    if (origin.trim()) origins.add(origin.trim());
  }
  return origins;
}

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  // No Origin header: the native app and same-origin
  // server-to-server calls. Nothing to check against, and blocking it would
  // break the mobile app.
  if (!origin) return true;
  // Localhost is only trusted with credentials outside production; the dev
  // loop needs it, production does not.
  const isLocalhost =
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:");
  if (isLocalhost && process.env.NODE_ENV !== "production") return true;
  return allowedOrigins().has(origin);
}

/**
 * Production sits behind the host's TLS terminator. Without `trust proxy`
 * Express never sees the connection as secure, so `cookie.secure = true`
 * silently drops every session cookie, and express-rate-limit keys every
 * request on the proxy IP (one global bucket for all users).
 */
export function trustProxySetting(): number | false {
  return process.env.NODE_ENV === "production" ? runtime.proxyHops : false;
}
