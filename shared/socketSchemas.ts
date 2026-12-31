import { z } from "zod";
import { gameModeSchema, matchLengthSchema } from "./gameStateSchema.ts";
import { PHRASES, REACTIONS } from "./reactions.ts";
import { ROOM_CODE_LENGTH } from "./roomCode.ts";
import { SEATS_MAX, SEATS_MIN } from "./seats.ts";
import { rowId, text } from "./text.ts";

/**
 * Runtime schemas for every inbound socket event.
 *
 * TypeScript annotations on the handler payloads are erased at runtime, so
 * without these a hand-crafted emit (`code: 42`, `cardIds: "x"`, a 1 MB
 * `emoji`) would reach the game logic and throw inside the io handler —
 * taking the whole process down for every table on the server.
 */

const IdSchema = text().min(1).max(64);

/** Events that carry no payload still receive `undefined` from socket.io. */
export const NoPayloadSchema = z
  .union([z.undefined(), z.null(), z.looseObject({})])
  .transform(() => ({}));

export const RoomCreateSchema = z.object({
  gameMode: gameModeSchema,
  maxPlayers: z.number().int().min(SEATS_MIN).max(SEATS_MAX),
});

export const RoomJoinSchema = z.object({
  code: text()
    .trim()
    .length(ROOM_CODE_LENGTH)
    .regex(/^[A-Za-z0-9]+$/, "Invalid room code"),
});

/** Watching a table. Same shape as joining one; the difference is the seat. */
export const RoomSpectateSchema = RoomJoinSchema;

/**
 * Taking back a seat in a lobby after a dropped connection. Same handle a
 * player would type, so the same shape as joining — the difference is that the
 * caller was already in the room and is not asking for a new seat.
 */
export const RoomRejoinSchema = RoomJoinSchema;

/**
 * `roomId` names a seat to give up at a table this socket is not at, which `SEATED_ELSEWHERE` told
 * the client of. Naming none leaves the room the socket is in. `crashed`: the app gave the table up, not its player.
 */
export const RoomLeaveSchema = z
  .union([z.undefined(), z.null(), z.looseObject({ roomId: rowId().optional(), crashed: z.boolean().optional() })])
  .transform((v) => ({ roomId: v?.roomId, crashed: v?.crashed }));

export const RoomSetVisibilitySchema = z.object({
  visibility: z.enum(["public", "private"]),
});

export const RoomQuickmatchSchema = z.object({
  maxPlayers: z.number().int().min(SEATS_MIN).max(SEATS_MAX),
  gameMode: gameModeSchema,
});

// Not a strict enum of BOT_PERSONALITIES: a client can send an id this
// build has since removed, and getBotPersonality (#904)
// is what resolves that to the default — rejecting the payload here instead
// would refuse the whole room:start message before it ever reaches that
// fallback. IdSchema's bound is enough to keep this a bot-personality-shaped
// string rather than an open field.
const BotPersonalitySchema = IdSchema;

/**
 * `room:start` is emitted with no payload from most call sites (rematch
 * included), so this must tolerate `undefined`/`null` the same way
 * NoPayloadSchema does — but still validate the two optional bot-fill fields
 * when the host's room does send them.
 */
export const RoomStartSchema = z
  .union([
    z.undefined(),
    z.null(),
    z.object({
      fillWithBots: z.boolean().optional(),
      botPersonality: BotPersonalitySchema.optional(),
      matchLength: z.optional(matchLengthSchema),
    }),
  ])
  .transform((v) => v ?? {});

/** Both table votes — the rematch and the end of a match a seat has been vacated from — as a toggle rather than a second event. */
export const GameVoteSchema = z.object({ wants: z.boolean() });

/** The `turn` of the wire state a move was made against, echoed untouched; the server drops one made against any other. */
const MoveTurnSchema = IdSchema;

export const GamePlaySchema = z.object({
  cardIds: z.array(IdSchema).min(1).max(14),
  turn: MoveTurnSchema,
});

export const GamePassSchema = z.object({
  turn: MoveTurnSchema,
});

export const GameRejoinSchema = z.object({
  roomId: rowId(),
});

export const GameReactionSchema = z.object({
  emoji: z.enum(REACTIONS),
});

export const GamePhraseSchema = z.object({
  phrase: z.enum(PHRASES),
});

export const GameExchangeGiveCardSchema = z.object({
  cardId: IdSchema,
  turn: MoveTurnSchema,
});

export const FriendInviteSchema = z.object({
  friendUserId: rowId(),
  roomCode: IdSchema,
});

/** Whether the app is out of sight: a hidden friend's invite is pushed as well. */
export const VisibilitySchema = z.object({ hidden: z.boolean() });
