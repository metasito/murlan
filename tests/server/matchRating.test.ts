// A match moves the ladder once, as it ends, whichever way it ends: what each ending hands the results commit.
import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { vacateSeat } from "../../server/game/gameTurn.ts";
import { expireVoteDeadline, rematchVoteAction } from "../../server/game/tableVotes.ts";
import { endMatchByAgreement, handleRoundOver } from "../../server/game/roundOver.ts";
import { activeGames, type OnlineGameState } from "../../server/game/gameRoom.ts";
import { clearAllTimersForUser, clearRoomTimers } from "../../server/game/gameTimers.ts";
import { startRound } from "../../lib/game/gameEngine.ts";
import type { PendingResult } from "../../shared/persistedEnvelope.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";

const ROOM = "match-rating-room";
const USERS = ["ana", "besi", "carl"];

afterEach(() => {
  for (const userId of USERS) clearAllTimersForUser(userId, ROOM);
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

const gone = (...left: [number, string][]) => new Map(left.map(([seat, userId]) => [seat, { userId, username: userId, away: null }]));

/** A three-seat table a round into a ranked match, and the entries its endings hand the commit. */
function table({ over = true, points = { ana: 10, besi: 4, carl: 2 }, left = [], people = USERS, ...rest }: Partial<OnlineGameState> & {
  over?: boolean;
  points?: Record<string, number>;
  left?: [number, string][];
  people?: string[];
} = {}) {
  const dealt = startRound(USERS.map((name) => ({ name, type: "human" as const })), "free_for_all");
  const players = dealt.players.map((p, i) => ({ ...p, hand: over ? p.hand.slice(0, i) : p.hand, finishPosition: over ? i + 1 : p.finishPosition }));
  const away = new Set(left.map(([seat]) => seat));
  const game = onlineTable({
    roomId: ROOM,
    maxPlayers: 3,
    roundsPlayed: 1,
    playerMap: Object.fromEntries(people.flatMap((id, seat) => (away.has(seat) ? [] : [[seat, id]]))),
    vacatedSeats: gone(...left),
    cumulativeScores: points,
    ladder: { friends: [] },
    gameState: { ...dealt, players, ...(over && { roundOver: true, finishingOrder: ["player_0", "player_1", "player_2"] }) },
    ...rest,
  });
  activeGames.set(ROOM, game);
  const entries: PendingResult[] = [];
  const { rt } = recordingRuntime({
    writers: {
      applyPendingResults: async (_roomId, held) => {
        const applied = held.pendingResults.splice(0);
        entries.push(...applied);
        return { applied: applied.map((entry) => ({ entry, ratings: null })), held: true };
      },
    },
  });
  return { rt, game, entries };
}

const placed = (entry: PendingResult | undefined) => entry?.standings?.map((s) => [s.userId, s.placement]);

describe("what a match hands the ladder", () => {
  test("nothing while it goes on", async () => {
    const { rt, game, entries } = table({ points: {} });
    await handleRoundOver(rt, ROOM, game);
    assert.equal(game.matchOver, false);
    assert.deepEqual([entries[0]!.ladder, entries[0]!.standings], [null, []]);
  });

  test("its final points once it is won, not the order of its last round", async () => {
    const { rt, game, entries } = table({ points: { ana: 1, besi: 4, carl: 20 }, matchTarget: 14 });
    await handleRoundOver(rt, ROOM, game);
    assert.equal(game.matchOver, true);
    assert.deepEqual(placed(entries[0]), [["ana", 3], ["besi", 2], ["carl", 1]]);
    assert.deepEqual(entries[0]!.ladder, { friends: [] });
  });

  test("its last place to whoever dropped out of it, though bots hold most seats by its end", async () => {
    const { rt, game, entries } = table({ points: { ana: 13 }, matchTarget: 14, left: [[1, "besi"], [2, "carl"]] });
    await handleRoundOver(rt, ROOM, game);
    assert.equal(game.matchOver, true);
    assert.deepEqual(placed(entries[0]), [["ana", 1], ["besi", 2], ["carl", 2]]);
    assert.deepEqual(entries[0]!.results, [], "the bot-majority round itself is not recorded");
  });

  test("the leaver alone behind the rest, when they leave between two rounds", async () => {
    const { rt, entries } = table();
    await vacateSeat(rt, ROOM, "ana", { left: true });
    assert.deepEqual(placed(entries[0]), [["besi", 1], ["carl", 2], ["ana", 3]]);
    assert.deepEqual(entries[0]!.ladder, { friends: [["besi", "carl"]] }, "those who stayed exchange nothing");
    assert.equal(entries[0]!.outcome.matchOver, true);
  });

  test("the leaver alone behind the rest, when they leave during a round", async () => {
    const { rt, entries } = table({ over: false });
    await vacateSeat(rt, ROOM, "ana", { left: true });
    assert.equal(placed(entries[0])!.find(([id]) => id === "ana")![1], 3);
    assert.deepEqual(entries[0]!.ladder, { friends: [["besi", "carl"]] });
  });

  test("the one who dropped out behind those who then agree to end it", async () => {
    const { rt, game, entries } = table({ over: false, left: [[2, "carl"]] });
    await endMatchByAgreement(rt, ROOM, game);
    assert.deepEqual(placed(entries[0]), [["ana", 1], ["besi", 2], ["carl", 3]]);
    assert.deepEqual(entries[0]!.ladder, { friends: [["ana", "besi"]] });
  });

  for (const over of [true, false]) {
    test(`those gone first behind the last to go, ${over ? "between two rounds" : "during one"}`, async () => {
      const { rt, game, entries } = table({ over, left: [[1, "besi"], [2, "carl"]] });
      await vacateSeat(rt, ROOM, "ana");
      assert.deepEqual([game.matchOver, entries[0]!.outcome.matchOver], [true, true], "a row that outlives the table is not resumed as a match in play");
      assert.deepEqual(placed(entries[0]), [["ana", 1], ["besi", 2], ["carl", 2]]);
    });
  }

  test("nothing between those who go together at the vote's deadline, behind whom is the one gone before", async () => {
    const { rt, entries } = table({ left: [[2, "carl"]] });
    await expireVoteDeadline(rt, ROOM);
    assert.equal(entries.length, 1);
    assert.deepEqual(placed(entries[0]), [["ana", 1], ["besi", 2], ["carl", 3]]);
    assert.deepEqual(entries[0]!.ladder, { friends: [["ana", "besi"]] });
  });

  test("its end alone, though the others ask for the next round while it commits", async () => {
    const { rt, game } = table();
    const leaving = vacateSeat(rt, ROOM, "ana", { left: true });
    for (const userId of ["besi", "carl"]) {
      const voted = await rematchVoteAction(rt, game, { id: userId, kind: "rematchVote", roomId: ROOM, userId, wants: true });
      assert.equal(voted.ok, false);
    }
    await leaving;
    assert.equal(game.matchOver, true);
  });

  test("nothing once it has been decided, whoever leaves the results", async () => {
    const { rt, entries } = table({ matchOver: true, left: [[1, "besi"], [2, "carl"]] });
    await vacateSeat(rt, ROOM, "ana", { left: true });
    assert.deepEqual(entries, []);
  });
});
