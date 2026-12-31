// server/game/tableActions.ts — everything one instance may ask another to do to a
// live table.
//
// Types only, deliberately: the router needs the shape and the handlers need
// the shape, and a module with no runtime imports cannot be half of a cycle.
//
// A closed union rather than forwarding the raw socket event with a stand-in
// socket. The handler bodies call `socket.emit`, `socket.join` and
// `socketRoomMap`, none of which mean anything on another instance, and a shim
// that pretends they do fails silently. Naming the actions makes what crosses
// an instance boundary something a reader can enumerate.
import type { MatchLength, Move } from "../../lib/game/gameEngine.ts";

/** Every action names the room it is about; that is how the owner is found. */
interface TableActionBase {
  /**
   * Stamped by the router, the same for every attempt of one intent — the
   * router's own forward retries and, when the client named its intent, the
   * client's retries too. Replaying a `game:pass` would take a turn twice.
   */
  id: string;
  roomId: string;
  userId: string;
}

export type TableAction =
  /** The only kind that carries a game move; the socket's three move events each build one. */
  | (TableActionBase & { kind: "move"; move: Move; turn: string })
  | (TableActionBase & { kind: "reaction"; emoji: string })
  | (TableActionBase & { kind: "phrase"; phrase: string })
  | (TableActionBase & { kind: "rematchVote"; wants: boolean })
  /** A vote to end the match outright, once a seat has been vacated — or its withdrawal. */
  | (TableActionBase & { kind: "endMatchVote"; wants: boolean })
  /**
   * The half of `game:rejoin` that needs the game. The socket's own half —
   * `socket.join`, `socketRoomMap` — stays where the socket is.
   */
  | (TableActionBase & {
      kind: "rejoin";
      connectedAt?: number;
      /** The asking socket already held the seat, so its player has not been away. Absent from an older instance. */
      seated?: boolean;
    })
  | (TableActionBase & { kind: "spectate" })
  | (TableActionBase & { kind: "unspectate" })
  | (TableActionBase & {
      kind: "startMatch";
      fillWithBots?: boolean;
      /** Raw and unresolved — a stale client can send an id this build no longer knows; getBotPersonality resolves it. */
      botPersonality?: string;
      matchLength?: MatchLength;
    })
  /**
   * A seated player's socket went away on some instance. `connectedAt` here and on `rejoin` is the
   * socket's `handshake.issued`, by the clock of the instance that took it; absent only from a peer
   * on an older revision.
   */
  | (TableActionBase & { kind: "seatLost"; connectedAt?: number })
  /** The seat is given up for good: a leave, an expired grace, a deleted account. */
  | (TableActionBase & {
      kind: "vacate";
      /** The player chose to go, which ends the match for the table. Absent from an older instance. */
      left?: boolean;
      /** The leave costs its player a wait for quick match. */
      waits?: boolean;
    })
  /** Whether `userId` still sits at the table, asked before a seat row is taken for stale. */
  | (TableActionBase & { kind: "seatHeld" })
  /** A sweep found the table ownerless while `userId`, one of its seats, is online. */
  | (TableActionBase & { kind: "resume" });

export type TableActionKind = TableAction["kind"];

/**
 * An action as a call site writes it; the router stamps the `id`, from
 * `intentId` when the client sent one.
 *
 * Distributed over the union rather than a plain `Omit`, which collapses a
 * union to the properties every member shares — dropping `move`, `emoji`
 * and the rest without a word.
 */
export type TableActionDraft = TableAction extends infer T
  ? T extends TableAction
    ? Omit<T, "id"> & { intentId?: string }
    : never
  : never;

/**
 * What an instance may do with an action for a room no instance holds.
 *
 * `create` — deal a new round. `startMatch` alone, because it is the only
 * action that brings a table into being.
 *
 * `restore` — take the room over: claim it, put the persisted game back in
 * memory and act on it. This is what makes the owning instance dying a
 * non-event, and it is limited to the actions a player is waiting on, so a
 * finished table is never woken up by a stray message.
 *
 * `forward` — do nothing. Reviving a stranded round to hand one seat to a bot
 * would set the whole table playing itself with nobody watching.
 */
export type TakeoverMode = "create" | "restore" | "forward";

export const TAKEOVER = {
  startMatch: "create",
  move: "restore",
  rematchVote: "restore",
  endMatchVote: "restore",
  rejoin: "restore",
  resume: "restore",
  seatHeld: "restore",
  reaction: "forward",
  phrase: "forward",
  spectate: "forward",
  unspectate: "forward",
  seatLost: "forward",
  vacate: "forward",
} as const satisfies Record<TableActionKind, TakeoverMode>;
