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

/** Why the player is being asked to sign in, read from where they were going. */
export function authReasonFor(next: string | undefined):
  | { key: "auth.joinCodeKept"; params: { code: string } }
  | { key: "home.lockedFriends" }
  | null {
  const target = destinationAfterAuth(next);
  const joining = /^\/join\/([^/?#]+)$/.exec(target);
  const code = joining && joinCode(joining[1]);
  if (code) return { key: "auth.joinCodeKept", params: { code } };
  if (target === "/(online)") return { key: "home.lockedFriends" };
  return null;
}
