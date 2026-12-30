// When a match is judged to count for the ladder, and what that is held to afterwards.
import { afterEach, describe, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { startMatchAction } from "../../server/game/tableLifecycle.ts";
import { rematchVoteAction } from "../../server/game/tableVotes.ts";
import { vacateSeat } from "../../server/game/gameTurn.ts";
import { activeGames, type OnlineGameState } from "../../server/game/gameRoom.ts";
import { rankedInMatch } from "../../server/game/ladderTerms.ts";
import { clearAllTimersForUser, clearRoomTimers } from "../../server/game/gameTimers.ts";
import { friendStore } from "../../server/store/friendStore.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { logger } from "../../server/shared/logger.ts";
import { roomStatePayload } from "../../server/socket/socketTable.ts";
import type { TableAction } from "../../server/game/tableActions.ts";
import type { Room } from "../../shared/schema.ts";
import { startRound } from "../../lib/game/gameEngine.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";

const NOBODY_ASKED = { tablePresence: async () => null };

const ROOM = "ladder-terms-room";
const USERS = ["ana", "besi", "carl", "drita"];

afterEach(() => {
  for (const userId of USERS) clearAllTimersForUser(userId, ROOM);
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

type Pairs = [string, string][];

function useTable(t: TestContext, { room = {}, seated = ["ana", "besi", "carl"], friends = async () => [] }: {
  room?: Partial<Room>;
  seated?: string[];
  friends?: (userIds: readonly string[]) => Promise<Pairs>;
} = {}) {
  t.mock.method(friendStore, "clearGameInvites", async () => [] as string[]);
  useMemoryTableStores(t, {
    rooms: [[ROOM, { code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 3, status: "waiting", hostUserId: "ana", autoStart: true, ...room }]],
    seats: [[ROOM, seated.map((userId, seatIndex) => ({ userId, seatIndex, user: { id: userId, username: userId } as never }))]],
  });
  const asked: string[][] = [];
  const { rt } = recordingRuntime({
    store: {
      friends: {
        pairsAmong: async (userIds) => {
          asked.push([...userIds]);
          return friends(userIds);
        },
      },
    },
  });
  return { rt, asked };
}

const start = (fillWithBots = false) =>
  ({ id: "s1", kind: "startMatch", roomId: ROOM, userId: "ana", fillWithBots }) as unknown as Extract<TableAction, { kind: "startMatch" }>;

const FRIENDS: Pairs = [["ana", "carl"]];

describe("a match dealt for the first time", () => {
  test("in a quick match with a person in every seat counts, and names the friends among them", async (t) => {
    const { rt, asked } = useTable(t, { friends: async () => FRIENDS });
    assert.deepEqual(await startMatchAction(rt, start()), { ok: true });
    assert.deepEqual(activeGames.get(ROOM)!.ladder, { friends: FRIENDS });
    assert.deepEqual(asked, [["ana", "besi", "carl"]]);
  });

  const uncounted: [string, Parameters<typeof useTable>[1], boolean][] = [
    ["in a room somebody opened", { room: { autoStart: false } }, false],
    ["in an open room that strangers may join", { room: { autoStart: false, visibility: "public" } }, false],
    ["in a quick match somebody joined by code, now or before", { room: { joinedByCode: true } }, false],
    ["in a quick match its host filled with bots", { seated: ["ana", "besi"] }, true],
    ["in a quick match of two pairs", { room: { gameMode: "teams", maxPlayers: 4 }, seated: USERS }, false],
  ];
  for (const [name, setup, bots] of uncounted) {
    test(`${name} does not count, and asks nobody's friends`, async (t) => {
      const { rt, asked } = useTable(t, setup);
      assert.deepEqual(await startMatchAction(rt, start(bots)), { ok: true });
      assert.equal(activeGames.get(ROOM)!.ladder, null);
      assert.deepEqual(asked, []);
    });
  }

  test("is dealt but does not count when the friendships cannot be read", async (t) => {
    const logged = t.mock.method(logger, "error", () => {});
    const { rt } = useTable(t, { friends: async () => { throw new Error("db down"); } });
    assert.deepEqual(await startMatchAction(rt, start()), { ok: true });
    assert.equal(activeGames.get(ROOM)!.gameState.roundOver, false);
    assert.equal(activeGames.get(ROOM)!.ladder, null);
    assert.equal(logged.mock.callCount(), 1);
  });

  test("does not count when a seat goes to a bot while the friendships are read", async (t) => {
    const { rt } = useTable(t, {
      friends: async () => {
        delete (activeGames.get(ROOM)!.playerMap as Record<number, string>)[2];
        return [];
      },
    });
    assert.deepEqual(await startMatchAction(rt, start()), { ok: true });
    assert.equal(activeGames.get(ROOM)!.ladder, null);
  });
});

describe("a match whose players are still being taken off the tables they watched", () => {
  test("does not count when a seat goes to a bot meanwhile", async (t) => {
    const { rt } = useTable(t);
    const { instanceOf } = rt.peers;
    rt.peers.instanceOf = async (userId) => {
      await new Promise((resolve) => setImmediate(resolve));
      delete (activeGames.get(ROOM)!.playerMap as Record<number, string>)[2];
      return instanceOf(userId);
    };
    assert.deepEqual(await startMatchAction(rt, start()), { ok: true });
    assert.equal(activeGames.get(ROOM)!.ladder, null);
  });
});

describe("a match already dealt", () => {
  const seats = ["ana", "besi", "carl"].map((name) => ({ name, type: "human" as const }));
  const between = (over: Partial<OnlineGameState>) => {
    const game = onlineTable({
      roomId: ROOM,
      maxPlayers: 3,
      roundsPlayed: 1,
      playerMap: { 0: "ana", 1: "besi", 2: "carl" },
      ladder: { friends: [] },
      gameState: { ...startRound(seats, "free_for_all"), roundOver: true, finishingOrder: ["player_0", "player_1", "player_2"] },
      ...over,
    });
    activeGames.set(ROOM, game);
    return game;
  };
  const vote = (userId: string) => ({ id: `v-${userId}`, kind: "rematchVote" as const, roomId: ROOM, userId, wants: true });

  test("still counts, on the terms it was dealt on, after a player leaves and others become friends", async (t) => {
    const { rt, asked } = useTable(t, { room: { status: "finished" }, friends: async () => FRIENDS });
    const game = between({ rematchVotes: new Set(["ana"]) });
    await vacateSeat(rt, ROOM, "carl");
    assert.deepEqual(await rematchVoteAction(rt, game, vote("besi")), { ok: true });
    assert.equal(game.gameState.roundOver, false, "the next round was dealt");
    assert.deepEqual(game.ladder, { friends: [] });
    assert.deepEqual(asked, []);
    assert.deepEqual(rankedInMatch(game).sort(), ["ana", "besi", "carl"], "the one who left is rated too");
  });

  test("is followed by a new one judged afresh: its friends are read again", async (t) => {
    const { rt } = useTable(t, { room: { status: "finished" }, friends: async () => FRIENDS });
    const game = between({ matchOver: true, rematchVotes: new Set(["ana", "besi"]) });
    assert.deepEqual(await rematchVoteAction(rt, game, vote("carl")), { ok: true });
    assert.equal(game.matchOver, false);
    assert.deepEqual(game.ladder, { friends: FRIENDS });
  });

  test("is followed by one that does not count when somebody joined the room by code", async (t) => {
    const { rt } = useTable(t, { room: { status: "finished", joinedByCode: true } });
    const game = between({ matchOver: true, rematchVotes: new Set(["ana", "besi"]) });
    assert.deepEqual(await rematchVoteAction(rt, game, vote("carl")), { ok: true });
    assert.equal(game.matchOver, false);
    assert.equal(game.ladder, null);
    assert.deepEqual(rankedInMatch(game), []);
  });

  test("is followed by one that does not count when a bot holds a seat of it", async (t) => {
    const { rt } = useTable(t, { room: { status: "finished" } });
    const game = between({ matchOver: true, rematchVotes: new Set(["ana"]) });
    await vacateSeat(rt, ROOM, "carl");
    assert.deepEqual(await rematchVoteAction(rt, game, vote("besi")), { ok: true });
    assert.equal(game.matchOver, false);
    assert.equal(game.ladder, null);
  });
});

describe("what the room is told", () => {
  const people = (ids: string[]) => ids.map((userId, seatIndex) => ({ userId, seatIndex, user: { username: userId } }));
  const room = (over: Partial<Room> = {}) =>
    ({ id: ROOM, code: "AAAAAA", hostUserId: "ana", status: "waiting", gameMode: "free_for_all", maxPlayers: 3, visibility: "public", autoStart: true, joinedByCode: false, ...over }) as Room;
  const lobby = async (t: TestContext, over: Partial<Room>, ids: string[], pairs: () => Promise<Pairs> = async () => []) => {
    t.mock.method(roomStore, "getRoomSeatHolds", async () => []);
    t.mock.method(friendStore, "pairsAmong", pairs);
    return (await roomStatePayload(NOBODY_ASKED, room(over), people(ids))).rankedFor;
  };

  test("a lobby counts for everyone while a stranger can still sit, and full for those with one to play", async (t) => {
    assert.deepEqual(await lobby(t, {}, ["ana"]), ["ana"]);
    assert.deepEqual(await lobby(t, {}, ["ana", "carl"], async () => FRIENDS), ["ana", "carl"]);
    assert.deepEqual(await lobby(t, { maxPlayers: 2 }, ["ana", "carl"], async () => FRIENDS), []);
    assert.deepEqual(await lobby(t, {}, ["ana", "besi", "carl"], async () => FRIENDS), ["ana", "besi", "carl"]);
    for (const over of [{ autoStart: false }, { joinedByCode: true }, { gameMode: "teams" as const }])
      assert.deepEqual(await lobby(t, over, ["ana", "besi"]), [], JSON.stringify(over));
  });

  test("a lobby whose friendships cannot be read promises nothing", async (t) => {
    const logged = t.mock.method(logger, "error", () => {});
    assert.deepEqual(await lobby(t, { maxPlayers: 2 }, ["ana", "besi"], async () => { throw new Error("db down"); }), []);
    assert.equal(logged.mock.callCount(), 1);
  });

  test("a match dealt answers on its own terms, and a room past its lobby says nothing without one", async (t) => {
    t.mock.method(friendStore, "pairsAmong", async () => FRIENDS);
    const game = onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "carl" }, ladder: { friends: [] } });
    const running = room({ status: "in_progress" });
    assert.deepEqual((await roomStatePayload(NOBODY_ASKED, running, people(["ana", "carl"]), game)).rankedFor, ["ana", "carl"]);
    assert.equal((await roomStatePayload(NOBODY_ASKED, running, people(["ana", "carl"]))).rankedFor, undefined);
  });
});
