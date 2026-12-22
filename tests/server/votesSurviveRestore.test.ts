// tests/server/votesSurviveRestore.test.ts — a vote reaches the table's row, so the instance that
// restores the table next (a crashed owner's takeover, a hand-off) counts it. No database.
import { test, describe } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { heldRoom, rehydrateClaimed } from "../helpers/heldRoom.ts";
import { useMemoryTableStores, type MemoryTableStores } from "../helpers/memoryTableStores.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { eventually } from "../helpers/client.ts";
import { rehydrateGame } from "../../server/game/tableLifecycle.ts";
import { applyOrForward } from "../../server/game/tableRouter.ts";
import { activeGames, type OnlineGameState } from "../../server/game/gameRoom.ts";
import { clearRoomDisconnectTimers, clearRoomTimers, pending } from "../../server/game/gameTimers.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { unpackPersistedState } from "../../shared/persistedEnvelope.ts";
import { toEnvelope } from "../../server/game/tableState.ts";
import { refuse } from "../../server/shared/refusal.ts";
import { aThreePlayed, seat, state } from "../support/game.ts";

const ROOM = "votes-survive-restore-room";

/** `game` held here over `stores`, writing its row through the real writers. */
async function heldTable(t: TestContext, { rows }: MemoryTableStores, game: OnlineGameState) {
  const { rt, sent } = recordingRuntime({ persist: "real" });
  await heldRoom(t, ROOM);
  activeGames.set(ROOM, game);
  t.after(() => {
    const live = activeGames.get(ROOM);
    if (live) clearRoomDisconnectTimers(live);
    clearRoomTimers(ROOM);
    activeGames.delete(ROOM);
  });
  const stored = () => {
    const row = unpackPersistedState(rows.get(ROOM));
    return row.ok ? row : null;
  };
  /** The table as the next owner restores it from the row. */
  const restored = async () => {
    activeGames.delete(ROOM);
    assert.equal(await rehydrateGame(rt, ROOM, "alice"), "restored");
    return activeGames.get(ROOM)!;
  };
  return { rt, sent, stored, restored };
}

describe("a vote cast before a restore", () => {
  const betweenRounds = () =>
    onlineTable({
      roomId: ROOM,
      roundsPlayed: 1,
      gameState: state({
        players: [seat(0), seat(1)],
        roundOver: true,
        finishingOrder: ["p0", "p1"],
        playedRanks: aThreePlayed(),
      }),
      playerMap: { 0: "alice", 1: "bob" },
    });

  const rematchVote = (rt: Parameters<typeof applyOrForward>[0], wants: boolean) =>
    applyOrForward(rt, { kind: "rematchVote", roomId: ROOM, userId: "alice", wants });

  test("for the next round is in the row, and counted by the table restored from it", async (t) => {
    const { rt, stored, restored } = await heldTable(t, useMemoryTableStores(t), betweenRounds());

    assert.deepEqual(await rematchVote(rt, true), { ok: true });
    await eventually(() => stored()?.match.rematchVotes.includes("alice"), "the vote to reach the row");

    const game = await restored();
    assert.deepEqual(game.rematchVotes, new Set(["alice"]));
  });

  test("and then withdrawn is gone from the row, so the restore does not revive it", async (t) => {
    const { rt, stored, restored } = await heldTable(t, useMemoryTableStores(t), betweenRounds());

    await rematchVote(rt, true);
    await eventually(() => stored()?.match.rematchVotes.includes("alice"), "the vote to reach the row");
    assert.deepEqual(await rematchVote(rt, false), { ok: true });
    await eventually(() => stored()?.match.rematchVotes.length === 0, "the withdrawal to reach the row");

    const game = await restored();
    assert.deepEqual(game.rematchVotes, new Set());
  });

  test("to end the match is in the row, counted by the table restored from it, and told to its room", async (t) => {
    const { rt, sent, stored, restored } = await heldTable(
      t,
      useMemoryTableStores(t),
      onlineTable({
        roomId: ROOM,
        roundsPlayed: 1,
        gameState: state({
          players: [seat(0), seat(1, [], { type: "bot" }), seat(2)],
          playedRanks: aThreePlayed(),
        }),
        playerMap: { 0: "alice", 2: "carl" },
        vacatedSeats: new Map([[1, { userId: "bob", username: "Bob", away: { rounds: 0, moves: null } }]]),
      })
    );

    assert.deepEqual(await applyOrForward(rt, { kind: "endMatchVote", roomId: ROOM, userId: "alice", wants: true }), { ok: true });
    await eventually(() => stored()?.seats.endMatchVotes.includes("alice"), "the vote to reach the row");

    sent.length = 0;
    const game = await restored();
    assert.deepEqual(game.endMatchVotes, new Set(["alice"]));
    const told = sent.find((e) => e.event === "game:end_match_vote_state");
    assert.deepEqual([told?.to, told?.payload], [{ room: ROOM }, { votes: ["alice"], total: 2 }]);
  });

  test("for a new match, refused until the table is ready, is in the row, and counted by the table restored from it", async (t) => {
    const stores = useMemoryTableStores(t, {
      rooms: [[ROOM, { hostUserId: "alice", code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 2, status: "finished" }]],
    });
    const { rt, stored, restored } = await heldTable(t, stores, { ...betweenRounds(), matchOver: true });

    assert.deepEqual(await applyOrForward(rt, { kind: "startMatch", roomId: ROOM, userId: "alice" }), refuse("NEW_MATCH_NOT_READY"));
    await eventually(() => stored()?.match.rematchVotes.includes("alice"), "the vote to reach the row");

    const game = await restored();
    assert.deepEqual(game.rematchVotes, new Set(["alice"]));
  });
});

describe("a table restored between rounds with every seated human's vote already cast", () => {
  const fullRow = (t: TestContext, match: Partial<OnlineGameState> = {}) => {
    const full = onlineTable({
      roomId: ROOM,
      roundsPlayed: 1,
      gameState: state({ players: [seat(0), seat(1)], roundOver: true, finishingOrder: ["p0", "p1"], playedRanks: aThreePlayed() }),
      playerMap: { 0: "alice", 1: "bob" },
      rematchVotes: new Set(["alice", "bob"]),
      ...match,
    });
    t.after(() => {
      const live = activeGames.get(ROOM);
      if (live) clearRoomDisconnectTimers(live);
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    });
    return {
      rooms: [[ROOM, { hostUserId: "alice", code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 2, status: "finished" }]],
      rows: [[ROOM, JSON.parse(JSON.stringify(toEnvelope(full)))]],
    } satisfies Parameters<typeof useMemoryTableStores>[1];
  };

  test("deals the next round at once, rather than waiting out the deadline", async (t) => {
    useMemoryTableStores(t, fullRow(t));

    assert.equal(await rehydrateClaimed(t, recordingRuntime().rt, ROOM, "alice"), "restored");
    const game = activeGames.get(ROOM)!;
    assert.equal(game.gameState.roundOver, false, "the restored table did not deal the round every seat voted for");
    assert.deepEqual(game.rematchVotes, new Set());
    assert.equal(game.roundsPlayed, 1);
  });

  test("at match end deals the next match at once, as the same tally does live", async (t) => {
    useMemoryTableStores(t, fullRow(t, { matchOver: true }));

    assert.equal(await rehydrateClaimed(t, recordingRuntime().rt, ROOM, "alice"), "restored");
    const game = activeGames.get(ROOM)!;
    assert.equal(game.gameState.roundOver, false, "the restored table did not deal the match every seat voted for");
    assert.equal(game.matchOver, false);
    assert.equal(game.roundsPlayed, 0, "the deal carried on the finished match rather than starting the next");
    assert.deepEqual(game.rematchVotes, new Set());
  });

  test("at the end of a match ended by agreement deals nothing", async (t) => {
    useMemoryTableStores(t, fullRow(t, { matchOver: true, endedByVote: true }));

    assert.equal(await rehydrateClaimed(t, recordingRuntime().rt, ROOM, "alice"), "restored");
    const game = activeGames.get(ROOM)!;
    assert.equal(game.gameState.roundOver, true, "a match ended by agreement was dealt again");
    assert.equal(game.matchOver, true);
  });

  test("whose deal throws is still restored, with its votes, and leaves the deal to the vote deadline", async (t) => {
    useMemoryTableStores(t, fullRow(t));
    const { rt } = recordingRuntime({
      store: {
        rooms: {
          ...roomStore,
          getRoomById: async () => {
            throw new Error("planted: the deal's room read failed");
          },
        },
      },
    });

    assert.equal(await rehydrateClaimed(t, rt, ROOM, "alice"), "restored");
    const game = activeGames.get(ROOM)!;
    assert.equal(game.gameState.roundOver, true);
    assert.deepEqual(game.rematchVotes, new Set(["alice", "bob"]));
    assert.ok(pending("voteDeadline", ROOM), "nothing is left to deal the round the votes asked for");
  });
});
