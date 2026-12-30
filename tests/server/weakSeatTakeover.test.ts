// #850 clause 3: a takeover finishes the current round at minimum legal
// strength — a raw boolean, not the engine's bot — and the engine only plays the
// seat properly from the next round. Two things are pinned here: `vacateSeat`
// marking the seat weak only for a mid-round departure (server/game/gameTurn.ts's
// own `!game.gameState.roundOver` guard), and `autoMoveForSeat`'s `"floor"`
// path — what `runBotTurn` calls once it reads `weakSeats` — always resolving
// the seat's turn, since a seat that cannot act stalls the whole table.
//
// The third suite is a different concern reached through the same function:
// which of `vacateSeat`'s exits write the room's row (#1008).
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { vacateSeat, armTurn } from "../../server/game/gameTurn.ts";
import { autoMoveForSeat } from "../../lib/game/autoMove.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { eventually } from "../helpers/client.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import type { Card, GameState } from "../../lib/game/gameEngine.ts";
import type { RoundOverWriters } from "../../server/game/roundOver.ts";
import { card, finishedRound, midRound, seat, seated, state } from "../support/game.ts";

const ROOM = "weak-seat-room";

const { rt } = recordingRuntime();

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

function liveTable(overrides: Partial<OnlineGameState>): OnlineGameState {
  const game = onlineTable({ roomId: ROOM, ...overrides });
  activeGames.set(ROOM, game);
  return game;
}

/** Four seats a card each, on Alice's turn: Drita, seat 3, is the one who leaves. */
const fourMidRound = () =>
  liveTable({
    gameState: state({
      players: (["4", "5", "6", "7"] as const).map((rank, i) => seat(i, [card(rank, "spades")])),
      lastPlayedBy: -1,
    }),
    playerMap: { 0: "alice", 1: "bob", 2: "carl", 3: "drita" },
  });

const twoBetweenRounds = () =>
  liveTable({ gameState: finishedRound(seated("Alice", "Drita"), ["p0", "p1"]), playerMap: { 0: "alice", 1: "drita" } });

describe("a mid-round takeover is weak only for the round it happened on (#850 clause 3)", () => {
  test("vacateSeat marks the seat weak when the table survives it mid-round", async () => {
    const game = fourMidRound();
    await vacateSeat(rt, ROOM, "drita");

    assert.ok(game.weakSeats.has(3), "the seat just vacated mid-round must be weak");
    assert.equal(game.vacatedSeats.get(3)?.userId, "drita");
    // The table survives (three seats remain) rather than being conceded.
    assert.equal(game.gameState.roundOver, false);
  });

  test("vacateSeat between rounds leaves the seat off weakSeats — no round is in progress to protect", async () => {
    const game = twoBetweenRounds();
    await vacateSeat(rt, ROOM, "drita");
    assert.ok(!game.weakSeats.has(1));
    const vacated = game.gameState.players[1]!;
    assert.equal(vacated.type, "bot");
    assert.equal(vacated.personality, undefined, "a personality would read back as a born bot to botSeatsFromPersonality");
  });
});

describe("runBotTurn plays a weak seat at the floor and a bot seat with the bot", () => {
  // A pair that empties the hand: the bot always finishes, the floor leads one card.
  const leadingPair = (): GameState =>
    midRound({
      players: [
        seat(0, [card("9", "spades"), card("9", "hearts")]),
        seat(1, [card("4", "spades")]),
        seat(2, [card("5", "spades")]),
        seat(3, [card("6", "spades")]),
      ],
      // A trick just closed, so no deal animation holds the bot.
      lastMove: { seq: 1, kind: "pass", seat: 3, closedTrick: true },
    });

  async function botPlays(weak: boolean) {
    const state = leadingPair();
    const game = liveTable({
      gameState: state,
      playerMap: { 1: "bob", 2: "carl", 3: "drita" },
      weakSeats: new Set(weak ? [0] : []),
    });
    const clock = fakeClock();
    const restore = installClock(clock);
    process.env.MURLAN_BOT_MOVE_DELAY_MS = "1";
    try {
      armTurn(rt, ROOM);
      clock.advance(1);
      const played = await eventually(() => game.gameState.lastPlayedCombination, "the vacant seat's play");
      return { state, played: played.cards.map((c) => c.id) };
    } finally {
      delete process.env.MURLAN_BOT_MOVE_DELAY_MS;
      restore();
    }
  }

  test("a weak seat plays exactly the minimum legal move", async (t) => {
    t.mock.method(activeGameStore, "write", async () => {});
    const { state, played } = await botPlays(true);
    const floor = autoMoveForSeat(state, 0, "floor")!.state.lastPlayedCombination!.cards.map((c) => c.id);
    assert.equal(floor.length, 1);
    assert.deepEqual(played, floor, "runBotTurn must read weakSeats and play the seat at the floor");
  });

  test("a seat that is not weak plays the bot's own choice, which differs from the floor", async (t) => {
    t.mock.method(activeGameStore, "write", async () => {});
    const { state, played } = await botPlays(false);
    const ai = autoMoveForSeat(state, 0, "bot")!.state.lastPlayedCombination!.cards.map((c) => c.id);
    assert.equal(ai.length, 2);
    assert.deepEqual(played, ai);
  });
});

describe("vacateSeat writes the row on every exit the table survives (#1008)", () => {
  /**
   * Every writer recorded, not just the persist: `vacateSeat` hands this same
   * set to `handleRoundOver` and `voidAbandonedMatch`, so a one-key stub would
   * throw `undefined is not a function` on a branch instead of naming it.
   */
  function persistSpy() {
    const wrote: { roomId: string; seats: string[]; vacated: number[] }[] = [];
    const reached: (keyof RoundOverWriters)[] = [];
    const record =
      (name: keyof RoundOverWriters) =>
      async (): Promise<void> => {
        reached.push(name);
      };
    return {
      wrote,
      reached,
      writers: {
        updateRoomStatus: record("updateRoomStatus"),
        persistFinalState: record("persistFinalState"),
        creditMatchWin: record("creditMatchWin"),
        applyPendingResults: async () => {
          reached.push("applyPendingResults");
          return { applied: [], held: true };
        },
        // Copied here, not read from `game` after the call: the stub is handed
        // the live table by reference, and what the row must carry is what
        // these fields held at the moment the write was made.
        persistGameState: async (roomId: string, game: OnlineGameState) => {
          reached.push("persistGameState");
          wrote.push({
            roomId,
            seats: Object.keys(game.playerMap),
            vacated: [...game.vacatedSeats.keys()],
          });
        },
      } satisfies RoundOverWriters,
    };
  }

  async function dritaLeaves() {
    const spy = persistSpy();
    await vacateSeat(recordingRuntime({ writers: spy.writers }).rt, ROOM, "drita");
    return spy;
  }

  test("mid-round, with the table still playing on", async () => {
    fourMidRound();
    assert.deepEqual(
      (await dritaLeaves()).wrote,
      [{ roomId: ROOM, seats: ["0", "1", "2"], vacated: [3] }],
      "the surviving table's new roster — Drita's seat gone, and recorded as reclaimable"
    );
  });

  test("between rounds, with someone left to deal to", async () => {
    twoBetweenRounds();
    assert.deepEqual(
      (await dritaLeaves()).wrote,
      [{ roomId: ROOM, seats: ["0"], vacated: [1] }],
      "a seat vacated between rounds is still reclaimable — off the roster, on vacatedSeats"
    );
  });

  test("the last player leaving between rounds writes nothing — the row is deleted", async () => {
    liveTable({ gameState: finishedRound(seated("Drita"), ["p0"]), playerMap: { 0: "drita" } });
    const spy = await dritaLeaves();
    assert.deepEqual(spy.wrote, [], "persisting a table being disposed of races its own delete");
    assert.equal(activeGames.has(ROOM), false, "the table is gone, not merely unwritten");
    // The room's status is the one write: no persist, which rules out
    // handleRoundOver and voidAbandonedMatch, each of which makes one.
    assert.deepEqual(spy.reached, ["updateRoomStatus"], "a writer beyond the status on the path that deletes the row");
  });
});

describe("autoMoveForSeat at the floor — what a weak seat's turn resolves to (#850 clause 3)", () => {
  const holding = (hand: Card[], over: Partial<GameState> = {}) =>
    midRound({ players: [seat(0, hand), seat(1, [card("4", "spades")])], ...over });

  test("opening a fresh round plays the single lowest card, never the bot's own choice of combination", () => {
    const auto = autoMoveForSeat(holding([card("9", "spades"), card("3", "hearts")]), 0, "floor");
    assert.ok(auto, "a weak seat must always resolve its turn — the table cannot stall on it");
    const played = auto.move?.kind === "play" ? auto.move.combo.cards : [];
    assert.deepEqual(played.map((c) => c.id), ["3_hearts"], "minimum legal, not a bigger combination the bot could see");
    assert.deepEqual(auto.state.lastPlayedCombination?.cards, played);
  });

  test("mid-round with nothing worth playing, it passes rather than reaching for the bot's judgement", () => {
    const king = card("K", "spades");
    const state = holding([card("3", "spades")], {
      lastPlayedCombination: { type: "single", cards: [king], rank: "K" } as never,
      lastPlayedBy: 1,
    });
    const auto = autoMoveForSeat(state, 0, "floor");
    assert.ok(auto, "a weak seat must always resolve its turn even when it only ever passes");
    assert.deepEqual(auto.move, { kind: "pass", seat: 0 });
    assert.equal(auto.state.lastPlayedBy, 1, "a pass leaves the last play credited to whoever made it");
  });

  test("the seat still resolves its turn with a single card left, the case a stalled table would show", () => {
    const start = card("3", "clubs");
    const fresh = state({ players: [seat(0, [start]), seat(1, [card("4", "spades")])], lastPlayedBy: -1, openingCard: start });
    const auto = autoMoveForSeat(fresh, 0, "floor");
    assert.ok(auto, "the mandatory opening card is always playable, so this must never be null");
    assert.deepEqual(auto.move?.kind === "play" && auto.move.combo.cards.map((c) => c.id), ["3_clubs"]);
  });
});
