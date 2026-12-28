/** The app's own screens, as `app/` names them (tests/tooling/bundleRoutes.test.ts holds the two equal). A `[param]` is one segment. */
export const CLIENT_ROUTES = [
  "/",
  "/auth",
  "/bench",
  "/capture",
  "/game",
  "/join/[code]",
  "/lobby",
  "/profile",
  "/recover",
  "/rules",
  "/settings",
  "/tutorial",
  "/verify-email",
  "/(online)",
  "/(online)/friends",
  "/(online)/game",
  "/(online)/history",
  "/(online)/leaderboard",
  "/(online)/quickmatch",
  "/(online)/replay",
  "/(online)/room",
] as const;

/** A group's own segment may be left out of the URL, as expo-router reads it. */
export const SCREEN_PATTERNS = CLIENT_ROUTES.map((route) => {
  const body = route
    .split("/")
    .filter(Boolean)
    .map((part) => (/^\(.+\)$/.test(part) ? `(?:/\\(${part.slice(1, -1)}\\))?` : /^\[.+\]$/.test(part) ? "/[^/]+" : `/${part}`))
    .join("");
  return new RegExp(`^${body}/?$`);
});

/** Whether the app has a screen at `pathname`; anything else it answers with its not-found screen. */
export function isClientRoute(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // A malformed %-escape names no screen; it is a 404, not a 500.
    return false;
  }
  return SCREEN_PATTERNS.some((pattern) => pattern.test(decoded));
}
