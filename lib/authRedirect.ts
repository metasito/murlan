import { joinCode } from "./deepLink.ts";

/**
 * Where to land once the account exists. A trust boundary: on the web `next`
 * arrives in the URL, so anything but a single in-app absolute path falls back
 * to home rather than being handed to the router.
 */
export function destinationAfterAuth(next: string | undefined): string {
  if (!next) return "/";
  if (!/^\/(?!\/)[\w\-./()[\]?&=%]*$/.test(next)) return "/";
  return next;
}

/** Where `useSegments()` and `useGlobalSearchParams()` say the player is, as the `next` for `/auth`. */
export function returnPathFor(
  segments: readonly string[],
  params: Readonly<Record<string, string | string[] | undefined>>
): string {
  const place = segments[segments.length - 1] === "index" ? segments.slice(0, -1) : segments;
  const query = Object.entries(params)
    .flatMap(([key, value]) => (value === undefined ? [] : [value].flat().map((v) => [key, v] as const)))
    .map(([key, v]) => `${encodeURIComponent(key)}=${encodeURIComponent(v)}`)
    .join("&");
  return destinationAfterAuth(`/${place.join("/")}${query ? `?${query}` : ""}`);
}

let place = "/";

/** The root layout says where the player is, for what is no screen and can send them to sign in from any. */
export function standsAt(path: string): void {
  place = path;
}

export const placeNow = (): string => place;

/** What waits behind signing in, and the room it stands in, by the screen asked for. */
const WAITING = {
  "": { key: "home.lockedFriends", room: "friends" },
  friends: { key: "auth.whyFriends", room: "friends" },
  leaderboard: { key: "auth.whyRanking", room: "online" },
  history: { key: "auth.whyHistory", room: "online" },
  replay: { key: "auth.whyHistory", room: "online" },
} as const;

/** Why the player is being asked to sign in, read from where they were going. */
export function authReasonFor(next: string | undefined):
  | { key: "auth.joinCodeKept"; params: { code: string }; room: "friends" }
  | (typeof WAITING)[keyof typeof WAITING]
  | null {
  const target = destinationAfterAuth(next);
  const joining = /^\/join\/([^/?#]+)$/.exec(target);
  const code = joining && joinCode(joining[1]);
  if (code) return { key: "auth.joinCodeKept", params: { code }, room: "friends" };
  const [, online] = /^\/\(online\)\/?([^/?#]*)/.exec(target) ?? [];
  return online !== undefined && Object.hasOwn(WAITING, online) ? WAITING[online as keyof typeof WAITING] : null;
}
