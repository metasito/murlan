// The wire contract between the server and every client bundle in the field.
// Before launch nothing is bumped (docs/operations/HOSTING.md § Before launch).
// Bump PROTOCOL_VERSION with any change to this file or to a type it sends:
// tests/server/protocolVersion.test.ts holds the file, tests/server/storedShapeVersions.test.ts
// the types. Raise MIN_PROTOCOL_VERSION to turn away the bundles a change breaks.
// A bundle newer than the server is accepted: during a rolling deploy the
// client can land first, and MIN is the floor that protects the server.
import { z } from "./zod.ts";
import { matchLengthSchema } from "./gameStateSchema.ts";
import type { Card, GameState, MatchLength, Player } from "../lib/game/gameEngine.ts";
import { cardOf, type Packed } from "./packedCards.ts";
import type { FriendRequestAccepted, FriendRequestIncoming } from "./http.ts";
import type * as Inbound from "./socketSchemas.ts";
import type { TranslationParams } from "./i18n.ts";

export const PROTOCOL_VERSION = 2;
export const MIN_PROTOCOL_VERSION = 1;

/** The handshake's refusal for a bundle older than MIN_PROTOCOL_VERSION. */
export const CLIENT_OUTDATED = "CLIENT_OUTDATED";

/** The handshake's refusal when the server could not check the credential, as against a bad one. */
export const AUTH_UNAVAILABLE = "AUTH_UNAVAILABLE";

/** A seat as one viewer receives it: every hand but theirs is blanked. */
/** `userId`: the account sitting there now, for whoever is not told the room's roster; none for a bot. */
export type WirePlayer = Player & { handCount: number; vacated: boolean; userId?: string };

/** An exchange as one viewer receives it; who sees which card is `visibleExchangePhase`'s (server/game/onlineGameLogic.ts). */
export type WireExchangePhase =
  | { kind: "twoJokers"; winnerIdx: number; loserIdx: number }
  | { kind: "open"; winnerIdx: number; loserIdx: number; cardFromLoser: Card }
  | { kind: "settled"; winnerIdx: number; loserIdx: number; cardToLoser?: Card; cardFromLoser?: Card };

/** A state the table is drawn from: the engine's own offline, or one viewer's online. */
export type ViewedGameState = Omit<GameState, "exchangePhase"> & {
  exchangePhase?: WireExchangePhase;
  /** How many are watching; absent for nobody. */
  watchers?: number;
};

/**
 * Where a state stands in its table's order. A client applies a state only above the last one it
 * applied for that `roomId`: a newer `epoch` (a new owner) always wins, and within one epoch the
 * higher `seq`.
 */
export interface StateOrder {
  roomId: string;
  epoch: number;
  seq: number;
}

/** One viewer's table, before it takes its place in the order. */
export type ViewerGameState = Omit<ViewedGameState, "players"> & {
  players: WirePlayer[];
  viewerSeatIndex: number | null;
  turnDeadlineMs?: number;
  turnRemainingMs: number;
  /** Opaque to the client: a move intent echoes it as `turn`, and the server refuses one that names any other. */
  turn: string;
};

export type OrderedGameState = ViewerGameState & StateOrder;

/** As the server sends it; `gameStateSchema` makes its cards whole again. */
export type PackedGameState = Packed<OrderedGameState>;

/** As a client reads it: every state carries its order. */
export type WireGameState = OrderedGameState;

export interface WireRoomState {
  roomId: string;
  code: string;
  hostUserId: string | null;
  status: "waiting" | "in_progress" | "finished";
  gameMode: "free_for_all" | "teams";
  visibility: "public" | "private";
  maxPlayers: number;
  /** The table deals itself once full, rather than waiting for its host. */
  autoStart: boolean;
  /** The accounts the match counts for on the ladder, or would, dealt to the people here now; absent once finished. */
  rankedFor?: string[];
  /** `away`: the connection is lost and a waiting room is holding the seat for its player's return. */
  players: { seatIndex: number; userId: string; username: string; /** Absent where the room is told from the running game alone. */ figure?: number | null; away?: true }[];
  /** Remaining, never a deadline: the client's clock is not the server's. */
  seatHolds: { seatIndex: number; username: string; expiresInMs: number }[];
}

export interface ServerPayload {
  code?: string;
  message?: string;
  params?: TranslationParams;
}

/** `graceMs` is how long the answering server holds a seat dropped mid-round. */
export type RejoinRefusal = ServerPayload & { roomId?: string; graceMs?: number };

interface SeatEvent {
  userId: string;
  username: string;
  seatIndex: number;
}

/** Who said a reaction or a phrase. A reader silences by `userId`: a seat changes hands and a name can be changed. */
export interface Speaker {
  fromSeat: number;
  userId: string;
  username: string;
}

/** A seat the server could not place is sent as `null`. */
type MaybeSeated = Omit<SeatEvent, "seatIndex"> & { seatIndex: number | null };

/** What changed at a reclaimed seat while a bot held it; `cards` only for a deal still in play. */
export interface AwaySummary {
  rounds: number;
  points: number;
  cards: number;
}

export interface VoteState {
  votes: string[];
  total: number;
  /** The next-round vote's deadline: a reset key, never read as a time, since device clocks drift. */
  deadlineMs?: number;
  remainingMs?: number;
}

export interface OnlineList {
  onlineIds: string[];
  /** When each friend not online was last seen. */
  lastSeen?: Record<string, string>;
  /** Changes whenever the account's friend or invite lists may have; absent when the server cannot tell. */
  social?: string;
  /** How long ago that last changed; absent when it is not known to have. A length, never a time: device clocks drift. */
  socialAgeMs?: number;
}

/** The seat an account holds when it connects, from whichever device took it: `live` is a match, otherwise a waiting room. */
export interface HeldSeat {
  roomId: string;
  code: string;
  live: boolean;
}

export interface ServerToClientEvents {
  "game:state": (state: PackedGameState, ack: () => void) => void;
  "game:round_over": (payload: RoundOverPayload) => void;
  "room:state": (room: WireRoomState) => void;
  "game:started": () => void;
  "game:match_state": (match: { target: number; length: MatchLength; roundsPlayed: number; scores: Record<string, number>; rankedFor?: string[] }) => void;
  "game:vote_state": (votes: VoteState) => void;
  "game:end_match_vote_state": (votes: VoteState) => void;
  /** Ordered as the last state built for the table: a state at or below it was built before it. */
  "game:turn_deadline": (deadline: TurnDeadline) => void;
  "game:notification": (notice: ServerPayload & { type: string }) => void;
  "game:player_left": (seat: SeatEvent) => void;
  "game:seat_bot_takeover": (seat: SeatEvent & ServerPayload) => void;
  "game:player_disconnected": (seat: MaybeSeated & ServerPayload) => void;
  "game:player_reconnected": (seat: MaybeSeated & ServerPayload) => void;
  /** To the reclaiming player alone, once the reclaim is applied, and only when something changed; it may arrive before that table's `game:state`. */
  "game:away_summary": (summary: AwaySummary) => void;
  /**
   * To the player alone, once the commit of the round that earned them lands: after `game:round_over`,
   * and where that commit was retried, possibly in a later round. A rejoin before the next deal hears it again.
   */
  "game:achievements_unlocked": (unlocked: { achievementIds: string[] }) => void;
  "game:rejoin_failed": (refusal: RejoinRefusal) => void;
  /** Who sits, or sat, at the table and what they chose to be drawn as, to one account arriving at it: the state has names alone. */
  "game:figures": (people: { username: string; figure: number | null }[]) => void;
  "game:reaction": (reaction: { emoji: string } & Speaker) => void;
  /** Not a shape of `game:reaction`: a phrase is words, a reaction is an emoji. */
  "game:phrase": (said: { phrase: string } & Speaker) => void;
  "game:error": (error: ServerPayload) => void;
  "room:error": (error: ServerPayload) => void;
  "socket:error": (error: ServerPayload) => void;
  /** This instance is shutting down: the first reconnect waits at least `reconnectAfterMs`. */
  "server:draining": (notice: { reconnectAfterMs: number }) => void;
  "friend:error": (error: ServerPayload) => void;
  "seat:held": (seat: HeldSeat) => void;
  "friend:online_list": (list: OnlineList) => void;
  "friend:invite": (invite: { from: string; roomCode: string }) => void;
  "friend:invite_retired": (invite: { roomCode: string }) => void;
  "friend:room_joinable": (invite: { roomCode: string; joinable: boolean }) => void;
  "friend:status": (status: { userId: string; online: boolean; lastSeen?: string }) => void;
  "friend:request_incoming": (request: FriendRequestIncoming) => void;
  "friend:request_accepted": (request: FriendRequestAccepted) => void;
}

/** How the server answers an intent: `ok: false` is a refusal, as against no answer at all. */
export interface IntentReply {
  ok: boolean;
  code?: string;
}

/** Each intent and the schema the server parses it with, which is also its payload's type. */
export interface IntentSchemas {
  "room:create": typeof Inbound.RoomCreateSchema;
  "room:join": typeof Inbound.RoomJoinSchema;
  "room:spectate": typeof Inbound.RoomSpectateSchema;
  "room:rejoin": typeof Inbound.RoomRejoinSchema;
  "room:unspectate": typeof Inbound.NoPayloadSchema;
  "room:leave": typeof Inbound.RoomLeaveSchema;
  "room:setVisibility": typeof Inbound.RoomSetVisibilitySchema;
  "room:quickmatch": typeof Inbound.RoomQuickmatchSchema;
  "room:start": typeof Inbound.RoomStartSchema;
  "game:play": typeof Inbound.GamePlaySchema;
  "game:pass": typeof Inbound.GamePassSchema;
  "game:rematch_vote": typeof Inbound.GameVoteSchema;
  "game:end_match_vote": typeof Inbound.GameVoteSchema;
  "game:rejoin": typeof Inbound.GameRejoinSchema;
  "game:reaction": typeof Inbound.GameReactionSchema;
  "game:phrase": typeof Inbound.GamePhraseSchema;
  "game:exchange_give_card": typeof Inbound.GameExchangeGiveCardSchema;
}

export type IntentEvent = keyof IntentSchemas;

/** `z.input`, not `z.infer`: the client sends what the schema accepts, before its transforms. */
export type IntentPayload<E extends IntentEvent> = Exclude<z.input<IntentSchemas[E]>, undefined | null>;

type IntentEvents = {
  [E in IntentEvent]: (message: IntentPayload<E> & { intentId?: string }, ack: (reply: IntentReply) => void) => void;
};

export interface ClientToServerEvents extends IntentEvents {
  "friend:invite": (
    invite: z.input<typeof Inbound.FriendInviteSchema>,
    ack: (reply: IntentReply) => void
  ) => void;
  "friend:get_online_list": () => void;
  /** Answered at once, behind no intent and no read: whether the connection still carries anything. */
  "socket:probe": (payload: Record<string, never>, ack: (reply: IntentReply) => void) => void;
  "socket:visibility": (visibility: z.input<typeof Inbound.VisibilitySchema>) => void;
}

/** The schema behind every inbound event, by the name `onEvent` registers it under. */
export type InboundSchemas = IntentSchemas & {
  "friend:invite": typeof Inbound.FriendInviteSchema;
  "friend:get_online_list": typeof Inbound.NoPayloadSchema;
  "socket:probe": typeof Inbound.NoPayloadSchema;
  "socket:visibility": typeof Inbound.VisibilitySchema;
};

// Tolerant on purpose: each checks what rendering dereferences and passes the
// rest through, so a field a newer server adds never refuses a state.
const card = z.pipe(
  z.string().check(z.refine((id) => cardOf(id) !== undefined, "a card the deck does not hold")),
  z.transform((id) => cardOf(id)!),
);

const wirePlayer = z.looseObject({ id: z.string(), name: z.string(), hand: z.array(card), handCount: z.number() });

export const gameStateSchema = z.looseObject({
  players: z.array(wirePlayer).check(z.minLength(1)),
  currentTurnIndex: z.number(),
  roundOver: z.boolean(),
  finishingOrder: z.array(z.string()),
  // Looser than parseGameState's tally on purpose: the server already held its state to that,
  // and a stricter wire would refuse a state over a tally a newer server reshaped.
  playedRanks: z.array(z.number()),
  openingCard: z.nullable(card),
  lastPlayedCombination: z.nullable(z.looseObject({ cards: z.array(card) })),
  startReason: z.optional(z.looseObject({ card: z.optional(card) })),
  exchangePhase: z.optional(z.looseObject({ cardFromLoser: z.optional(card), cardToLoser: z.optional(card) })),
  turn: z.string(),
  turnRemainingMs: z.number(),
  watchers: z.optional(z.number()),
});

/** One seat's line on the end-of-round scoreboard, in every identity it is indexed by. */
const scoreLine = z.object({
  seatIndex: z.number(),
  /** The engine player id the finishingOrder and the match winners are stated in. */
  engineId: z.string(),
  userId: z.nullable(z.string()),
  username: z.string(),
  points: z.number(),
  total: z.number(),
  /**
   * The seat is a human's that left, played on by the engine. `username` is
   * still the person's real name — the client renders the departed label
   * itself, through `t()`, rather than reading it off the wire as text.
   */
  vacated: z.boolean(),
});

const ratingAfter = z.object({
  rating: z.number(),
  rounds: z.number(),
  /** What the whole match has done to the rating so far; absent where a restart lost the count. */
  matchDelta: z.optional(z.number()),
});

/**
 * `game:round_over`, as the server states it and the client reads it: every field required, so a
 * server that stops sending one is refused rather than read as one that never did.
 */
const roundOverFields = z.object({
  /** Finish order, as engine player ids. */
  finishingOrder: z.array(z.string()),
  scores: z.array(scoreLine),
  matchTarget: z.number(),
  matchLength: matchLengthSchema,
  roundsPlayed: z.number(),
  matchOver: z.boolean(),
  matchWinnerIds: z.array(z.string()),
  matchContinues: z.boolean(),
  isDraw: z.boolean(),
  /**
   * By user id, and empty for a round that earns no rating, or whose results
   * commit failed: the deltas the commit wrote (server/game/roundResults.ts).
   */
  ratingDeltas: z.record(z.string(), z.number()),
  /**
   * Each rated seat's standing as the round's commit left it, keyed as
   * `ratingDeltas`.
   */
  ratingsAfter: z.record(z.string(), ratingAfter),
  /**
   * Whether this round wrote a `GET stats/history` row — a bot-majority
   * table writes none. Wider than `ratingDeltas` being empty: a teams round
   * is recorded and unrated.
   */
  recorded: z.boolean(),
  /**
   * Everybody left the match before its first point
   * (docs/product/GAME-RULES.md § Decisions) — nothing earned, nothing taken, rated for nobody.
   * `finishingOrder` and `scores` are empty and `recorded` is false alongside it;
   * false for every other round, voided or not.
   */
  voided: z.boolean(),
});

export const roundOverSchema = z.looseObject(roundOverFields.shape);

export type RoundOverPayload = z.infer<typeof roundOverFields>;
export type ScoreLine = z.infer<typeof scoreLine>;
export type RatingAfter = z.infer<typeof ratingAfter>;

export const roomStateSchema = z.looseObject({
  roomId: z.string(),
  code: z.string(),
  status: z.enum(["waiting", "in_progress", "finished"]),
  players: z.array(z.looseObject({ seatIndex: z.number(), userId: z.string(), username: z.string() })),
});

export const turnDeadlineSchema = z.looseObject({
  turnDeadlineMs: z.optional(z.number()),
  turnRemainingMs: z.number(),
  roomId: z.string(),
  epoch: z.number(),
  seq: z.number(),
});

export type TurnDeadline = z.infer<typeof turnDeadlineSchema>;

/** The turn's time left, counted from the message's arrival; `turnDeadlineMs` is a reset key only. */
export type TurnClock = Pick<ViewerGameState, "turnDeadlineMs" | "turnRemainingMs">;

export function handCountOf(player: Player | WirePlayer): number {
  return "handCount" in player ? player.handCount : player.hand.length;
}

/** Never true offline, which vacates nobody. */
export function vacatedOf(player: Player | WirePlayer): boolean {
  return "vacated" in player && player.vacated;
}
