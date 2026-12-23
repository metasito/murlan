// server/socket/socketGameplay.ts — everything a player does at a live table: playing
// and passing, the exchange a round winner owes, rejoining a round in progress,
// reactions and phrases, and voting for another round.
//
// Every handler here resolves the room and hands the intent to
// `applyOrForward`, which runs it on the instance that owns the table. None of
// them reads `activeGames`: the game lives in one process, and reading the map
// where the socket happens to be is how half a table was refused every move.
//
// Registration is synchronous and runs before the connection handler's first
// `await`, exactly as it did inline — `game:rejoin` in particular is emitted
// by the client from its own `connect` handler, and a packet that arrives
// with no listener attached is dropped.
import type { HandlerContext } from "./socketTypes.ts";
import { onEvent, type EventContext } from "./socketSafety.ts";
import { socketRoomMap } from "../game/gameRoom.ts";
import type { TableActionDraft } from "../game/tableActions.ts";
import type { Outcome } from "../shared/refusal.ts";
import { takeSeatBack } from "./seating.ts";
import { rejoinFailure } from "./rejoinFailure.ts";
import { REJOIN_LIMIT } from "../../shared/rejoin.ts";
import { countRejoin } from "../shared/metrics.ts";
import {
  GamePlaySchema,
  GamePassSchema,
  GameRejoinSchema,
  GameReactionSchema,
  GamePhraseSchema,
  GameExchangeGiveCardSchema,
  GameVoteSchema,
} from "../../shared/socketSchemas.ts";

const GAME_ACTION_RATE_LIMIT = 60;
/** One allowance for emojis and phrases together. */
const SAID_LIMIT = { limit: 8, windowMs: 10_000, bucket: "game:reaction" } as const;

type DraftBody = TableActionDraft extends infer T
  ? T extends TableActionDraft
    ? Omit<T, "roomId" | "userId" | "intentId">
    : never
  : never;

export function registerGameplayHandlers({ rt, socket, userId }: HandlerContext) {

    const rejoinFailed = (code: string, roomId: unknown) => {
      countRejoin(code);
      socket.emit("game:rejoin_failed", rejoinFailure(code, roomId));
    };

    /** Routes the intent to this socket's table, or refuses it when the socket is at none. */
    const atTable =
      <P,>(toDraft: (p: P) => DraftBody) =>
      async (p: P, { intentId }: EventContext): Promise<Outcome> => {
        const roomId = socketRoomMap.get(socket.id);
        if (!roomId) return { ok: false, code: "NOT_AT_A_TABLE" };
        return rt.route({ ...toDraft(p), roomId, userId, intentId });
      };

    onEvent(socket, "game:play", GamePlaySchema, atTable(({ cardIds, turn }) => ({ kind: "move", move: { kind: "play", cardIds }, turn })), { limit: GAME_ACTION_RATE_LIMIT, windowMs: 60_000 });

    onEvent(socket, "game:pass", GamePassSchema, atTable(({ turn }) => ({ kind: "move", move: { kind: "pass" }, turn })), { limit: GAME_ACTION_RATE_LIMIT, windowMs: 60_000 });

    onEvent(socket, "game:rematch_vote", GameVoteSchema, atTable(({ wants }) => ({ kind: "rematchVote", wants })), { limit: 20, windowMs: 60_000 });

    onEvent(socket, "game:end_match_vote", GameVoteSchema, atTable(({ wants }) => ({ kind: "endMatchVote", wants })), { limit: 20, windowMs: 60_000 });

    onEvent(
      socket,
      "game:rejoin",
      GameRejoinSchema,
      ({ roomId }) => takeSeatBack(rt, socket, userId, roomId),
      {
        ...REJOIN_LIMIT,
        // Every failure, a thrown handler's SERVER_ERROR included, resolves on
        // the one channel the client's rejoin handling listens on.
        refuse: (refusal, raw) => rejoinFailed(refusal.code, (raw as { roomId?: unknown } | undefined)?.roomId),
      }
    );

    onEvent(socket, "game:reaction", GameReactionSchema, atTable(({ emoji }) => ({ kind: "reaction", emoji })), SAID_LIMIT);

    onEvent(socket, "game:phrase", GamePhraseSchema, atTable(({ phrase }) => ({ kind: "phrase", phrase })), SAID_LIMIT);

    onEvent(socket, "game:exchange_give_card", GameExchangeGiveCardSchema, atTable(({ cardId, turn }) => ({ kind: "move", move: { kind: "giveback", cardId }, turn })), { limit: 30, windowMs: 60_000 });
}
