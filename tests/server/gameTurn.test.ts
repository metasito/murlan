// What armTurn, armTurnIfIdle, heldRoundFor and vacateSeat do to a table, seen from the clock, the
// room's broadcasts and the table's state. Fixed `dealt` hands, so no test rests on a shuffle.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { armTurn, armTurnIfIdle, heldRoundFor, vacateSeat } from "../../server/game/gameTurn.ts";
import { moveAction } from "../../server/game/tableMoves.ts";
import { activeGames, type OnlineGameState } from "../../server/game/gameRoom.ts";
import { arm, clearRoomTimers, deadline, pending, seatKey } from "../../server/game/gameTimers.ts";
import { castRematchVote } from "../../server/game/matchLedger.ts";
import { installClock } from "../../server/http/clock.ts";
import { actingSeat, buildCombination, createDeck, startRound, type GameState, type Opening } from "../../lib/game/gameEngine.ts";
import { turnOf } from "../../lib/game/moves.ts";
import { autoMoveForSeat } from "../../lib/game/autoMove.ts";
import { BOT_THINK_MS, turnSchedule } from "../../lib/game/turnSchedule.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import { scraped } from "../helpers/scrape.ts";

const ROOM = "game-turn-room";
const AFK_MS = 45_000;
const THINK_MS = 700;
const NAMES = ["Ana", "Ben", "Cai", "Dee"];

let restoreClock = () => {};
const rooms = new Set<string>([ROOM]);

afterEach(() => {
  for (const room of rooms) {
    clearRoomTimers(room);
    activeGames.delete(room);
  }
  delete process.env.MURLAN_AFK_TIMEOUT_MS;
  delete process.env.MURLAN_BOT_MOVE_DELAY_MS;
  restoreClock();
});

function setup() {
  const clock = fakeClock();
  restoreClock = installClock(clock);
  process.env.MURLAN_AFK_TIMEOUT_MS = String(AFK_MS);
  process.env.MURLAN_BOT_MOVE_DELAY_MS = String(THINK_MS);
  return { clock, ...recordingRuntime() };
}

/** A round dealt from fixed hands: seats in `humans` are people, the rest vacant (a bot's). */
function dealt(humans: readonly number[], opening?: Opening, seatCount = 4): GameState {
  const deck = createDeck();
  const seats = Array.from({ length: seatCount }, (_, i) => ({
    name: NAMES[i]!,
    type: humans.includes(i) ? ("human" as const) : ("bot" as const),
    id: `player_${i}`,
  }));
  return startRound(seats, "free_for_all", {
    dealt: seats.map((_, s) => deck.filter((_, i) => i % seats.length === s)),
    opening,
  });
}

/** Past the opening: someone has played, so no gate holds the seat now on move. */
function afterOpening(state: GameState): GameState {
  const played = autoMoveForSeat(state, actingSeat(state), "floor");
  assert.ok(played, "the opener had no move");
  return played.state;
}

function seat(state: GameState, humans: readonly number[], overrides: Partial<OnlineGameState> = {}, roomId = ROOM) {
  const playerMap = Object.fromEntries(humans.map((s) => [s, NAMES[s]!.toLowerCase()]));
  const game = onlineTable({ roomId, gameState: state, playerMap, ...overrides });
  rooms.add(roomId);
  activeGames.set(roomId, game);
  return game;
}

/** A four-seat table a move past the opening. */
const playing = (humans: readonly number[], overrides?: Partial<OnlineGameState>) => seat(afterOpening(dealt(humans)), humans, overrides);

type SentDeadline = { turnDeadlineMs: number | undefined; turnRemainingMs: number; roomId: string; epoch: number; seq: number };

/** Each `game:turn_deadline`'s clock; its order is asserted on its own. */
const deadlines = (events: (name: string) => unknown[]) =>
  (events("game:turn_deadline") as SentDeadline[]).map(({ roomId: _r, epoch: _e, seq: _s, ...clock }) => clock);

describe("a game:turn_deadline's place in the table's order", () => {
  test("is the last state built for the table, so a state built before it is older and one built after newer", () => {
    const { rt, events } = setup();
    playing([0, 1, 2, 3], { seq: 7 });

    armTurn(rt, ROOM);

    const [sent] = events("game:turn_deadline") as SentDeadline[];
    assert.deepEqual({ roomId: sent?.roomId, epoch: sent?.epoch, seq: sent?.seq }, { roomId: ROOM, epoch: 0, seq: 7 });
  });
});

describe("armTurn on a seat a person holds", () => {
  test("gives the person a clock of the AFK window and tells the room how long is left", () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);

    armTurn(rt, ROOM);

    assert.equal(game.turnDeadlineMs, clock.now() + AFK_MS);
    assert.deepEqual(deadlines(events), [{ turnDeadlineMs: clock.now() + AFK_MS, turnRemainingMs: AFK_MS }]);
    assert.equal(pending("afk", seatKey(ROOM, NAMES[mover]!.toLowerCase())), true);
    assert.equal(pending("bot", ROOM), false, "a person's turn was handed to the bot");
  });

  test("never gives the clock more than its ceiling, the opening's gate and all", () => {
    const { rt, clock, events } = setup();
    seat(dealt([0, 1, 2, 3]), [0, 1, 2, 3]);
    armTurn(rt, ROOM);
    const gated = deadlines(events)[0]!.turnDeadlineMs! - clock.now() - AFK_MS;
    assert.ok(gated > 0, "the opening held no gate, so this proves nothing");

    clearRoomTimers(ROOM);
    process.env.MURLAN_AFK_TIMEOUT_MS = String(CLOCK_CEILING_MS);
    armTurn(rt, ROOM);
    assert.deepEqual(deadlines(events).at(-1), {
      turnDeadlineMs: clock.now() + CLOCK_CEILING_MS,
      turnRemainingMs: CLOCK_CEILING_MS,
    });
  });

  test("lets the AFK window run to its end, then plays the seat at the floor and says so", async () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);
    const seq = game.gameState.lastMove.seq;
    const afk = await scraped("afk_moves_total", { move: "move" });
    armTurn(rt, ROOM);

    clock.advance(AFK_MS - 1);
    assert.equal(game.gameState.lastMove.seq, seq, "the seat was played before its window ran out");
    assert.deepEqual(events("game:notification"), []);

    clock.advance(1);
    assert.equal(game.gameState.lastMove.seq, seq + 1);
    const [note] = events("game:notification") as { type: string; code: string; params: unknown }[];
    assert.equal(events("game:notification").length, 1);
    assert.equal(note?.type, "afk");
    assert.equal(note?.code, "PLAYER_AFK_AUTO_PASS");
    assert.deepEqual(note?.params, { username: NAMES[mover] });
    assert.equal((await scraped("afk_moves_total", { move: "move" })) - afk, 1);
  });

  test("tells the room of the first turn in a run that ran out, and the player of each, until they act", () => {
    const { rt, clock, sent } = setup();
    const game = playing([0, 1, 2, 3]);
    const [mover, turn] = [actingSeat(game.gameState), game.gameState];
    const userId = NAMES[mover]!.toLowerCase();
    const runsOut = () => {
      game.gameState = { ...turn, lastMove: { ...turn.lastMove, seq: game.gameState.lastMove.seq } as GameState["lastMove"] };
      armTurn(rt, ROOM);
      const before = sent.length;
      clock.advance(AFK_MS);
      return sent.slice(before).filter((e) => e.event === "game:notification").map((e) => e.to);
    };

    assert.deepEqual([runsOut(), runsOut()], [[{ room: ROOM }], [{ user: userId }]]);

    game.gameState = { ...turn, lastMove: { ...turn.lastMove, seq: game.gameState.lastMove.seq } as GameState["lastMove"] };
    game.carriedIn.add(userId);
    assert.deepEqual(moveAction(rt, game, { kind: "move", id: "m1", roomId: ROOM, userId, turn: turnOf(game.gameState), move: { kind: "pass" } }), { ok: true });
    assert.equal(game.carriedIn.size, 0, "a player who acted is still on the first turn's trial");
    assert.deepEqual(runsOut(), [{ room: ROOM }]);

    game.timedOut.clear();
    arm("disconnect", seatKey(ROOM, userId), AFK_MS * 9, () => {});
    assert.deepEqual(runsOut(), [{ user: userId }], "the room is told of a seat it already sees offline");
  });

  test("an AFK exchange giver is made to give, and the notice says an exchange", async () => {
    const { rt, clock, events } = setup();
    const state = dealt([0, 1, 2, 3], { kind: "exchange", winnerSeat: 0, loserSeat: 3 });
    const game = seat(state, [0, 1, 2, 3]);
    assert.equal(game.gameState.exchangePhase?.kind, "open");
    const afk = await scraped("afk_moves_total", { move: "exchange" });
    armTurn(rt, ROOM);

    clock.advance(game.turnDeadlineMs! - clock.now());

    assert.equal(game.gameState.exchangePhase?.kind, "settled");
    assert.equal((await scraped("afk_moves_total", { move: "exchange" })) - afk, 1);
    const [note] = events("game:notification") as { code: string; params: unknown }[];
    assert.equal(note?.code, "PLAYER_AFK_AUTO_EXCHANGE");
    assert.deepEqual(note?.params, { username: NAMES[0] });
  });

  test("a seat that changed hands before the window ended is not played, and nothing is announced", () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);
    const seq = game.gameState.lastMove.seq;
    armTurn(rt, ROOM);
    (game.playerMap as Record<number, string>)[mover] = "someone-else";

    clock.advance(AFK_MS);

    assert.equal(game.gameState.lastMove.seq, seq);
    assert.deepEqual(events("game:notification"), []);
  });

  test("an opener who never plays is made to lead, and that is announced as a move, not an exchange", () => {
    const { rt, clock, events } = setup();
    const game = seat(dealt([0, 1, 2, 3]), [0, 1, 2, 3]);
    const opener = actingSeat(game.gameState);
    armTurn(rt, ROOM);

    clock.advance(game.turnDeadlineMs! - clock.now());

    assert.notEqual(game.gameState.lastPlayedCombination, null, "the opener was not made to lead");
    const [note] = events("game:notification") as { code: string; params: unknown }[];
    assert.equal(note?.code, "PLAYER_AFK_AUTO_PASS");
    assert.deepEqual(note?.params, { username: NAMES[opener] });
  });

  test("a round that ended under an AFK window is not played on, and the table stays", () => {
    const { rt, clock, events, writes } = setup();
    const game = playing([0, 1, 2, 3]);
    armTurn(rt, ROOM);
    game.gameState = { ...game.gameState, roundOver: true };
    const before = game.gameState;

    clock.advance(AFK_MS);

    assert.equal(game.gameState, before);
    assert.deepEqual(events("game:notification"), []);
    assert.deepEqual(writes("updateRoomStatus"), []);
    assert.equal(activeGames.has(ROOM), true);
  });

  test("a table that is gone when an AFK window ends is left alone", () => {
    const { rt, clock, writes } = setup();
    playing([0, 1, 2, 3]);
    armTurn(rt, ROOM);
    activeGames.delete(ROOM);

    clock.advance(AFK_MS);

    assert.deepEqual(writes("updateRoomStatus"), []);
  });

  test("a seat the engine has no move for is not announced as played", () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);
    armTurn(rt, ROOM);
    game.gameState.players[mover]!.hand = [];
    const seq = game.gameState.lastMove.seq;

    clock.advance(AFK_MS);

    assert.equal(game.gameState.lastMove.seq, seq);
    assert.deepEqual(events("game:notification"), []);
    assert.equal(activeGames.has(ROOM), true, "the table was closed over a move the AFK window could not make");
  });
});

describe("armTurn on a vacant seat", () => {
  test("gives it no clock, tells the room so, and plays it after the bot's think", () => {
    const { rt, clock, events } = setup();
    const game = playing([]);
    game.turnDeadlineMs = clock.now() + 99_000;
    const seq = game.gameState.lastMove.seq;

    armTurn(rt, ROOM);

    assert.equal(game.turnDeadlineMs, undefined);
    assert.deepEqual(deadlines(events), [{ turnDeadlineMs: undefined, turnRemainingMs: 0 }]);
    assert.equal(pending("bot", ROOM), true);
    assert.equal(deadline("bot", ROOM), clock.now() + THINK_MS);

    clock.advance(THINK_MS - 1);
    assert.equal(game.gameState.lastMove.seq, seq, "the bot moved before its think was over");
    clock.advance(1);
    assert.equal(game.gameState.lastMove.seq > seq, true, "the bot never moved");
  });

  test("waits longer after a bomb than after any other play, as the schedule has it", () => {
    const { rt, clock } = setup();
    delete process.env.MURLAN_BOT_MOVE_DELAY_MS;
    const game = playing([]);
    const { gameState } = game;
    assert.equal(gameState.lastMove.kind, "play");
    armTurn(rt, ROOM);
    assert.equal(deadline("bot", ROOM), clock.now() + BOT_THINK_MS);

    game.gameState = { ...gameState, lastPlayedCombination: buildCombination(createDeck().filter((c) => c.rank === "9")) };
    armTurn(rt, ROOM);
    const slot = turnSchedule(game.gameState, "online", () => true);
    assert.ok(slot && slot.thinkMs > BOT_THINK_MS);
    assert.equal(deadline("bot", ROOM), clock.now() + slot.thinkMs);
  });

  test("plays nothing when the round has ended under its timer, and does not close the table", () => {
    const { rt, clock } = setup();
    const game = playing([]);
    armTurn(rt, ROOM);
    game.gameState = { ...game.gameState, roundOver: true };
    const before = game.gameState;

    clock.advance(THINK_MS);

    assert.equal(game.gameState, before);
    assert.equal(activeGames.has(ROOM), true);
  });

  test("does nothing when the table is gone by the time its timer fires", () => {
    const { rt, clock, writes } = setup();
    playing([]);
    armTurn(rt, ROOM);
    activeGames.delete(ROOM);

    clock.advance(THINK_MS);

    assert.deepEqual(writes("updateRoomStatus"), [], "a missing table was closed as if it had failed");
  });

  test("closes the table, saying why, when the vacant seat has no move to make", () => {
    const { rt, clock, events, writes } = setup();
    const game = playing([]);
    armTurn(rt, ROOM);
    game.gameState.players[actingSeat(game.gameState)]!.hand = [];

    clock.advance(THINK_MS);

    assert.equal(activeGames.has(ROOM), false);
    assert.deepEqual(
      writes("updateRoomStatus").map((w) => w.args),
      [[ROOM, "finished"]]
    );
    const [note] = events("game:notification") as { type: string; code: string }[];
    assert.equal(note?.type, "abandoned");
    assert.equal(note?.code, "GAME_INTERRUPTED_EMPTY_SEAT");
  });
});

describe("armTurnIfIdle", () => {
  test("leaves a pending bot timer where it is and only repeats the deadline", () => {
    const { rt, clock, events } = setup();
    playing([]);
    armTurn(rt, ROOM);
    const armedFor = deadline("bot", ROOM);
    clock.advance(300);

    armTurnIfIdle(rt, ROOM);

    assert.equal(deadline("bot", ROOM), armedFor, "a rejoin pushed the bot's move back");
    assert.equal(deadlines(events).length, 2);
  });

  test("never hands the person on move a fresh AFK window while theirs is running", () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    armTurn(rt, ROOM);
    const armedFor = game.turnDeadlineMs;
    clock.advance(10_400);

    armTurnIfIdle(rt, ROOM);

    assert.equal(game.turnDeadlineMs, armedFor, "a rejoin gave the seat a fresh window");
    const last = deadlines(events).at(-1);
    assert.equal(last?.turnDeadlineMs, armedFor);
    assert.equal(last?.turnRemainingMs, AFK_MS - 10_400);
  });

  test("arms a bot's move on a table with nothing pending, as after a restart", () => {
    const { rt, clock } = setup();
    playing([]);

    armTurnIfIdle(rt, ROOM);

    assert.equal(deadline("bot", ROOM), clock.now() + THINK_MS);
  });

  test("arms a person's clock on a table with nothing pending, as after a restart", () => {
    const { rt, clock } = setup();
    const game = playing([0, 1, 2, 3]);

    armTurnIfIdle(rt, ROOM);

    assert.equal(game.turnDeadlineMs, clock.now() + AFK_MS);
  });

  test("arms a person's clock when only another seat's AFK timer is pending", () => {
    const { rt, clock } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);
    const other = NAMES[(mover + 1) % 4]!.toLowerCase();
    arm("afk", seatKey(ROOM, other), 1_000, () => {});

    armTurnIfIdle(rt, ROOM);

    assert.equal(game.turnDeadlineMs, clock.now() + AFK_MS);
  });

  test("on a room with no table says and does nothing", () => {
    const { rt, journal, sent } = setup();

    armTurnIfIdle(rt, "game-turn-no-such-room");

    assert.deepEqual([journal, sent], [[], []]);
  });
});

describe("heldRoundFor", () => {
  test("finds the live round a person is seated in, and not a finished one or a stranger's", () => {
    setup();
    const live = afterOpening(dealt([0, 1], undefined, 2));
    seat({ ...live, roundOver: true }, [0, 1], {}, "held-finished");
    seat(live, [0, 1], { playerMap: { 0: "ana", 1: "ben" } }, "held-live");
    const other = seat(afterOpening(dealt([0, 1], undefined, 2)), [0, 1], { playerMap: { 0: "cara", 1: "dan" } }, "held-other");

    const found = heldRoundFor("ben");
    assert.equal(found?.roomId, "held-live");
    assert.equal(found?.game, activeGames.get("held-live"));
    assert.equal(heldRoundFor("dan")?.game, other);
    assert.equal(heldRoundFor("nobody"), null);
  });

  test("a person whose only round is finished holds none", () => {
    setup();
    seat({ ...afterOpening(dealt([0, 1], undefined, 2)), roundOver: true }, [0, 1], {}, "held-over");

    assert.equal(heldRoundFor("ana"), null);
  });
});

describe("vacateSeat", () => {
  const takeover = (username: string, seatIndex: number, userId: string) => ({
    userId,
    username,
    seatIndex,
    code: "PLAYER_LEFT_BOT_TAKEOVER",
    params: { username },
  });
  const withoutMessage = (event: unknown) => {
    const { message: _message, ...rest } = event as Record<string, unknown>;
    return rest;
  };

  test("a room with no table, or a user not seated at it, is left alone", async () => {
    const { rt, journal, sent } = setup();
    const game = playing([0, 1, 2, 3]);

    await vacateSeat(rt, "game-turn-no-such-room", "ana");
    await vacateSeat(rt, ROOM, "stranger");

    assert.deepEqual([journal, sent], [[], []]);
    assert.deepEqual(Object.keys(game.playerMap), ["0", "1", "2", "3"]);
  });

  test("mid-round, a table that survives hands the seat to a bot and tells the room", async () => {
    const { rt, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const takeovers = await scraped("seat_bot_takeovers_total");

    await vacateSeat(rt, ROOM, "dee");

    assert.equal((await scraped("seat_bot_takeovers_total")) - takeovers, 1);
    assert.deepEqual(events("game:seat_bot_takeover").map(withoutMessage), [takeover("Dee", 3, "dee")]);
    assert.deepEqual(events("game:player_left"), []);
    assert.equal(game.playerMap[3], undefined);
  });

  test("between rounds, a leaver stops counting in the vote, which the room is sent again, and their clock stops", async () => {
    const { rt, events, writes } = setup();
    const game = seat({ ...afterOpening(dealt([0, 1, 2])), roundOver: true }, [0, 1, 2]);
    castRematchVote(game, "cai");
    castRematchVote(game, "ana");
    arm("afk", seatKey(ROOM, "cai"), 10_000, () => {});
    const takeovers = await scraped("seat_bot_takeovers_total");

    await vacateSeat(rt, ROOM, "cai");

    assert.equal((await scraped("seat_bot_takeovers_total")) - takeovers, 1);
    assert.deepEqual(events("game:seat_bot_takeover").map(withoutMessage), [takeover("Cai", 2, "cai")]);
    assert.deepEqual(events("game:vote_state"), [{ votes: ["ana"], total: 2 }]);
    assert.equal(pending("afk", seatKey(ROOM, "cai")), false);
    assert.equal(writes("persistGameState").length, 1);
    assert.equal(activeGames.has(ROOM), true);
  });

  test("between rounds, the last person leaving closes the table, which no bot takes over", async () => {
    const { rt } = setup();
    seat({ ...afterOpening(dealt([0, 1, 2])), roundOver: true }, [2]);
    const takeovers = await scraped("seat_bot_takeovers_total");

    await vacateSeat(rt, ROOM, "cai");

    assert.equal(activeGames.has(ROOM), false);
    assert.equal((await scraped("seat_bot_takeovers_total")) - takeovers, 0);
  });

  test("a walkout that leaves one person ends the match unplayed, and says who left and why", async () => {
    const { rt, events } = setup();
    seat(afterOpening(dealt([0, 1], undefined, 2)), [0, 1]);
    const takeovers = await scraped("seat_bot_takeovers_total");

    await vacateSeat(rt, ROOM, "ben");

    assert.equal((await scraped("seat_bot_takeovers_total")) - takeovers, 0, "a walkout that ends the match counted as a takeover");
    assert.deepEqual(events("game:player_left"), [{ userId: "ben", username: "Ben", seatIndex: 1 }]);
    const [note] = events("game:notification") as { type: string; code: string; params: unknown }[];
    assert.equal(note?.type, "abandoned");
    assert.equal(note?.code, "PLAYER_LEFT_ABANDONED");
    assert.deepEqual(note?.params, { username: "Ben" });
    assert.deepEqual(events("game:seat_bot_takeover"), []);
    assert.equal(activeGames.has(ROOM), false);
  });

  test("the last person leaving a match with rounds behind it plays the round out: no void, and no bot wins by walkout", async () => {
    const { rt, events } = setup();
    seat(afterOpening(dealt([2])), [2], { roundsPlayed: 2 });

    await vacateSeat(rt, ROOM, "cai", { left: true });

    const [over] = events("game:round_over") as RoundOverPayload[];
    assert.deepEqual([over?.voided, over?.matchOver, over?.roundsPlayed], [false, true, 3]);
    assert.equal(activeGames.has(ROOM), false);
  });

  test("a seat given up on its trial turn and taken back is played when its clock runs out, not given up again", async () => {
    const { rt, clock, events } = setup();
    const game = playing([0, 1, 2, 3]);
    const mover = actingSeat(game.gameState);
    const userId = NAMES[mover]!.toLowerCase();
    game.carriedIn.add(userId);
    await vacateSeat(rt, ROOM, userId);
    (game.playerMap as Record<number, string>)[mover] = userId;
    armTurn(rt, ROOM);

    clock.advance(AFK_MS);

    assert.equal(game.playerMap[mover], userId);
    assert.deepEqual((events("game:notification") as { code: string }[]).map((n) => n.code), ["PLAYER_AFK_AUTO_PASS"]);
  });

  describe("a player who chooses to leave ends the match for the most points left at the table", () => {
    const LEFT = { left: true };
    const table = (over: Partial<OnlineGameState>, state: Partial<GameState> = {}, humans = [0, 1, 2, 3]) =>
      seat({ ...afterOpening(dealt(humans)), ...state }, humans, { roundsPlayed: 2, ...over });
    const told = (events: (name: string) => unknown[]) => {
      const over = events("game:round_over") as RoundOverPayload[];
      assert.equal(over.length, 1);
      assert.deepEqual([over[0]!.matchOver, over[0]!.isDraw, over[0]!.voided], [true, false, false]);
      assert.equal(events("game:player_left").length, 1);
      assert.equal(activeGames.has(ROOM), false);
      return over[0]!;
    };

    test("mid-round, whatever the leaver holds, and the round cut short scores nobody", async () => {
      const { rt, events } = setup();
      table({ cumulativeScores: { ana: 4, ben: 9, cai: 6, dee: 12 } });
      await vacateSeat(rt, ROOM, "dee", LEFT);
      const over = told(events);
      assert.deepEqual(over.matchWinnerIds, ["player_1"]);
      assert.deepEqual(over.scores.map((s) => [s.points, s.total]), [[0, 4], [0, 9], [0, 6], [0, 12]]);
      assert.equal(over.finishingOrder[0], "player_1");
    });

    test("whoever is already out of the round has its points", async () => {
      const { rt, events } = setup();
      const state = afterOpening(dealt([0, 1, 2, 3]));
      const players = state.players.map((p, i) => (i === 2 ? { ...p, hand: [], finishPosition: 1 } : p));
      table({ cumulativeScores: { ana: 4, ben: 6, cai: 4, dee: 0 } }, { players, finishingOrder: ["player_2"] });
      await vacateSeat(rt, ROOM, "dee", LEFT);
      const over = told(events);
      assert.deepEqual(over.matchWinnerIds, ["player_2"]);
      assert.deepEqual(over.scores.map((s) => s.total), [4, 6, 7, 0]);
    });

    test("level points go to the fewest cards", async () => {
      const { rt, events } = setup();
      const state = afterOpening(dealt([0, 1, 2, 3]));
      const players = state.players.map((p, i) => (i === 1 ? { ...p, hand: p.hand.slice(0, 2) } : p));
      table({ cumulativeScores: { ana: 4, ben: 4, cai: 4, dee: 4 } }, { players });
      await vacateSeat(rt, ROOM, "dee", LEFT);
      assert.deepEqual(told(events).matchWinnerIds, ["player_1"]);
    });

    test("between rounds, on the round's own results", async () => {
      const { rt, events, writes } = setup();
      const scores = { ana: 4, ben: 9, cai: 6, dee: 2 };
      table({ cumulativeScores: scores }, { roundOver: true, finishingOrder: ["player_0", "player_1", "player_2", "player_3"] });
      await vacateSeat(rt, ROOM, "ana", LEFT);
      const over = told(events);
      assert.deepEqual(over.matchWinnerIds, ["player_1"]);
      assert.deepEqual(over.finishingOrder, ["player_0", "player_1", "player_2", "player_3"]);
      assert.equal(writes("applyPendingResults").length, 0, "the round was recorded a second time");
    });

    test("between rounds with the round's results still landing, which are told and whose row is written as over", async () => {
      const { rt, events, writes } = setup();
      const scores = { ana: 4, ben: 9, cai: 6, dee: 2 };
      const game = table({ cumulativeScores: scores, roundOverDue: 7 }, { roundOver: true, finishingOrder: ["player_1", "player_0", "player_2", "player_3"] });
      const lines = game.gameState.players.map((p) => ({ engineId: p.id, points: 3 }));
      const older = lines.map((line) => ({ ...line, points: 1 }));
      game.pendingResults.push({ round: 5, outcome: { scores: older, recorded: true } } as never, { round: 7, outcome: { scores: lines, recorded: true } } as never);
      await vacateSeat(rt, ROOM, "ana", LEFT);
      const over = told(events);
      assert.deepEqual([over.recorded, over.scores.map((s) => s.points)], [true, [3, 3, 3, 3]]);
      assert.equal(game.matchOver, true);
      assert.equal(writes("persistFinalState").length, 1);
      assert.deepEqual(writes("creditMatchWin").map((w) => w.args), [[ROOM, ["ben"]]]);
    });

    test("between rounds with the round told but its results not committed, the row is still written as over", async () => {
      const { rt, events, writes } = setup();
      const game = table({ cumulativeScores: { ana: 4, ben: 9, cai: 6, dee: 2 } }, { roundOver: true, finishingOrder: ["player_1", "player_0", "player_2", "player_3"] });
      game.pendingResults.push({ round: 7, outcome: { recorded: true } } as never);
      await vacateSeat(rt, ROOM, "ana", LEFT);
      told(events);
      assert.equal(game.matchOver, true);
      assert.equal(writes("persistFinalState").length, 1);
    });

    test("between rounds after a restart, which keeps no payload, the win still counts and the round's points are shown", async () => {
      const { rt, events, writes } = setup();
      const game = table({ cumulativeScores: { ana: 4, ben: 9, cai: 6, dee: 2 } }, { roundOver: true, finishingOrder: ["player_1", "player_0", "player_2", "player_3"] });
      await vacateSeat(rt, ROOM, "ana", LEFT);
      const over = told(events);
      assert.deepEqual([over.recorded, over.scores.map((s) => s.points)], [true, [2, 3, 1, 0]]);
      assert.deepEqual(writes("creditMatchWin").map((w) => w.args), [[ROOM, ["ben"]]]);
      assert.ok(game.endedByVote, "a table being closed could be dealt again");
      assert.equal(writes("persistFinalState").length, 0, "a row owing nothing was written for a table being closed");
    });

    test("between rounds after a restart, one who left during that round still counts as a person at it", async () => {
      const { rt, events, writes } = setup();
      const state = { roundOver: true, finishingOrder: ["player_1", "player_0", "player_3", "player_2"] };
      table({ cumulativeScores: { ana: 4, ben: 9, cai: 6 }, abandonedSeats: new Map([[2, "cai"]]) }, state, [0, 1]);
      await vacateSeat(rt, ROOM, "ana", LEFT);
      assert.equal(told(events).recorded, true);
      assert.deepEqual(writes("creditMatchWin").map((w) => w.args), [[ROOM, ["ben"]]]);
    });

    test("in the first round too, which those who stayed see placed, not voided", async () => {
      const { rt, events } = setup();
      table({ roundsPlayed: 0 });
      await vacateSeat(rt, ROOM, "dee", LEFT);
      assert.equal(told(events).finishingOrder.length, 4);
    });

    test("in teams, the side with the most points, whose leaver is not named", async () => {
      const { rt, events } = setup();
      const state = afterOpening(dealt([0, 1, 2, 3]));
      const players = state.players.map((p, i) => ({ ...p, team: i % 2 === 0 ? ("A" as const) : ("B" as const) }));
      table({ cumulativeScores: { ana: 9, ben: 5, cai: 2, dee: 5 } }, { players, gameMode: "teams" });
      await vacateSeat(rt, ROOM, "ana", LEFT);
      assert.deepEqual(told(events).matchWinnerIds, ["player_2"]);
    });

    test("a match already decided stays as it was, its table waiting for the next", async () => {
      const { rt, events } = setup();
      table({ matchOver: true }, { roundOver: true });
      await vacateSeat(rt, ROOM, "ana", LEFT);
      assert.deepEqual(events("game:round_over"), []);
      assert.equal(activeGames.has(ROOM), true);
    });
  });

  for (const [name, owed] of [["", false], [", though a card was still owed", true]] as const) {
    test(`once a round has counted, that walkout sends the table its finished round before the scores${name}`, async () => {
      const { rt, sent } = setup();
      const state = afterOpening(dealt([0, 1], undefined, 2));
      seat(owed ? { ...state, exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: state.players[0]!.hand[0]! } } : state, [0, 1], { roundsPlayed: 1 });

      await vacateSeat(rt, ROOM, "ben");

      const names = sent.map((e) => e.event);
      const last = sent.findLast((e) => e.event === "game:state");
      assert.ok(last, "the survivor was sent no state");
      const table = last.payload as GameState;
      assert.equal(table.roundOver, true);
      assert.equal(table.exchangePhase, undefined);
      assert.deepEqual(table.finishingOrder, ["player_0", "player_1"]);
      assert.ok(names.lastIndexOf("game:state") < names.indexOf("game:round_over"), "the scores came first");
    });
  }
});
