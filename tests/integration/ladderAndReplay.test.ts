// tests/integration/ladderAndReplay.test.ts — what the game-over path writes
// for the ranked ladder and for match replay.
//
// Both are written by the round's results commit (`roundResults.ts`), both go to tables that
// were added after the app shipped, and neither had ever executed before this
// suite existed: the unit tests cover the arithmetic, and nothing covered the
// SQL. The two properties that actually matter here are things a unit test
// structurally cannot reach — that a replay never contains a hand, and that a
// bot seat never reaches the ladder.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { eventually, connectAs, waitFor, register } from "../helpers/client.ts";
import { whileUserLocked } from "../helpers/userLock.ts";
import { playRoundOut } from "../helpers/gameDriver.ts";
import { makeClients, setUpRoom, startGame } from "../helpers/table.ts";
import { befriend } from "../helpers/friends.ts";
import { START_RATING, seasonKey } from "../../lib/game/rating.ts";
import { isReadableReplay, type ReplayDto, type ReplaySeat } from "../../lib/game/replay.ts";
import type { StoredMoveLog } from "../../shared/persistedEnvelope.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import { pool } from "../../server/store/db.ts";
import { listReplaysForUser } from "../../server/game/replays.ts";
import { recordRound } from "../helpers/recordRound.ts";
import type { GameResult } from "../../lib/achievements.ts";

// Same convention as the other integration suites: an exchange phase left to
// the AFK path must not stall the run.
process.env.MURLAN_AFK_TIMEOUT_MS = "300";
process.env.MURLAN_DISCONNECT_GRACE_MS = "500";

// room or user. Sequentially these seven cost 126s, the longest file in the
describe("ladder and replay writes", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer();
  });

  after(async () => {
    await server.stop();
  });

  /** Two humans plus a bot, played to the end of one round. */
  async function playOneRound(prefix: string) {
    const alice = await connectAs(server, `${prefix}_alice`);
    const bob = await connectAs(server, `${prefix}_bob`);

    const created = waitFor(alice.socket, "room:state");
    alice.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 3 });
    const room = await created;

    const joined = waitFor(bob.socket, "room:state");
    bob.socket.emit("room:join", { code: room.code });
    await joined;

    const over = (await playRoundOut([alice.socket, bob.socket], () => {
      alice.socket.emit("room:start", { fillWithBots: true, botPersonality: "luan" });
    })) as RoundOverPayload;

    return { alice, bob, room, over };
  }

  // Each of these plays its own round under its own `playOneRound` prefix, so
  // its own accounts and its own room, and every registry the server keeps is
  // keyed by room or user. Sequentially the file cost 126s — the longest in
  // the suite by an order of magnitude, and so the floor for `npm test`, which
  // runs files concurrently but never the tests inside one.
  describe("what a finished round writes", { concurrency: true }, () => {
    test("a finished hand is stored as a replay, and the replay holds no hand", async () => {
      const { alice, bob } = await playOneRound("rep");
      try {
        const row = await eventually(async () => {
          const res = await server.query(
            "SELECT seats, moves, opening, finishing_order, game_mode FROM round_replays WHERE seats @> $1::jsonb",
            [JSON.stringify([{ userId: alice.user.id }])]
          );
          return res[0] ?? null;
        });

        const seats = row.seats as ReplaySeat[];
        const { hands, moves } = row.moves as StoredMoveLog;

        assert.equal(row.game_mode, "free_for_all");
        assert.equal(seats.length, 3, "every seat is recorded, bot included");
        assert.ok(moves.length > 0, "a played round produces moves");
        assert.deepEqual(row.opening, { seq: 0, kind: "deal" }, "the round, not a move, records what its first move followed");

        // The whole privacy premise of the feature: a replay records what was
        // played, never what was held: hand sizes, then a seat and its cards per move.
        assert.deepEqual(Object.keys(row.moves as object).sort(), ["hands", "moves"]);
        assert.equal(hands.length, 3);
        assert.ok(hands.every(Number.isInteger), "a hand is a size, never its cards");
        for (const [seat, ...cards] of moves) {
          assert.ok(seat in hands);
          assert.ok(cards.every((card) => typeof card === "string"));
        }

        // Only the humans can open it. A bot seat has no account to read it with,
        // and putting its synthetic id here would break the ownership filter.
        assert.deepEqual(seats.flatMap((s) => s.userId ?? []).sort(), [alice.user.id, bob.user.id].sort());
        assert.equal(seats.filter((s) => s.userId === null).length, 1, "the bot seat is userId null");

        assert.ok((row.finishing_order as string[]).length > 0);
      } finally {
        alice.socket.close();
        bob.socket.close();
      }
    });

    /** One round of a two-seat room, which the first of them then leaves, and what it left the two of them on the ladder and in their history. */
    async function playTwo(prefix: string, openedBy: "room:create" | "room:quickmatch", { friends = false } = {}) {
      const clients = await makeClients(server, [`${prefix}_alice`, `${prefix}_bob`]);
      const ids = clients.map((c) => c.user.id);
      try {
        if (friends) await befriend(server, clients[0]!, clients[1]!);
        await setUpRoom(clients, 2, "free_for_all", openedBy);
        const over = (await playRoundOut(clients.map((c) => c.socket), () => {
          clients[0]!.socket.emit("room:start");
        })) as RoundOverPayload;
        const midMatch = await server.query("SELECT 1 FROM user_ratings WHERE user_id = ANY($1)", [ids]);
        assert.deepEqual(midMatch, [], "a round of a match still going moves nobody");
        const ended = waitFor(clients[1]!.socket, "game:round_over");
        clients[0]!.socket.emit("room:leave");
        const end = (await ended) as RoundOverPayload;
        const history = await eventually(async () => {
          const res = await server.query<{ rating_delta: number | null }>(
            "SELECT rating_delta FROM round_history WHERE user_id = ANY($1)",
            [ids]
          );
          return res.length === 2 ? res : null;
        });
        const ratings = await server.query<{ user_id: string; rating: number; rounds: number; season: string }>(
          "SELECT user_id, rating, rounds, season FROM user_ratings WHERE user_id = ANY($1)",
          [ids]
        );
        const played = await server.query("SELECT 1 FROM user_stats WHERE user_id = ANY($1) AND rounds_played = 1", [ids]);
        return { over, end, ids, ratings, deltas: history.map((h) => h.rating_delta), played: played.length };
      } finally {
        for (const c of clients) c.socket.close();
      }
    }

    async function movesNothing(...round: Parameters<typeof playTwo>) {
      const { over, end, ratings, deltas, played } = await playTwo(...round);
      assert.deepEqual(ratings, []);
      assert.deepEqual([end.matchOver, end.ratingDeltas, end.ratingsAfter], [true, {}, {}]);
      assert.equal(over.recorded, true);
      assert.deepEqual(deltas, [null, null]);
      assert.equal(played, 2);
    }

    test("a room somebody opened moves no rating, and keeps its history and statistics", () =>
      movesNothing("host", "room:create"));

    // In turn: two at once ask for the same table, and matchmaking seats one's player at the other's.
    describe("a quick match", { concurrency: false }, () => {
      test("between strangers moves both when it ends, the one who left down by what the other gains", async () => {
        const { end, ids, ratings, played } = await playTwo("lad", "room:quickmatch");
        assert.equal(ratings.length, 2);
        assert.ok(end.ratingDeltas[ids[0]!]! < 0);
        for (const row of ratings) {
          assert.equal(row.season, seasonKey(new Date()), "the row lands in the month it was played");
          assert.equal(row.rounds, 1);
          assert.notEqual(row.rating, START_RATING, "a finished match must actually move the rating");
          assert.deepEqual(
            end.ratingsAfter[row.user_id],
            { rating: row.rating, rounds: row.rounds },
            "game:over announces the standing the ladder then writes"
          );
        }
        // Both accounts are new, so they share a K, under which lib/game/rating.ts conserves exactly.
        assert.equal(ratings.reduce((sum, r) => sum + r.rating - START_RATING, 0), 0);
        assert.equal(played, 2);
      });

      test("two friends met in moves no rating, and keeps its history and statistics", () =>
        movesNothing("pals", "room:quickmatch", { friends: true }));

      // The cheapest exploit there once was: watch your hand, and when it is clearly lost, close the tab.
      test("somebody drops out of before a point is scored is nobody's win, and still costs them", async () => {
        const [quitter, survivor] = await makeClients(server, ["quit_qara", "quit_sten"]);
        try {
          const both = [quitter.user.id, survivor.user.id];
          await server.query("INSERT INTO user_stats (user_id, current_streak, best_streak) SELECT unnest($1::uuid[]), 3, 3", [both]);
          await setUpRoom([quitter, survivor], 2, "free_for_all", "room:quickmatch");
          await startGame([quitter, survivor]);
          const over = waitFor(survivor.socket, "game:round_over");
          quitter.socket.disconnect();
          const { voided, matchOver, matchWinnerIds } = await over;
          assert.deepEqual({ voided, matchOver, matchWinnerIds }, { voided: false, matchOver: true, matchWinnerIds: [] });

          const ratings = await eventually(async () => {
            const rows = await server.query<{ user_id: string; rating: number }>(
              "SELECT user_id, rating FROM user_ratings WHERE user_id = ANY($1)",
              [[quitter.user.id, survivor.user.id]]
            );
            return rows.length === 2 ? new Map(rows.map((r) => [r.user_id, r.rating])) : null;
          });
          assert.ok(ratings.get(quitter.user.id)! < START_RATING && ratings.get(survivor.user.id)! > START_RATING);
          const medals = await server.query("SELECT 1 FROM user_achievements WHERE user_id = ANY($1)", [[quitter.user.id, survivor.user.id]]);
          assert.deepEqual(medals, [], "a round nobody played out earns no medal");
          const stats = await server.query("SELECT rounds_won, matches_won, current_streak FROM user_stats WHERE user_id = ANY($1) ORDER BY current_streak", [both]);
          const history = await server.query("SELECT points FROM round_history WHERE user_id = ANY($1)", [both]);
          assert.deepEqual(history, [{ points: 0 }, { points: 0 }], "history shows points the table never gave");
          assert.deepEqual(
            stats,
            [{ rounds_won: 0, matches_won: 0, current_streak: 0 }, { rounds_won: 0, matches_won: 0, current_streak: 3 }],
            "nor a win; the streak of whoever stayed stands"
          );
        } finally {
          for (const c of [quitter, survivor]) c.socket.close();
        }
      });
    });

    test("a player can read their own replay back, and cannot read a stranger's", async () => {
      const { alice, bob } = await playOneRound("own");
      const stranger = await connectAs(server, "own_stranger");
      try {
        await eventually(async () => {
          const res = await server.query(
            "SELECT id FROM round_replays WHERE seats @> $1::jsonb",
            [JSON.stringify([{ userId: alice.user.id }])]
          );
          return res[0] ?? null;
        });

        const list = await fetch(`${server.url}/api/replays`, { headers: { cookie: alice.cookie } });
        assert.equal(list.status, 200);
        const summaries = await list.json();
        assert.equal(summaries.length, 1);
        assert.equal(summaries[0].playerCount, 3);
        assert.ok(summaries[0].moveCount > 0);

        // The list is a projection now, so the summary has to still carry
        // exactly ReplaySummary — no column dropped, and none of the ones it
        // deliberately leaves in the database (moves, finishingOrder)
        // handed out with it.
        assert.deepEqual(Object.keys(summaries[0]).sort(), [
          "finishedAt",
          "gameMode",
          "id",
          "moveCount",
          "playerCount",
          "seats",
        ]);
        const stored = await server.query(
          "SELECT moves FROM round_replays WHERE id = $1",
          [summaries[0].id]
        );
        assert.equal(
          summaries[0].moveCount,
          (stored[0].moves as StoredMoveLog).moves.length,
          "the counted length must be the stored length"
        );

        const id = summaries[0].id;
        const mine = await fetch(`${server.url}/api/replays/${id}`, { headers: { cookie: alice.cookie } });
        assert.equal(mine.status, 200);
        const read = (await mine.json()) as ReplayDto;
        assert.ok(isReadableReplay(read));
        assert.equal(read.moves.length, summaries[0].moveCount);

        const theirs = await fetch(`${server.url}/api/replays/${id}`, {
          headers: { cookie: stranger.cookie },
        });
        assert.equal(theirs.status, 404, "a replay of a table you did not sit at does not exist to you");
        assert.equal(((await theirs.json()) as { code: string }).code, "REPLAY_NOT_FOUND");
      } finally {
        alice.socket.close();
        bob.socket.close();
        stranger.socket.close();
      }
    });

    // Every other table naming a user cascades on delete. round_replays cannot —
    // a replay belongs to up to four players, so it carries their ids and display
    // names inside jsonb. Without this, deleting your account left your username
    // sitting in other people's replays.
    test("deleting an account erases that player from replays others keep", async () => {
      const { alice, bob } = await playOneRound("del");
      try {
        const before = await eventually(async () => {
          const res = await server.query(
            "SELECT id, seats FROM round_replays WHERE seats @> $1::jsonb",
            [JSON.stringify([{ userId: alice.user.id }])]
          );
          return res[0] ?? null;
        });
        assert.ok(
          (before.seats as ReplaySeat[]).some((s) => s.userId === alice.user.id),
          "the seat starts out naming Alice"
        );

        const res = await fetch(`${server.url}/api/users/me`, {
          method: "DELETE",
          headers: { cookie: alice.cookie },
        });
        assert.equal(res.status, 200, await res.text());

        const after = await server.query(
          "SELECT seats FROM round_replays WHERE id = $1",
          [before.id]
        );
        assert.equal(after.length, 1, "Bob keeps the replay he played in");

        const seats = after[0].seats as ReplaySeat[];
        const ids = seats.map((s) => s.userId);
        assert.ok(!ids.includes(alice.user.id), "her id is out of the ownership filter");
        assert.ok(ids.includes(bob.user.id), "his is not");

        const hers = seats.find((s) => s.name === "");
        assert.ok(hers, "her seat is blanked rather than removed, so the round still has four");
        assert.equal(hers.userId, null);
        assert.equal(seats.length, 3, "the seat count is untouched");
        assert.ok(
          !JSON.stringify(seats).includes(alice.user.username),
          "her username is gone from the row entirely"
        );
      } finally {
        alice.socket.close();
        bob.socket.close();
      }
    });
  });

  // Kept out of the group above: this one replaces `query` on the app's own
  // pool to read the SQL back, then counts how many captured statements name
  // the moves column. A round finishing in a parallel test writes one through
  // that same pool, and would be counted as a second.
  test("the list counts the moves in Postgres and leaves them there", async () => {
    const { alice, bob } = await playOneRound("proj");
    try {
      await eventually(async () => {
        const res = await server.query(
          "SELECT id FROM round_replays WHERE seats @> $1::jsonb",
          [JSON.stringify([{ userId: alice.user.id }])]
        );
        return res[0] ?? null;
      });

      // The listing must not pull the `moves` jsonb — ~9 KB per row, twenty
      // rows — to report its length. The response shape cannot show that, so
      // the SQL itself is what is read, off the app's own pool.
      const seen: string[] = [];
      const realQuery = pool().query.bind(pool());
      (pool() as { query: unknown }).query = (...args: unknown[]) => {
        const first = args[0];
        seen.push(typeof first === "string" ? first : String((first as { text?: string })?.text));
        return (realQuery as (...a: unknown[]) => unknown)(...args);
      };
      let summaries;
      try {
        summaries = await listReplaysForUser(alice.user.id);
      } finally {
        (pool() as { query: unknown }).query = realQuery;
      }

      const captured = seen.join("\n");
      assert.match(captured, /jsonb_array_length\("moves"->'moves'\)/, "the count must be Postgres' job");
      assert.equal(
        captured.split('"moves"').length - 1,
        1,
        `the move log is named twice, so one of those is a fetch:\n${captured}`
      );
      assert.ok(summaries[0].moveCount > 0);

      // And the predicate the list filters on has to reach the index.
      // enable_seqscan is off because the planner is right to scan a table
      // this small — the question here is whether it *could* use the index,
      // which a btree on a containment predicate never can.
      const plan = await server.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL enable_seqscan = off`);
        const explained = await tx.execute<{ "QUERY PLAN": string }>(
          sql`EXPLAIN SELECT id FROM round_replays WHERE seats @> ${JSON.stringify([{ userId: alice.user.id }])}::jsonb`
        );
        return explained.rows.map((r) => r["QUERY PLAN"]).join("\n");
      });
      assert.match(plan, /round_replays_seats_idx/, `planned a scan instead:\n${plan}`);
    } finally {
      alice.socket.close();
      bob.socket.close();
    }
  });

  test("two rated hands for one pair wait on the row lock, and both deltas land", async () => {
    const { user: ann } = await register(server, "ladder_race_ann");
    const { user: ben } = await register(server, "ladder_race_ben");
    const now = new Date();
    const seat = (userId: string, placement: number): GameResult => ({
      userId, placement, playerCount: 2, playedBomb: false, playedJoker: false, matchWon: false, opponentsFinished: 0,
    });
    const hand = async (winner: string, loser: string) => {
      const commit = await recordRound([seat(winner, 1), seat(loser, 2)], "free_for_all", now);
      return commit.kind === "committed" ? commit.ratings.ratingDeltas : {};
    };

    const committed = await whileUserLocked([ann.id, ben.id], () => [hand(ann.id, ben.id), hand(ben.id, ann.id)]);

    const rows = await server.query(
      "SELECT user_id, rating, rounds FROM user_ratings WHERE season = $1 AND user_id = ANY($2)",
      [seasonKey(now), [ann.id, ben.id]]
    );
    for (const id of [ann.id, ben.id]) {
      const row = rows.find((r) => r.user_id === id);
      assert.equal(row?.rounds, 2, "both hands are counted");
      const summed = committed.reduce((sum, deltas) => sum + (deltas[id] ?? 0), 0);
      assert.equal(row?.rating, START_RATING + summed, "neither round's delta was overwritten");
    }
  });
});
