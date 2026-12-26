export type OnlineRoute = "lobby" | "quickmatch" | "room" | "game" | "other";
export type EntrySource = "quickmatch" | "friends" | null;
export type OnlineFacts = {
  roomId: string | null;
  hasGame: boolean;
  isSpectator: boolean;
  rejoinFailed: boolean;
  /** The last table was left for the menu, not for the lobby it was entered from. */
  toMenu: boolean;
};
export type LobbyPath = "/(online)" | "/(online)/quickmatch";
export type OnlinePath = LobbyPath | "/(online)/room" | "/(online)/game";
/** Named for the `router` method that carries it: `dismissTo` goes back to `to`, or puts it in the table's place where the stack holds none. */
type ToLobby = { kind: "dismissTo"; to: LobbyPath };
/** `home` is the menu, which no path names from inside the group: `goHome` (lib/goHome.ts) leads there. */
export type Navigation = { kind: "push" | "replace"; to: OnlinePath } | ToLobby | { kind: "home" } | null;

/** Whether a navigation goes to a table being played, which opens out of the room it was set in. */
export const opensTable = (navigation: Navigation): boolean => navigation !== null && navigation.kind !== "home" && navigation.to === "/(online)/game";

/** Where a table loaded again waits for its server. */
export const TABLE_AGAIN: OnlinePath = "/(online)/game";

export const NO_TABLE: OnlineFacts = { roomId: null, hasGame: false, isSpectator: false, rejoinFailed: false, toMenu: false };

/** `useSegments()` inside the `(online)` group, as the place the router decides from. */
export function onlineRouteOf(segments: readonly string[]): OnlineRoute {
  if (segments[0] !== "(online)") return "other";
  const leaf = segments[1];
  if (leaf === undefined || leaf === "index") return "lobby";
  if (leaf === "quickmatch" || leaf === "room" || leaf === "game") return leaf;
  return "other";
}

function holdsTable(facts: Pick<OnlineFacts, "roomId" | "hasGame">): boolean {
  return facts.roomId !== null || facts.hasGame;
}

/** A leave from a table never held changes no fact `navigationFor` follows, so it owes its own way out. */
export function leaveNavigation(
  held: Pick<OnlineFacts, "roomId" | "hasGame">,
  entrySource: EntrySource
): ToLobby | null {
  return holdsTable(held) ? null : toLobby(entrySource);
}

/** The mirror of `leaveNavigation`: back to a table already held changes no fact either, while one not yet held is followed when it arrives. */
export function returnNavigation(held: Pick<OnlineFacts, "roomId" | "hasGame">, roomId: string): OnlinePath | null {
  if (held.roomId !== roomId) return null;
  return held.hasGame ? "/(online)/game" : "/(online)/room";
}

/**
 * Where an invite's banner goes when pressed: to the lobby, which says how the join it sends fares, or null to answer it at the
 * table held. Quick match is a lobby too, so the other one takes its place.
 */
export function inviteNavigation(held: Pick<OnlineFacts, "roomId" | "hasGame">, here: OnlineRoute): Navigation {
  if (holdsTable(held)) return null;
  return here === "quickmatch" ? { kind: "dismissTo", to: "/(online)" } : { kind: "push", to: "/(online)" };
}

/**
 * Whether back on the room screen asks before leaving. Off wherever `navigationFor` moves
 * away from the room: `router.replace` and `router.dismissTo` fire `beforeRemove` too, and a guard
 * left on then holds the player on a room that is gone.
 */
export function guardsRoomBack(facts: Omit<OnlineFacts, "toMenu">): boolean {
  return facts.roomId !== null && !facts.hasGame && !facts.rejoinFailed;
}

export function lobbyFor(entrySource: EntrySource): LobbyPath {
  return entrySource === "quickmatch" ? "/(online)/quickmatch" : "/(online)";
}

/** Back to the lobby under the table, never another one over it: each would cost one more back. */
function toLobby(entrySource: EntrySource): ToLobby {
  return { kind: "dismissTo", to: lobbyFor(entrySource) };
}

/**
 * Pure. One change of facts, or of where the player is, gives at most one navigation.
 * The room screen is a place only a held, unstarted room may occupy, so it is judged on
 * state; everywhere else moves only on a change, so a table already followed is not
 * followed twice.
 */
export function navigationFor(
  prev: OnlineFacts,
  next: OnlineFacts,
  here: OnlineRoute,
  entrySource: EntrySource
): Navigation {
  const atTable = here === "room" || here === "game";
  const lobby: Navigation = next.toMenu ? { kind: "home" } : toLobby(entrySource);

  // A table loaded again that is no more, or is no longer this player's, was never under a lobby.
  if (next.rejoinFailed && !prev.rejoinFailed) return here === "game" && !holdsTable(prev) ? { kind: "home" } : atTable ? lobby : null;

  if (here === "room") {
    if (next.hasGame) return { kind: "replace", to: "/(online)/game" };
    return next.roomId ? null : lobby;
  }

  if (here === "game") {
    if (prev.hasGame && next.roomId && !next.hasGame) return { kind: "replace", to: "/(online)/room" };
    return holdsTable(prev) && !holdsTable(next) ? lobby : null;
  }

  const enter = (to: OnlinePath): Navigation => ({ kind: here === "quickmatch" ? "replace" : "push", to });

  if (next.hasGame && !prev.hasGame && (next.isSpectator || !prev.roomId)) {
    return enter("/(online)/game");
  }
  if (next.roomId && next.roomId !== prev.roomId && !next.hasGame && !next.isSpectator) {
    return enter("/(online)/room");
  }
  return null;
}
