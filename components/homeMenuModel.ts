/**
 * What the home screen offers, given what the player has.
 *
 * Here rather than inline in the screen because "one card in front, the other three waiting, and one
 * thing the button does" is a rule about a set, and a screen that derives it in JSX can only be
 * checked by looking at it.
 */
export type HomeAction =
  | "returnToTable"
  | "resume"
  | "join"
  | "offline"
  | "friends"
  | "online"
  | "passAndPlay";

export type HomeMode = Extract<HomeAction, "online" | "friends" | "offline" | "passAndPlay">;

/** The four ways to play, in the order they are offered. */
export const WAYS_TO_PLAY: readonly HomeMode[] = ["online", "friends", "offline", "passAndPlay"];

export interface HomeCard {
  mode: HomeMode;
  /** Offered, but behind an account: its button leads to sign-in. */
  locked: boolean;
  /** Needs the network and the device has none: it says so and cannot be brought to the front. */
  unreachable: boolean;
}

export interface HomeMenu {
  /** The card in front. */
  front: HomeMode;
  /** What the one button does. */
  action: HomeAction;
  /** The button leads to signing in rather than to play, and says so. */
  actionNeedsAccount: boolean;
  /** The button resumes a saved match, so starting another is offered beside it. */
  offersNewMatch: boolean;
  /** The button takes a friend's invitation, so a room of one's own is offered beside it. */
  offersOwnRoom: boolean;
  /** Every way to play, in `WAYS_TO_PLAY`'s order, the front one among them. */
  cards: HomeCard[];
}

/** The two ways to play that are nothing without an account. */
const NEEDS_ACCOUNT: readonly HomeMode[] = ["friends", "online"];

export function homeMenu(has: {
  savedGame: boolean;
  account: boolean;
  /** The server has not said yet who is playing, so nothing is behind an account. */
  unknown?: boolean;
  activeRoom?: boolean;
  offline?: boolean;
  /** A friend is asking this player to their room. */
  invited?: boolean;
  /** The card the player brought to the front, until then none. */
  chosen?: HomeMode | null;
}): HomeMenu {
  const locked = !has.account && !has.unknown;
  // The way back to a held table stays open with no network, as it is the table that reconnects.
  const cards = WAYS_TO_PLAY.map((mode) => ({
    mode,
    locked: locked && NEEDS_ACCOUNT.includes(mode),
    unreachable: !!has.offline && NEEDS_ACCOUNT.includes(mode) && !(mode === "online" && has.activeRoom),
  }));
  // A table still holding a seat outranks a save: it is the only one of the two where waiting does
  // anything to the other players. Nobody meets a sign-in before a table: without an account the bots lead.
  const first: HomeMode = has.activeRoom ? "online" : has.invited && !has.offline ? "friends" : has.savedGame || has.offline || !has.account ? "offline" : "online";
  const front = cards.find((card) => card.mode === has.chosen && !card.unreachable)?.mode ?? first;
  const action: HomeAction =
    front === "online" && has.activeRoom ? "returnToTable" : front === "offline" && has.savedGame ? "resume" : front === "friends" && has.invited && !locked ? "join" : front;
  return {
    front,
    action,
    actionNeedsAccount: action === front && cards.some((card) => card.mode === front && card.locked),
    offersNewMatch: action === "resume",
    offersOwnRoom: action === "join",
    cards,
  };
}
