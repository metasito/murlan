// Tables that stopped answering: a deal, a vote or a grace that never came.
import { test, describe, afterEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { applyOrForward } from "../../server/game/tableRouter.ts";
import { handleRoundOver } from "../../server/game/roundOver.ts";
import type { Presence, TableRuntime, TableWriters } from "../../server/game/tableRuntime.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { rehydrateClaimed } from "../helpers/heldRoom.ts";
import { storePresence } from "../../server/socket/socketOutbox.ts";
import type { Located as Entry } from "../../server/store/presence.ts";

import { activeGames } from "../../server/game/gameRoom.ts";
import {
  clearAllTimersForUser,
  clearRoomTimers,
  deadline,
  lobbyGraceMs,
  pending,
  usersInLobbyGrace,
  seatKey,
} from "../../server/game/gameTimers.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { eventually } from "../helpers/client.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { duelRow } from "../helpers/duelRow.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import { finishedRound, midRound, seat, seated } from "../support/game.ts";

const ROOM = "table-stalls-room";

/** Ana's and Besi's table, live, at the end of its first round unless `overrides` says otherwise. */
function duel(overrides: Partial<OnlineGameState> = {}): OnlineGameState {
  const game = onlineTable({
    roomId: ROOM,
    maxPlayers: 2,
    roundsPlayed: 1,
    gameState: finishedRound(seated("Ana", "Besi"), ["p0", "p1"]),
    playerMap: { 0: "ana", 1: "besi" },
    ...overrides,
  });
  activeGames.set(ROOM, game);
  return game;
}

type Located = (userIds: readonly string[], opts?: { tables?: boolean }) => Promise<Map<string, Entry>>;

/** What the presence store answers: whatever `useCluster` last set, and nobody connected otherwise. */
let cluster: Located = async () => new Map();
const clusterPresence: Presence = storePresence((userIds, opts) => cluster(userIds, opts), undefined, async (instances) => new Set(instances));

function stubIo(writers: Partial<TableWriters> = {}) {
  const { rt, sent } = recordingRuntime({ presence: clusterPresence, writers });
  return { rt, emitted: sent };
}

const room = { id: ROOM, code: "AAAAAA", gameMode: "free_for_all" as const, maxPlayers: 2 };

const vote = (rt: TableRuntime, userId: string) =>
  applyOrForward(rt, { kind: "rematchVote", roomId: ROOM, userId, wants: true });

afterEach(() => {
  for (const userId of ["ana", "besi"]) clearAllTimersForUser(userId, ROOM);
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

/** Presence as the store holds it: each connected account and the room its socket is seated at. */
function useCluster(t: TestContext, sockets: { userId: string; rooms: string[] }[]) {
  cluster = async (userIds) =>
    new Map(
      sockets
        .filter((s) => userIds.includes(s.userId))
        .map((s) => [s.userId, { instance: "elsewhere", socket: `s-${s.userId}`, table: s.rooms[0] ?? null }])
    );
  t.after(() => (cluster = async () => new Map()));
}

function clusterDown(t: TestContext) {
  cluster = async () => {
    throw new Error("Redis unreachable");
  };
  t.after(() => (cluster = async () => new Map()));
}

const midHandRow = (state: Partial<GameState> = {}) =>
  duelRow(state, { scores: { ana: 3, besi: 0 }, roundsPlayed: 1 });
const finishedRow = () => midHandRow({ roundOver: true, finishingOrder: ["p0", "p1"] });

describe("a table restored after a restart", () => {
  test("a rejoin at the results screen is told the tally, which the restart emptied", async (t) => {
    const { rt, emitted } = stubIo();
    useMemoryTableStores(t, { rooms: [[ROOM, room]], rows: [[ROOM, finishedRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "ana"), "restored");
    assert.equal(activeGames.get(ROOM)!.lastRoundOverPayload, undefined, "nothing persisted the game:over");
    await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "ana" });

    const tally = emitted.filter((e) => e.event === "game:vote_state").pop();
    assert.ok(tally, "a client still showing its pre-restart vote is never corrected");
    const { deadlineMs, remainingMs, ...counts } = tally.payload as { deadlineMs?: number; remainingMs?: number };
    assert.deepEqual(counts, { votes: [], total: 2 });
    assert.ok(remainingMs !== undefined && remainingMs > 29_000 && remainingMs <= 30_000, `told ${remainingMs} ms of a fresh 30 s vote`);
    assert.ok(deadlineMs, "the restore re-armed no vote deadline");
  });

  test("a between-hands seat nobody came back to is released, so the vote it held up deals", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const { rt, emitted } = stubIo();
    useMemoryTableStores(t, { rows: [[ROOM, finishedRow()]] });
    t.mock.method(roomStore, "getRoomById", async () => room);
    t.mock.method(roomStore, "updateRoomStatus", async () => {});
    t.mock.method(roomStore, "releaseSeat", async () => null);

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "ana"), "restored");
    const game = activeGames.get(ROOM)!;
    assert.equal(game.gameState.roundOver, true);

    await vote(rt, "ana");
    assert.ok(!emitted.some((e) => e.event === "game:started"), "one vote of two deals nothing");

    clock.advance(lobbyGraceMs());
    await eventually(() => emitted.some((e) => e.event === "game:started"), "ana's vote closing the gate");
    assert.equal(game.playerMap[1], undefined, "besi's seat went when the grace ran out");
    assert.equal(game.gameState.roundOver, false);
  });
});

describe("dealing the next round", () => {
  test("a rooms.status write that fails still reaches every client", async (t) => {
    const { rt, emitted } = stubIo({
      updateRoomStatus: async () => {
        throw new Error("connection terminated");
      },
    });
    t.mock.method(roomStore, "getRoomById", async () => room);
    const game = duel({ rematchVotes: new Set(["ana"]) });

    const outcome = await vote(rt, "besi").catch((err: unknown) => err);

    assert.deepEqual(outcome, { ok: true });
    assert.equal(game.gameState.roundOver, false, "the next round was dealt in memory");
    assert.ok(emitted.some((e) => e.event === "game:state"), "nobody was sent their hand");
    assert.ok(emitted.some((e) => e.event === "game:started"));
  });

  test("two votes closing the gate together deal once, with the exchange", async (t) => {
    const { rt, emitted } = stubIo();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const read = t.mock.method(roomStore, "getRoomById", async () => {
      await held;
      return room;
    });
    t.mock.method(roomStore, "updateRoomStatus", async () => {});
    const game = duel({ rematchVotes: new Set(["ana"]) });

    const first = vote(rt, "besi");
    const second = vote(rt, "ana");
    await eventually(() => read.mock.callCount() > 0, "a vote reaching the room read");
    assert.ok(!emitted.some((e) => e.event === "game:started"), "both are still waiting on the room read");
    release();
    await Promise.all([first, second]);

    assert.equal(emitted.filter((e) => e.event === "game:started").length, 1);
    assert.ok(game.gameState.exchangePhase, "the second deal threw the exchange away");
    assert.equal(game.gameState.exchangePhase.winnerIdx, 0);
    assert.equal(game.gameState.exchangePhase.loserIdx, 1);
  });
});

describe("a new match at a standing bot-filled table", () => {
  test("opens with the exchange on the last match's finishingOrder, a bot's place among them", async (t) => {
    const { rt, emitted } = stubIo();
    const host = "ana";
    const lobby = {
      id: ROOM,
      code: "AAAAAA",
      hostUserId: host,
      status: "finished",
      gameMode: "free_for_all",
      maxPlayers: 4,
      visibility: "private",
    };
    t.mock.method(roomStore, "getRoomById", async () => lobby);
    t.mock.method(roomStore, "updateRoomStatus", async () => {});
    t.mock.method(roomStore, "closeForStart", async () => ({
      ok: true,
      roster: [{ seatIndex: 0, userId: host, user: { username: "Ana" } }],
      room: { ...lobby, status: "in_progress" },
    }));
    const bot = (i: number) => seat(i, [], { name: `Bot ${i}`, type: "bot", personality: "besnik" });
    duel({
      maxPlayers: 4,
      gameState: finishedRound([...seated("Ana"), bot(1), bot(2), bot(3)], ["p2", "p1", "p3", "p0"]),
      playerMap: { 0: host },
      botSeatsAtStart: new Set([1, 2, 3]),
      matchOver: true,
    });

    const outcome = await applyOrForward(rt, {
      kind: "startMatch",
      roomId: ROOM,
      userId: host,
      fillWithBots: true,
    });

    assert.deepEqual(outcome, { ok: true });
    assert.ok(emitted.some((e) => e.event === "game:started"));
    const dealt = activeGames.get(ROOM)!.gameState;
    assert.ok(dealt.exchangePhase, "the new match opened on the 3♠ instead");
    assert.equal(dealt.exchangePhase.winnerIdx, 2);
    assert.equal(dealt.exchangePhase.loserIdx, 0);
    assert.equal(dealt.openingCard, null);
  });
});

describe("between hands, online elsewhere is not back at this table", () => {
  test("a seatLost arms the lobby grace for an account whose socket is in another room", async (t) => {
    const { rt } = stubIo();
    useCluster(t, [{ userId: "besi", rooms: ["another-lobby"] }]);
    duel();

    await applyOrForward(rt, { kind: "seatLost", roomId: ROOM, userId: "besi" });

    assert.deepEqual(usersInLobbyGrace(ROOM), ["besi"], "besi now holds the rematch gate for good");
  });

  test("a restore arms it too", async (t) => {
    const { rt } = stubIo();
    useCluster(t, [
      { userId: "ana", rooms: [ROOM] },
      { userId: "besi", rooms: ["another-lobby"] },
    ]);
    useMemoryTableStores(t, { rows: [[ROOM, finishedRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "ana"), "restored");
    assert.deepEqual(usersInLobbyGrace(ROOM), ["besi"]);
  });
});

describe("a restore with one player present and one away", () => {
  test("between hands only the away seat gets the lobby grace", async (t) => {
    const { rt } = stubIo();
    useCluster(t, [{ userId: "ana", rooms: [ROOM] }]);
    useMemoryTableStores(t, { rows: [[ROOM, finishedRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, null), "restored");
    assert.deepEqual(usersInLobbyGrace(ROOM), ["besi"]);
  });

  test("mid-hand only the away seat gets the disconnect grace", async (t) => {
    const { rt } = stubIo();
    useCluster(t, [{ userId: "ana", rooms: [] }]);
    useMemoryTableStores(t, { rows: [[ROOM, midHandRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, null), "restored");
    assert.ok(pending("disconnect", seatKey(ROOM, "besi")));
    assert.ok(!pending("disconnect", seatKey(ROOM, "ana")), "ana is online and was given 60 s to come back anyway");
  });
});

describe("a restore whose presence sweep fails", () => {
  test("arms no grace, since the cluster never said who is away", async (t) => {
    const { rt } = stubIo();
    clusterDown(t);
    useMemoryTableStores(t, { rows: [[ROOM, finishedRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "ana"), "restored");
    assert.deepEqual(usersInLobbyGrace(ROOM), [], "a grace whose expiry releases a player seated elsewhere");
  });
});

describe("a seatLost that arrives after its player is back", () => {
  for (const roundOver of [false, true]) {
    test(`arms nothing ${roundOver ? "between hands" : "mid-hand"}`, async (t) => {
      const { rt, emitted } = stubIo();
      useCluster(t, [{ userId: "besi", rooms: [ROOM] }]);
      duel(roundOver ? {} : { gameState: midRound({ players: seated("Ana", "Besi") }) });

      await applyOrForward(rt, { kind: "seatLost", roomId: ROOM, userId: "besi" });

      assert.ok(!emitted.some((e) => e.event === "game:player_disconnected"));
      assert.ok(!pending("disconnect", seatKey(ROOM, "besi")), "a disconnect grace no reconnect will clear");
      assert.deepEqual(usersInLobbyGrace(ROOM), []);
    });
  }
});

/** Two humans at a round that has just ended, short of the match target. */
async function roundJustEnded(t: TestContext) {
  const clock = fakeClock();
  t.after(installClock(clock));
  const { rt, emitted } = stubIo();
  t.mock.method(roomStore, "getRoomById", async () => room);
  t.mock.method(roomStore, "updateRoomStatus", async () => {});
  t.mock.method(roomStore, "releaseSeat", async () => null);
  t.mock.method(roomStore, "upsertRoomPlayer", async () => {});
  const game = duel();
  const expiries = expiriesOf(t, rt);
  await handleRoundOver(rt, ROOM, game);
  return { rt, emitted, game, clock, expiries };
}

/** Each vote-deadline expiry the clock fires, to be awaited rather than slept past. */
function expiriesOf(t: TestContext, rt: TableRuntime): Promise<void>[] {
  const runs: Promise<void>[] = [];
  const expire = rt.expireVoteDeadline;
  t.mock.method(rt, "expireVoteDeadline", (roomId: string) => {
    const run = expire(roomId);
    runs.push(run);
    return run;
  });
  return runs;
}

const lastVoteState = (emitted: { event: string; payload: unknown }[]) =>
  emitted.filter((e) => e.event === "game:vote_state").pop()?.payload as
    | { votes: string[]; total: number; deadlineMs?: number; remainingMs?: number }
    | undefined;

describe("the next-round vote deadline", () => {
  test("a seated human who never votes is handed to a bot, the round deals, and the seat can be reclaimed", async (t) => {
    const { rt, emitted, game, clock, expiries } = await roundJustEnded(t);
    assert.equal(game.matchOver, false);
    assert.ok(pending("voteDeadline", ROOM), "a round of a continuing match ended with no deadline");
    assert.equal(lastVoteState(emitted)?.remainingMs, 30_000, "the clients were never told the deadline");

    await vote(rt, "ana");
    assert.ok(pending("voteDeadline", ROOM), "a vote cleared the deadline the other seat is held to");
    assert.equal(game.gameState.roundOver, true);

    clock.advance(29_000);
    assert.equal(expiries.length, 0, "the deadline expired before its 30 s were up");
    assert.equal(game.playerMap[1], "besi", "the seat went before its 30 s were up");

    clock.advance(1_000);
    await Promise.all(expiries);
    assert.equal(game.playerMap[1], undefined, "besi still holds the seat past the deadline");
    assert.equal(game.gameState.players[1]!.type, "bot");
    assert.equal(game.playerMap[0], "ana", "the voter was vacated too");
    assert.equal(game.gameState.roundOver, false, "ana's vote did not deal once besi was gone");
    assert.ok(emitted.some((e) => e.event === "game:started"));
    assert.ok(!pending("voteDeadline", ROOM), "the deal left the deadline armed into the round");

    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "besi" }), { ok: true });
    assert.equal(game.playerMap[1], "besi", "besi could not reclaim the seat");
  });

  test("a vote landing while the deadline expires never abandons the match", async (t) => {
    const { rt, emitted, game, clock, expiries } = await roundJustEnded(t);
    await vote(rt, "ana");
    t.mock.method(roomStore, "releaseSeat", async (_roomId: string, userId: string) => {
      if (userId === "besi") await vote(rt, "besi");
      return null;
    });

    clock.advance(30_000);
    assert.equal(expiries.length, 1, "the deadline never expired");
    await Promise.all(expiries);

    assert.ok(!emitted.some((e) => e.event === "game:player_left"), "a vacate ran against the hand the vote dealt");
    assert.equal(activeGames.get(ROOM), game, "the match was disposed");
    assert.equal(game.gameState.roundOver, false, "the next round never dealt");
  });

  test("a silent seat that votes before its turn to go keeps its seat", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    t.after(() => clearAllTimersForUser("cleo", ROOM));
    const { rt } = stubIo();
    t.mock.method(roomStore, "getRoomById", async () => ({ ...room, maxPlayers: 3 }));
    t.mock.method(roomStore, "updateRoomStatus", async () => {});
    t.mock.method(roomStore, "upsertRoomPlayer", async () => {});
    t.mock.method(roomStore, "releaseSeat", async (_roomId: string, userId: string) => {
      if (userId === "besi") await vote(rt, "cleo");
      return null;
    });
    const game = duel({
      maxPlayers: 3,
      gameState: finishedRound(seated("Ana", "Besi", "Cleo"), ["p0", "p1", "p2"]),
      playerMap: { 0: "ana", 1: "besi", 2: "cleo" },
    });
    const expiries = expiriesOf(t, rt);
    await handleRoundOver(rt, ROOM, game);
    await vote(rt, "ana");

    clock.advance(30_000);
    assert.equal(expiries.length, 1, "the deadline never expired");
    await Promise.all(expiries);

    assert.equal(game.playerMap[1], undefined, "besi never voted and still holds the seat");
    assert.equal(game.playerMap[2], "cleo", "cleo was vacated after her vote counted");
    assert.equal(game.gameState.roundOver, false, "ana's and cleo's votes did not deal");
  });

  test("a seat reclaimed while its row is being released keeps its row and the room", async (t) => {
    const { rt, game, clock, expiries } = await roundJustEnded(t);
    const rows = new Set(["ana", "besi"]);
    let host = "besi";
    const upsert = async (_roomId: string, userId: string) => {
      rows.add(userId);
    };
    t.mock.method(roomStore, "upsertRoomPlayer", upsert);
    t.mock.method(roomStore, "restoreSeat", async (roomId: string, userId: string, _seat: number, asHost: boolean) => {
      await upsert(roomId, userId);
      if (asHost) host = userId;
    });
    t.mock.method(roomStore, "releaseSeat", async (_roomId: string, userId: string) => {
      if (userId === "besi") await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "besi" });
      rows.delete(userId);
      const wasHost = host === userId;
      if (wasHost) host = [...rows][0]!;
      return { room: { ...room, hostUserId: host }, remaining: [], emptied: false, wasHost };
    });
    await vote(rt, "ana");

    clock.advance(30_000);
    assert.equal(expiries.length, 1, "the deadline never expired");
    await Promise.all(expiries);

    assert.equal(game.playerMap[1], "besi", "besi's rejoin never reclaimed the seat");
    assert.ok(rows.has("besi"), "besi is seated with no room_players row");
    assert.equal(host, "besi", "besi is seated but the release handed the room to ana");
  });

  test("a rejoin at the results screen neither clears nor restarts it", async (t) => {
    const { rt, emitted, clock } = await roundJustEnded(t);
    const armedAt = deadline("voteDeadline", ROOM);
    assert.ok(armedAt !== undefined);

    clock.advance(20_250);
    await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "besi" });

    assert.equal(deadline("voteDeadline", ROOM), armedAt, "a rejoin loop would hold the table forever");
    assert.equal(lastVoteState(emitted)?.remainingMs, 9_750, "the rejoining client sees a full clock, or whole seconds");
  });

  test("a deadline the database fails is held again, and deals once the database answers", async (t) => {
    const { rt, emitted, game, clock, expiries } = await roundJustEnded(t);
    let down = true;
    t.mock.method(roomStore, "getRoomById", async () => {
      if (down) throw new Error("database down");
      return room;
    });
    await vote(rt, "ana");

    clock.advance(30_000);
    await Promise.all(expiries);
    assert.equal(expiries.length, 1);
    assert.equal(game.playerMap[1], undefined, "besi still holds the seat past the deadline");
    assert.equal(game.gameState.roundOver, true, "the round dealt without the room's settings");
    assert.equal(deadline("voteDeadline", ROOM), clock.now() + 30_000, "ana waits on a table nothing will deal");
    assert.equal(lastVoteState(emitted)?.remainingMs, 30_000, "ana was never told the new deadline");

    clock.advance(30_000);
    await Promise.all(expiries);
    assert.equal(expiries.length, 2, "a second failure is held again too");
    assert.ok(pending("voteDeadline", ROOM));

    down = false;
    clock.advance(30_000);
    await Promise.all(expiries);
    assert.equal(game.gameState.roundOver, false, "the database came back and the table still did not deal");
    assert.equal(game.playerMap[0], "ana");
    assert.ok(!pending("voteDeadline", ROOM));
  });

  test("a deadline whose room is gone closes the table instead of trying again", async (t) => {
    const { rt, emitted, clock, expiries } = await roundJustEnded(t);
    t.mock.method(roomStore, "getRoomById", async () => undefined);
    await vote(rt, "ana");
    clock.advance(30_000);
    await Promise.all(expiries);
    assert.ok(!activeGames.has(ROOM), "a table nothing can deal is kept");
    assert.ok(!pending("voteDeadline", ROOM));
    assert.ok(emitted.some((e) => JSON.stringify(e).includes("GAME_INTERRUPTED_SERVER_ERROR")), "ana is not told why it ended");
  });

  test("a silent player at the table is dealt in, and one who then misses the first turn goes to a bot", async (t) => {
    const { rt, game, clock, expiries } = await roundJustEnded(t);
    t.mock.method(rt.presence, "isAtTable", async () => true);
    await vote(rt, "ana");
    clock.advance(30_000);
    await Promise.all(expiries);
    assert.deepEqual(game.playerMap, { 0: "ana", 1: "besi" }, "besi lost the seat over a button");
    assert.equal(game.gameState.roundOver, false, "the table still waited for besi");

    for (let turns = 0; turns < 6 && game.playerMap[1]; turns++) {
      clock.advance(60_000);
      await settleInFlight(1_000);
    }
    assert.equal(game.playerMap[1], undefined, "besi holds the table up turn after turn");
    assert.equal(game.playerMap[0], "ana");
    assert.ok(activeGames.has(ROOM), "ana's match ended with besi's seat");
    assert.equal(game.gameState.roundOver, false);
  });

  test("a player carried in who then votes themselves is on no trial", async (t) => {
    const { rt, game, clock, expiries } = await roundJustEnded(t);
    t.mock.method(rt.presence, "isAtTable", async () => true);
    const read = t.mock.method(roomStore, "getRoomById", async () => {
      throw new Error("the database is away");
    });
    await vote(rt, "ana");
    clock.advance(30_000);
    await Promise.all(expiries);
    assert.deepEqual([...game.carriedIn], ["besi"], "the deal did not fail as this test needs");
    read.mock.mockImplementation(async () => room as never);
    await vote(rt, "besi");
    assert.equal(game.gameState.roundOver, false);
    assert.equal(game.carriedIn.size, 0, "besi pressed Next and would still lose the seat at the first late turn");
  });

  test("a silent player whose last turn already ran out goes at the deadline", async (t) => {
    const { rt, game, clock, expiries } = await roundJustEnded(t);
    t.mock.method(rt.presence, "isAtTable", async () => true);
    game.timedOut.add("besi");
    await vote(rt, "ana");
    clock.advance(30_000);
    await Promise.all(expiries);
    assert.equal(game.playerMap[1], undefined);
    assert.equal(game.gameState.roundOver, false);
  });

  test("a table where nobody voted and nobody is there loses every human seat", async (t) => {
    const { clock, expiries } = await roundJustEnded(t);

    clock.advance(30_000);
    assert.equal(expiries.length, 1, "the deadline never expired");
    await Promise.all(expiries);

    assert.equal(activeGames.has(ROOM), false, "a table of bots alone was kept between rounds");
    assert.ok(!pending("voteDeadline", ROOM));
  });

  test("the round that ends the match arms none: the new-match vote is optional", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const { rt } = stubIo();
    t.mock.method(roomStore, "updateRoomStatus", async () => {});
    const game = duel({ cumulativeScores: { ana: 6, besi: 0 }, matchTarget: 7 });

    await handleRoundOver(rt, ROOM, game);

    assert.equal(game.matchOver, true);
    assert.ok(!pending("voteDeadline", ROOM));
  });

  test("a restore between rounds re-arms a full one, even when the cluster never said who is away", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const { rt } = stubIo();
    clusterDown(t);
    useMemoryTableStores(t, { rows: [[ROOM, finishedRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "ana"), "restored");

    assert.equal(deadline("voteDeadline", ROOM), clock.now() + 30_000);
  });

  test("a restore mid-hand arms none", async (t) => {
    const { rt } = stubIo();
    useCluster(t, [
      { userId: "ana", rooms: [ROOM] },
      { userId: "besi", rooms: [ROOM] },
    ]);
    useMemoryTableStores(t, { rows: [[ROOM, midHandRow()]] });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, null), "restored");
    assert.ok(!pending("voteDeadline", ROOM));
  });
});
