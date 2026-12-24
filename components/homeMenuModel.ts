/**
 * What the home screen offers, given what the player has.
 *
 * Here rather than inline in the screen because "exactly one hero, and the
 * hero is never also a tile" is a rule about a set, and a screen that derives
 * it in JSX can only be checked by looking at it.
 */
export type HomeAction =
  | "returnToTable"
  | "resume"
  | "offline"
  | "friends"
  | "online"
  | "passAndPlay";

export type HomeMode = Extract<HomeAction, "online" | "friends" | "offline" | "passAndPlay">;

/** The four ways to play, in the order they are offered. */
export const WAYS_TO_PLAY: readonly HomeMode[] = ["online", "friends", "offline", "passAndPlay"];

export interface HomeTile {
  action: HomeAction;
  /** Offered, but behind an account — it renders with a lock and routes to sign-in. */
  locked: boolean;
  /** Needs the network and the device has none: it shows why and does nothing. */
  unreachable: boolean;
}

export interface HomeMenu {
  hero: HomeAction;
  /** The hero leads to signing in rather than to play, and says so. */
  heroNeedsAccount: boolean;
  tiles: HomeTile[];
}

/** The two ways to play that are nothing without an account. */
const NEEDS_ACCOUNT: HomeAction[] = ["friends", "online"];

export function homeMenu(has: {
  savedGame: boolean;
  account: boolean;
  activeRoom?: boolean;
  offline?: boolean;
}): HomeMenu {
  // A save is the offline game, so it is resumable with no account at all.
  // Without one the hero is `online` itself, which is why the tile list below
  // is a filter and not a subtraction of some separate hero action: promoting
  // a way to play must take it out of the grid, or it is offered twice.
  // A table still holding a seat outranks both: it is the only one of the
  // three where waiting does anything to the other players.
  const hero: HomeAction = has.activeRoom
    ? "returnToTable"
    : has.savedGame
      ? "resume"
      : has.offline
        ? "offline"
        : "online";
  return {
    hero,
    heroNeedsAccount: hero === "online" && !has.account,
    // `resume` is offered nowhere else, so promoting anything over it has to
    // put it back in the grid rather than drop it.
    tiles: [...(has.savedGame ? (["resume"] as HomeAction[]) : []), ...WAYS_TO_PLAY]
      .filter((a) => a !== hero)
      .map((action) => ({
        action,
        locked: !has.account && NEEDS_ACCOUNT.includes(action),
        unreachable: !!has.offline && NEEDS_ACCOUNT.includes(action),
      })),
  };
}
