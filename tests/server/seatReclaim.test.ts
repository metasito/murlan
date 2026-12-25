// #850 clause 7: the seat is reclaimable by the same account for the life of
// the match. Routed through the real `applyOrForward` -> `applyTableAction`
// -> `rejoinAction` path, rather than calling a private function directly, so the DoD's own
// four things — the rejoin path, both announcements, and the AFK-rearm guard
// — are each proved against the actual wiring, not a stand-in for it.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { applyOrForward } from "../../server/game/tableRouter.ts";
import { armTurn } from "../../server/game/gameTurn.ts";
import type { TableRuntime } from "../../server/game/tableRuntime.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { resolveRoundEnd } from "../../server/game/onlineGameLogic.ts";
import { scoresByEngineId } from "../../server/game/tableBroadcasts.ts";
import { applyRoundFold } from "../../server/game/matchLedger.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { tableDritaLeft } from "../helpers/onlineTable.ts";
import { refuse, type Outcome } from "../../server/shared/refusal.ts";
import { finishedRound } from "../support/game.ts";

const ROOM = "seat-reclaim-room";

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

/** The table Drita left, in memory. It is Alice's turn, not the vacated seat's, so no bot timer fires. */
function vacatedTable(over: Partial<OnlineGameState> = {}): OnlineGameState {
  const game = tableDritaLeft({ roomId: ROOM, roundsPlayed: 1, releasedSeats: new Set(["drita"]), ...over });
  game.gameState.lastMove = { seq: 1, kind: "pass", seat: 3, closedTrick: true };
  activeGames.set(ROOM, game);
  return game;
}

const rejoin = (rt: TableRuntime, userId = "drita") => applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId });

const roomsWith = (over: Partial<typeof roomStore>) => recordingRuntime({ store: { rooms: { ...roomStore, ...over } } });

describe("a vacated seat is reclaimable by the account that left it (#850 clause 7)", () => {
  test("reclaim restores the seat, and both the departure and the return are announced", async () => {
    const { rt, sent } = recordingRuntime();
    const game = vacatedTable();

    assert.equal((await rejoin(rt)).ok, true);
    assert.equal(game.playerMap[1], "drita", "the seat must read as drita's again");
    assert.ok(!game.vacatedSeats.has(1));
    assert.ok(!game.releasedSeats.has("drita"), "reclaiming un-releases the account");
    assert.equal(game.gameState.players[1]!.type, "human");

    const reconnected = sent.find((e) => e.event === "game:player_reconnected");
    assert.ok(reconnected, "the return must be announced");
    assert.equal((reconnected.payload as { seatIndex: number }).seatIndex, 1);
  });

  test("the seat stays the bot's while its player sits at another running match, or once the table has gone", async () => {
    const claims: [Outcome, (typeof roomStore)["reclaimRoomSeat"]][] = [
      [
        refuse("SEATED_ELSEWHERE", { roomId: "other-room", roomCode: "BBBBBB" }),
        async () => ({ ok: false, reason: "seated_live", room: { id: "other-room", code: "BBBBBB" } as never }),
      ],
      [{ ok: false, code: "NO_LIVE_GAME" }, async () => (activeGames.delete(ROOM), { ok: true, released: [] })],
    ];
    for (const [refusal, reclaimRoomSeat] of claims) {
      const game = vacatedTable({ releasedSeats: new Set() });
      assert.deepEqual(await rejoin(roomsWith({ reclaimRoomSeat }).rt), refusal);
      assert.deepEqual(game.playerMap, { 0: "alice", 2: "carl", 3: "dee" });
      assert.equal(game.gameState.players[1]!.type, "bot");
    }
  });

  test("a player who was waiting in another room when they came back is shown as gone from it", async () => {
    const left = { id: "left-room", code: "BBBBBB", gameMode: "free_for_all", maxPlayers: 4, status: "waiting", hostUserId: "ema" } as never;
    const remaining = [{ userId: "ema", seatIndex: 0, user: { id: "ema", username: "Ema" } }] as never;
    const { rt, sent } = roomsWith({
      reclaimRoomSeat: async () => ({ ok: true, released: [{ room: left, remaining, emptied: false, wasHost: false }] }),
      upsertRoomPlayer: async () => {},
    });
    vacatedTable({ releasedSeats: new Set() });
    assert.deepEqual(await rejoin(rt), { ok: true });
    const told = sent.find((e) => e.event === "room:state");
    assert.deepEqual(told?.to, { room: "left-room" });
    assert.deepEqual((told?.payload as { players: { userId: string }[] }).players.map((p) => p.userId), ["ema"]);
  });

  test("a store that fails to record the seat does not cost the player it", async () => {
    const down = async () => Promise.reject(new Error("db down"));
    const game = vacatedTable({ releasedSeats: new Set() });
    assert.deepEqual(await rejoin(roomsWith({ reclaimRoomSeat: down, upsertRoomPlayer: down }).rt), { ok: true });
    assert.equal(game.playerMap[1], "drita");
  });

  test("SEAT_RELEASED still answers once the seat itself is not reclaimable", async () => {
    vacatedTable({ vacatedSeats: new Map() });
    assert.deepEqual(await rejoin(recordingRuntime().rt), { ok: false, code: "SEAT_RELEASED" });
  });

  test("a stranger who never sat here is unauthorized, not seat-released", async () => {
    vacatedTable({ vacatedSeats: new Map(), releasedSeats: new Set() });
    assert.deepEqual(await rejoin(recordingRuntime().rt, "ghost"), { ok: false, code: "UNAUTHORIZED" });
  });

  test("a reclaim ahead of a pending bot timer re-arms instead of playing the reclaimed seat's turn", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const { rt } = recordingRuntime();
    const game = vacatedTable();
    game.gameState.currentTurnIndex = 1; // the vacated seat's own turn is up next
    // A short delay stands in for the real 1.2 s default.
    process.env.MURLAN_BOT_MOVE_DELAY_MS = "5";
    t.after(() => delete process.env.MURLAN_BOT_MOVE_DELAY_MS);

    armTurn(rt, ROOM);
    assert.ok(!game.turnDeadlineMs, "a vacant acting seat carries no human AFK clock yet");

    // The reclaim lands while that timer is still pending.
    await rejoin(rt);
    clock.advance(5);

    // The guard (server/game/gameTurn.ts's runBotTurn) sees the seat reclaimed
    // and re-arms rather than playing on drita's behalf — her hand is
    // untouched and the seat now carries a human AFK clock instead.
    assert.equal(game.gameState.currentTurnIndex, 1, "nothing played the reclaimed seat's turn for it");
    assert.equal(typeof game.turnDeadlineMs, "number", "the seat now carries its own AFK clock");
  });
});

describe("a reclaim merges the vacated seat's carried points into the returning player's own key (#894)", () => {
  const scores = () => ({ alice: 2, drita: 8, carl: 1, dee: 1 });

  /** One round Drita's seat finishes first in, worth 3 points under whichever key the seat now scores to. */
  const roundWonBySeatOne = (game: OnlineGameState) =>
    resolveRoundEnd({
      state: finishedRound(game.gameState.players, ["p1", "p0", "p2", "p3"]),
      playerMap: game.playerMap,
      cumulativeScores: game.cumulativeScores,
      matchTarget: game.matchTarget,
      matchLength: "match",
      gameMode: "free_for_all",
      roundFlags: {},
      abandonedSeats: new Map(),
      vacatedSeats: game.vacatedSeats,
    });

  test("cumulativeScores, both readers, and endMatchVotes all agree after the reclaim", async () => {
    const { rt, sent } = recordingRuntime();
    const game = vacatedTable({ cumulativeScores: scores(), roundsPlayed: 2, endMatchVotes: new Set(["alice", "carl"]) });

    applyRoundFold(game, roundWonBySeatOne(game));
    assert.equal(game.cumulativeScores["bot:1"], 3, "the vacated seat must actually have scored, or the rest proves nothing");
    assert.equal(
      scoresByEngineId(game)["p1"],
      11,
      "a still-vacated seat's live-standings row shows the frozen total plus the bot's, not just the bot's"
    );

    assert.equal((await rejoin(rt)).ok, true);
    assert.equal(game.cumulativeScores["bot:1"], undefined, "the orphaned bucket must be gone");
    assert.equal(game.cumulativeScores.drita, 11, "the frozen total plus the bot's carried points");
    assert.equal(scoresByEngineId(game)["p1"], 11, "the live-standings reader must agree with the ledger");
    const sum = Object.values(game.cumulativeScores).reduce((a, b) => a + b, 0);
    assert.equal(sum, 6 * game.roundsPlayed, "the standings must sum to the rounds played, asserted as arithmetic");
    assert.equal(game.endMatchVotes.size, 0, "a roster change makes the vote new again");
    const voteState = sent.filter((e) => e.event === "game:end_match_vote_state").pop();
    assert.ok(voteState, "the cleared tally must be broadcast, not just held in server memory");
    assert.deepEqual(
      (voteState.payload as { votes: string[] }).votes,
      [],
      "a client still showing alice+carl's old vote would need this to know it is gone"
    );
  });

  test("the carried points can be the difference in crossing the match target (applyRoundFold)", async () => {
    const { rt } = recordingRuntime();
    const game = vacatedTable({ cumulativeScores: scores(), matchTarget: 12 });

    // Still vacated: the bot carries 3 points under "bot:1" and drita stays
    // frozen at 8, below the 12 target either way.
    const first = roundWonBySeatOne(game);
    applyRoundFold(game, first);
    assert.equal(first.matchOver, false, "8 and 3 apart do not yet reach 12 either way");

    await rejoin(rt);
    assert.equal(game.cumulativeScores.drita, 11, "the reclaim already merged the carried 3 points");

    // She finishes first again: 11 (merged) + 3 = 14, over the 12 target. A
    // reader that resolved the target from the orphaned "bot:1" bucket would
    // see only 8 + 3 = 11 and wrongly call the match still running.
    const second = roundWonBySeatOne(game);
    assert.equal(second.cumulativeScores.drita, 14);
    assert.equal(second.matchOver, true, "the match must end the instant the merged total crosses target");
    assert.deepEqual(second.matchWinners, ["drita"]);
  });
});
