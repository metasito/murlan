export interface AuthUser {
  id: string;
  username: string;
  /** The figure they chose to be drawn as; null or absent, the one their name draws. */
  figure?: number | null;
  /** When this account first opened the tutorial, on any device; null if never. */
  tutorialSeenAt?: string | null;
  /** Null while the account holds no address (#861) — see lib/emailNudge.ts. */
  email?: string | null;
  emailVerified?: boolean;
  /** False for an account that signs in with Apple only; absent means true. */
  hasPassword?: boolean;
  /** Whether friends are offered this account's match to watch; absent means true. */
  friendsMayWatch?: boolean;
}

const isStringOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/**
 * The cache may predate any field but `id` and `username`. A field that is
 * missing or of the wrong type stays absent — unknown until GET auth/me
 * answers — because `false` or `null` would assert something nobody said.
 */
export function parseCachedUser(raw: string | null): AuthUser | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const v = parsed as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.username !== "string") return null;
  const user: AuthUser = { id: v.id, username: v.username };
  if (v.figure === null || typeof v.figure === "number") user.figure = v.figure;
  if (isStringOrNull(v.tutorialSeenAt)) user.tutorialSeenAt = v.tutorialSeenAt;
  if (isStringOrNull(v.email)) user.email = v.email;
  if (typeof v.emailVerified === "boolean") user.emailVerified = v.emailVerified;
  if (typeof v.hasPassword === "boolean") user.hasPassword = v.hasPassword;
  if (typeof v.friendsMayWatch === "boolean") user.friendsMayWatch = v.friendsMayWatch;
  return user;
}
