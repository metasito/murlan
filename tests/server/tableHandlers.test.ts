// What the table owner answers when a player acts: the dispatcher's refusals, a rejoin, a seat lost.
import { test, describe, afterEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { applyTableAction } from "../../server/game/tableHandlers.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import {
  clearRoomTimers,
  arm,
  pending,
  seatKey,
  clearAllTimersForUser,
  usersInLobbyGrace,
} from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { INSTANCE_TTL_MS } from "../../server/store/presence.ts";
import { payload } from "../../server/shared/payload.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import type { TableAction } from "../../server/game/tableActions.ts";
import type { TableRuntime } from "../../server/game/tableRuntime.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { card, midRound, seat } from "../support/game.ts";
import { scraped } from "../helpers/scrape.ts";
import { turns } from "../helpers/turns.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";

const ROOM = "table-handlers-room";

afterEach(() => {
  for (const userId of ["ana", "besi", "carl", "drita"]) clearAllTimersForUser(userId, ROOM);
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
  delete process.env.MURLAN_DISCONNECT_GRACE_MS;
  delete process.env.MURLAN_LOBBY_GRACE_MS;
});

const act = (action: Record<string, unknown>) => ({ id: "a1", roomId: ROOM, ...action }) as unknown as TableAction;

function round(over: Partial<GameState> = {}): GameState {
  return midRound({
    players: [
      seat(0, [card("5", "spades")], { name: "Ana" }),
      seat(1, [card("6", "spades")], { name: "Besi" }),
      seat(2, [card("7", "spades")], { name: "Carl" }),
    ],
    ...over,
  });
}

function live(over: Partial<OnlineGameState> = {}, gameState: GameState = round()) {
  const game = onlineTable({
    roomId: ROOM,
    maxPlayers: 3,
    playerMap: { 0: "ana", 1: "besi", 2: "carl" },
    gameState,
    ...over,
  });
  activeGames.set(ROOM, game);
  return game;
}

const between = () => round({ roundOver: true, finishingOrder: ["p0", "p1", "p2"] });

describe("an action for a room with no live game", () => {
  test("is refused, whatever the kind", async () => {
    const { rt, sent } = recordingRuntime();
    for (const kind of ["reaction", "phrase", "rejoin", "spectate", "unspectate", "seatLost", "resume", "vacate"]) {
      assert.deepEqual(
        await applyTableAction(rt, act({ kind, userId: "ana", emoji: "x" })),
        { ok: false, code: "NO_LIVE_GAME" },
        kind
      );
    }
    assert.deepEqual(sent, []);
  });
});

describe("a reaction", () => {
  test("reaches the room from the seat it was sent from, under that seat's name", async () => {
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "reaction", userId: "besi", emoji: "👍" })), { ok: true });
    assert.deepEqual(sent.map((e) => [e.to, e.event, e.payload]), [
      [{ room: ROOM }, "game:reaction", { emoji: "👍", fromSeat: 1, userId: "besi", username: "Besi" }],
    ]);
  });

  test("from an account with no seat is refused and sent to nobody", async () => {
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "reaction", userId: "stranger", emoji: "👍" })), {
      ok: false,
      code: "NOT_SEATED",
    });
    assert.deepEqual(sent, []);
  });
});

describe("a phrase", () => {
  test("reaches the room as its key, from the seat it was sent from, on an event of its own", async () => {
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "phrase", userId: "besi", phrase: "wellPlayed" })), { ok: true });
    assert.deepEqual(sent.map((e) => [e.to, e.event, e.payload]), [
      [{ room: ROOM }, "game:phrase", { phrase: "wellPlayed", fromSeat: 1, userId: "besi", username: "Besi" }],
    ]);
  });

  test("from a watcher or a stranger is refused and sent to nobody", async () => {
    const { rt, sent } = recordingRuntime();
    live({ spectators: new Set(["guest"]) });
    for (const userId of ["guest", "stranger"]) {
      assert.deepEqual(await applyTableAction(rt, act({ kind: "phrase", userId, phrase: "wellPlayed" })), { ok: false, code: "NOT_SEATED" }, userId);
    }
    assert.deepEqual(sent, []);
  });
});

describe("watching a table", () => {
  test("a stranger is let in and handed the table's state, and its players are told how many watch", async () => {
    const { rt, sent } = recordingRuntime();
    const game = live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "spectate", userId: "guest" })), { ok: true });
    assert.deepEqual([...game.spectators], ["guest"]);
    const to = (userId: string) => sent.filter((e) => "user" in e.to && e.to.user === userId);
    assert.deepEqual(to("guest").map((e) => e.event), ["game:state", "game:match_state", "game:end_match_vote_state"]);
    const players = Object.values(game.playerMap);
    for (const userId of players) assert.deepEqual(to(userId).map((e) => [e.event, (e.payload as { watchers?: number }).watchers]), [["game:state", 1]]);
    assert.equal(sent.length, 3 + players.length);
  });

  test("is let in at a match's result, which the next match follows", async () => {
    const { rt } = recordingRuntime();
    const game = live({ matchOver: true }, between());
    assert.deepEqual(await applyTableAction(rt, act({ kind: "spectate", userId: "guest" })), { ok: true });
    assert.deepEqual([...game.spectators], ["guest"]);
  });

  test("is refused once a vote has ended the match, which has no next one", async () => {
    const { rt, sent } = recordingRuntime();
    const game = live({ matchOver: true, endedByVote: true }, between());
    assert.deepEqual(await applyTableAction(rt, act({ kind: "spectate", userId: "guest" })), {
      ok: false,
      code: "GAME_NOT_FOUND",
    });
    assert.equal(game.spectators.size, 0);
    assert.deepEqual(sent, []);
  });

  test("is refused for a player already seated, who stays out of the spectators", async () => {
    const { rt, sent } = recordingRuntime();
    const game = live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "spectate", userId: "ana" })), {
      ok: false,
      code: "ALREADY_IN_ROOM",
    });
    assert.equal(game.spectators.size, 0);
    assert.deepEqual(sent, []);
  });

  test("eight may watch: one of them may ask again, and a ninth waits for a place", async () => {
    const { rt } = recordingRuntime();
    const game = live({ spectators: new Set(Array.from({ length: 7 }, (_, i) => `guest${i}`)) });
    const watch = (userId: string) => applyTableAction(rt, act({ kind: "spectate", userId }));
    assert.deepEqual(await watch("guest7"), { ok: true });
    assert.deepEqual(await watch("ninth"), { ok: false, code: "SPECTATORS_FULL" });
    assert.deepEqual(await watch("guest0"), { ok: true });
    assert.equal(game.spectators.size, 8);
    await applyTableAction(rt, act({ kind: "unspectate", userId: "guest0" }));
    assert.deepEqual(await watch("ninth"), { ok: true });
  });

  test("stopping removes the viewer and keeps the others", async () => {
    const { rt } = recordingRuntime();
    const game = live({ spectators: new Set(["guest", "other"]) });
    assert.deepEqual(await applyTableAction(rt, act({ kind: "unspectate", userId: "guest" })), { ok: true });
    assert.deepEqual([...game.spectators], ["other"]);
  });
});

describe("asking whether a seat is held", () => {
  test("starts the turn clock of a table that has none, and answers for that account alone", async () => {
    const { rt } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "seatHeld", userId: "drita" })), { ok: false, code: "NOT_SEATED" });
    assert.equal(pending("afk", seatKey(ROOM, "ana")), true);
    assert.deepEqual(await applyTableAction(rt, act({ kind: "seatHeld", userId: "besi" })), { ok: true });
  });
});

describe("a rejoin", () => {
  const upserts = (t: TestContext) => t.mock.method(roomStore, "upsertRoomPlayer", async () => {});

  test("by a seated player re-records the seat, clears both graces and tells the room they are back", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    useMemoryTableStores(t);
    const upsert = upserts(t);
    const { rt, sent } = recordingRuntime();
    live();
    arm("disconnect", seatKey(ROOM, "besi"), 60_000, () => {});
    arm("lobbyGrace", seatKey(ROOM, "besi"), 20_000, () => {});
    activeGames.get(ROOM)!.timedOut.add("besi");

    assert.deepEqual(await applyTableAction(rt, act({ kind: "rejoin", userId: "besi" })), { ok: true });
    assert.equal(activeGames.get(ROOM)!.timedOut.has("besi"), false, "back at the table, their next timeout is news again");

    assert.deepEqual(upsert.mock.calls.map((c) => c.arguments), [[ROOM, "besi", 1]]);
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false);
    assert.deepEqual(usersInLobbyGrace(ROOM), []);
    const back = sent.find((e) => e.event === "game:player_reconnected");
    assert.deepEqual(back?.payload, {
      userId: "besi",
      username: "Besi",
      seatIndex: 1,
      ...payload("PLAYER_RECONNECTED", { username: "Besi" }),
    });
    assert.ok(
      !sent.some((e) => e.event === "game:end_match_vote_state" && "room" in e.to),
      "a seat that was never vacated has no tally to correct for the room"
    );
  });

  test("by a player whose seat went to a bot takes it back and publishes a table with no vacancy left to vote on", async (t) => {
    useMemoryTableStores(t);
    const upsert = upserts(t);
    const { rt, sent } = recordingRuntime();
    const game = live({
      playerMap: { 0: "ana", 2: "carl" },
      vacatedSeats: new Map([[1, { userId: "besi", username: "Besi", away: { rounds: 0, moves: 0 } }]]),
      releasedSeats: new Set(["besi"]),
      endMatchVotes: new Set(["ana"]),
    });

    assert.deepEqual(await applyTableAction(rt, act({ kind: "rejoin", userId: "besi" })), { ok: true });

    assert.equal(game.playerMap[1], "besi");
    assert.deepEqual(upsert.mock.calls.map((c) => c.arguments), [[ROOM, "besi", 1]]);
    const states = sent.filter((e) => e.event === "game:state").map((e) => (e.to as { user: string }).user);
    assert.ok(["ana", "besi", "carl"].every((u) => states.includes(u)), `state reached ${states}`);
    assert.equal(game.endMatchVotes.size, 0);
    assert.ok(
      sent.every((e) => e.event !== "game:state" || !(e.payload as { players: { vacated: boolean }[] }).players.some((p) => p.vacated)),
      "a client was left offering the vote"
    );
    assert.ok(!sent.some((e) => e.event === "game:end_match_vote_state" && "room" in e.to), "a tally nobody can act on went to the room");
  });

  test("still succeeds when re-recording the seat fails", async (t) => {
    useMemoryTableStores(t);
    t.mock.method(roomStore, "upsertRoomPlayer", async () => {
      throw new Error("db down");
    });
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "rejoin", userId: "ana" })), { ok: true });
    assert.ok(sent.some((e) => e.event === "game:player_reconnected"));
  });

  test("tells the room of a return, and not of a player who never left", async (t) => {
    t.after(installClock(fakeClock()));
    useMemoryTableStores(t);
    const announced = async (before: (rt: TableRuntime) => unknown, seated?: boolean, game: Parameters<typeof live>[0] = {}) => {
      const { rt, sent } = recordingRuntime();
      live(game);
      await before(rt);
      await applyTableAction(rt, act({ kind: "rejoin", userId: "besi", seated }));
      assert.ok(sent.some((e) => e.event === "game:state"), "the asker still gets the table");
      return sent.filter((e) => e.event === "game:player_reconnected").length;
    };
    const drop = (rt: TableRuntime) => applyTableAction(rt, act({ kind: "seatLost", userId: "besi" }));
    const vacated = { vacatedSeats: new Map([[1, { userId: "besi", username: "Besi", away: { rounds: 0, moves: 0 } }]]) };

    assert.equal(await announced(() => {}, true), 0, "a client catching up on its own seated socket");
    assert.equal(await announced(drop, true), 1, "the room was told they were gone");
    assert.equal(await announced(() => {}, false), 1, "a new socket, whose grace another instance may hold");
    assert.equal(await announced(() => {}), 1, "an instance that does not say");
    assert.equal(await announced(() => {}, true, { playerMap: { 0: "ana" }, ...vacated }), 1, "a seat taken back");
  });

  test("by an account that left and kept no seat to reclaim is told the seat was released", async () => {
    const { rt, sent } = recordingRuntime();
    live({ releasedSeats: new Set(["drita"]) });
    assert.deepEqual(await applyTableAction(rt, act({ kind: "rejoin", userId: "drita" })), {
      ok: false,
      code: "SEAT_RELEASED",
    });
    assert.deepEqual(sent, []);
  });

  test("by a stranger is unauthorized, and takes no seat in the room", async (t) => {
    const { seats } = useMemoryTableStores(t);
    const { rt } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "rejoin", userId: "drita" })), {
      ok: false,
      code: "UNAUTHORIZED",
    });
    assert.equal(seats.has(ROOM), false);
  });
});

describe("a seat lost", () => {
  const gone = (userId: string) => act({ kind: "seatLost", userId });
  const disconnects = (sent: ReturnType<typeof recordingRuntime>["sent"]) =>
    sent.filter((e) => e.event === "game:player_disconnected");

  test("mid-round tells the room how long the seat is held, rounded to whole seconds", async (t) => {
    t.after(installClock(fakeClock()));
    process.env.MURLAN_DISCONNECT_GRACE_MS = "1500";
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
    assert.deepEqual(
      disconnects(sent).map((e) => [e.to, e.payload]),
      [
        [
          { room: ROOM },
          {
            userId: "besi",
            username: "Besi",
            seatIndex: 1,
            ...payload("PLAYER_DISCONNECTED_GRACE", { username: "Besi", seconds: 2 }),
          },
        ],
      ]
    );
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
  });

  test("mid-round keeps the turn moving: a vacant seat's turn is armed while the grace runs", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent } = recordingRuntime();
    live({}, round({ currentTurnIndex: 1 }));
    await applyTableAction(rt, gone("besi"));
    assert.ok(sent.some((e) => e.event === "game:turn_deadline"));
  });

  test("mid-round holds the seat under the grace for a player online but not at this table", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent, cluster } = recordingRuntime();
    cluster.online.add("besi");
    live();
    await applyTableAction(rt, gone("besi"));
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
    assert.equal(disconnects(sent).length, 1);
  });

  test("mid-round, lost again while its grace already runs, tells the room nothing more", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent } = recordingRuntime();
    live();
    await applyTableAction(rt, gone("besi"));
    assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
    assert.equal(disconnects(sent).length, 1, "a seat whose grace a restore armed was announced again by the loss that followed");
  });

  test("mid-round is a no-op for a player back at this table", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent, cluster } = recordingRuntime();
    cluster.atTable.set("besi", new Set([ROOM]));
    live();
    assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
    assert.deepEqual(sent, []);
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false);
  });

  describe("after a rejoin on a newer socket", () => {
    function useTable(t: TestContext) {
      t.after(installClock(fakeClock()));
      useMemoryTableStores(t);
      t.mock.method(roomStore, "upsertRoomPlayer", async () => {});
      live();
      return recordingRuntime();
    }

    const s1 = { connectedAt: 1_000 };
    const s2 = { connectedAt: 2_000 };
    const s3 = { connectedAt: 3_000 };

    async function rejoinOn(harness: ReturnType<typeof recordingRuntime>, socket: typeof s2) {
      await applyTableAction(harness.rt, act({ kind: "rejoin", userId: "besi", ...socket }));
      harness.sent.length = 0;
    }

    test("the older socket's drop, landing before the new one is at the table, announces nothing", async (t) => {
      const harness = useTable(t);
      await rejoinOn(harness, s1);
      await rejoinOn(harness, s2);
      const { rt, sent } = harness;
      assert.deepEqual(await applyTableAction(rt, act({ kind: "seatLost", userId: "besi", ...s1 })), { ok: true });
      assert.deepEqual(sent, []);
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false);
    });

    test("the drop of the socket they rejoined with holds the seat under the grace", async (t) => {
      const harness = useTable(t);
      await rejoinOn(harness, s2);
      const { rt, sent } = harness;
      await applyTableAction(rt, act({ kind: "seatLost", userId: "besi", ...s2 }));
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
      assert.equal(disconnects(sent).length, 1);
    });

    test("the drop of a newer socket that never rejoined holds the seat under the grace", async (t) => {
      const harness = useTable(t);
      await rejoinOn(harness, s2);
      const { rt, sent } = harness;
      await applyTableAction(rt, act({ kind: "seatLost", userId: "besi", ...s3 }));
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
      assert.equal(disconnects(sent).length, 1);
    });
  });

  test("mid-round holds the seat under the grace for a player at this table only through a peer not confirmed up", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, cluster } = recordingRuntime();
    cluster.online.add("besi");
    cluster.atTable.set("besi", new Set([ROOM]));
    cluster.unconfirmed.add("besi");
    live();
    await applyTableAction(rt, gone("besi"));
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
  });

  test("mid-round a socket in another room is not back", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, cluster } = recordingRuntime();
    cluster.online.add("besi");
    cluster.atTable.set("besi", new Set(["elsewhere"]));
    live();
    await applyTableAction(rt, gone("besi"));
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true);
  });

  test("an account with no seat is refused", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, gone("drita")), { ok: false, code: "NOT_SEATED" });
    assert.deepEqual(sent, []);
  });

  test("between rounds holds the seat under the lobby grace and announces nothing", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent, cluster } = recordingRuntime();
    cluster.online.add("besi");
    live({}, between());
    assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
    assert.deepEqual(usersInLobbyGrace(ROOM), ["besi"]);
    assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false);
    assert.deepEqual(disconnects(sent), []);
  });

  test("between rounds is a no-op for a player back at this table, even if offline elsewhere", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, cluster } = recordingRuntime();
    cluster.atTable.set("besi", new Set([ROOM]));
    live({}, between());
    assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
    assert.deepEqual(usersInLobbyGrace(ROOM), []);
  });

  describe("when the grace runs out", () => {
    function useGrace(
      t: TestContext,
      over: { where?: "away" | "lobby" | "table" | "unconfirmed"; release?: () => Promise<unknown> } = {}
    ) {
      const clock = fakeClock();
      t.after(installClock(clock));
      useMemoryTableStores(t, {
        rooms: [[ROOM, { code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 3, status: "in_progress", hostUserId: "ana" }]],
      });
      const release = t.mock.method(roomStore, "releaseSeat", over.release ?? (async () => null));
      return { clock, release, where: over.where ?? "away", harness: recordingRuntime(), game: live() };
    }

    async function expire({ clock, release, where, harness, game }: ReturnType<typeof useGrace>) {
      await applyTableAction(harness.rt, gone("besi"));
      if (where === "lobby") harness.cluster.online.add("besi");
      if (where === "table" || where === "unconfirmed") harness.cluster.atTable.set("besi", new Set([ROOM]));
      if (where === "unconfirmed") harness.cluster.unconfirmed.add("besi");
      harness.sent.length = 0;
      clock.advance(60_000);
      await turns();
      return { ...harness, game, release };
    }

    test("a player still away loses the seat to a bot and the room is told", async (t) => {
      const expired = await scraped("graces_expired_total", { grace: "disconnect" });
      const takeovers = await scraped("seat_bot_takeovers_total");
      const { game, release, sent } = await expire(useGrace(t));
      assert.equal((await scraped("graces_expired_total", { grace: "disconnect" })) - expired, 1);
      assert.equal((await scraped("seat_bot_takeovers_total")) - takeovers, 1);
      assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
      assert.equal(game.gameState.players[1]?.type, "bot");
      assert.deepEqual(release.mock.calls.map((c) => c.arguments), [[ROOM, "besi"]]);
      assert.ok(sent.some((e) => e.event === "game:seat_bot_takeover"));
    });

    test("the seat is still handed over when releasing its row fails", async (t) => {
      const { game } = await expire(useGrace(t, {
        release: async () => {
          throw new Error("db down");
        },
      }));
      assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
    });

    test("a player online at the lobby, not at the table, loses the seat to a bot and the room is told", async (t) => {
      const { game, sent } = await expire(useGrace(t, { where: "lobby" }));
      assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
      assert.equal(game.gameState.players[1]?.type, "bot");
      assert.ok(sent.some((e) => e.event === "game:seat_bot_takeover"));
    });

    test("a player back at this table keeps it", async (t) => {
      const expired = await scraped("graces_expired_total");
      const { game, release, sent } = await expire(useGrace(t, { where: "table" }));
      assert.equal((await scraped("graces_expired_total")) - expired, 0, "a grace that found the player back counted as expired");
      assert.deepEqual(game.playerMap, { 0: "ana", 1: "besi", 2: "carl" });
      assert.equal(release.mock.callCount(), 0);
      assert.ok(!sent.some((e) => e.event === "game:seat_bot_takeover"));
    });

    test("a player at this table through a peer not confirmed up, which may be between subscriptions, keeps it, and is asked about again once that peer's entries would have lapsed", async (t) => {
      const grace = useGrace(t, { where: "unconfirmed" });
      const { game, release, sent, cluster } = await expire(grace);
      assert.deepEqual(game.playerMap, { 0: "ana", 1: "besi", 2: "carl" });
      assert.equal(release.mock.callCount(), 0);
      assert.ok(!sent.some((e) => e.event === "game:player_reconnected"), "the banner came down on an answer that was not yes");
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true, "nothing asks again: the seat is held for good");

      cluster.unconfirmed.delete("besi");
      grace.clock.advance(INSTANCE_TTL_MS);
      await turns();
      const back = sent.find((e) => e.event === "game:player_reconnected");
      assert.deepEqual(back?.to, { room: ROOM }, "the room's disconnected banner for besi is never taken down");
      assert.equal((back?.payload as { userId?: string } | undefined)?.userId, "besi");
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false);
    });

    test("a player whose presence could not be read keeps the seat until it can be", async (t) => {
      const grace = useGrace(t, { where: "lobby" });
      const { rt } = grace.harness;
      await applyTableAction(rt, gone("besi"));
      const atTable = rt.presence.isAtTable;
      rt.presence.isAtTable = async () => {
        throw new Error("Redis unreachable");
      };
      grace.clock.advance(60_000);
      await turns();
      const { game } = grace;
      assert.deepEqual(game.playerMap, { 0: "ana", 1: "besi", 2: "carl" });

      rt.presence.isAtTable = atTable;
      grace.clock.advance(INSTANCE_TTL_MS);
      await turns();
      assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
    });

    for (const [why, unanswered] of [
      ["could not say", async () => null],
      ["failed", async () => Promise.reject(new Error("Redis unreachable"))],
    ] as const) {
      test(`a loss reported again after the expiry's read ${why} is told to nobody twice, and the seat's grace is not started over`, async (t) => {
        const { clock, harness, game } = useGrace(t);
        const { rt, sent } = harness;
        await applyTableAction(rt, gone("besi"));
        const atTable = rt.presence.isAtTable;
        rt.presence.isAtTable = unanswered;
        clock.advance(60_000);
        await turns();

        rt.presence.isAtTable = atTable;
        assert.deepEqual(await applyTableAction(rt, gone("besi")), { ok: true });
        assert.equal(disconnects(sent).length, 1);
        clock.advance(INSTANCE_TTL_MS);
        await turns();
        assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
      });
    }

    /** besi's grace run out, its read of where they are left waiting for `answer`. */
    async function expiryAsking({ clock, harness }: ReturnType<typeof useGrace>) {
      const { rt, cluster } = harness;
      await applyTableAction(rt, gone("besi"));
      let answer: ((at: boolean | null) => void) | undefined;
      const atTable = rt.presence.isAtTable;
      rt.presence.isAtTable = (userId, roomId) =>
        answer ? atTable(userId, roomId) : new Promise((resolve) => (answer = resolve));
      clock.advance(60_000);
      await turns();
      assert.ok(answer, "the expiry never asked");
      return { rt, cluster, answer };
    }

    test("a rejoin that lands while the expiry is asking ends the grace, and an answer that cannot say does not arm it again", async (t) => {
      const { rt, cluster, answer } = await expiryAsking(useGrace(t, { where: "unconfirmed" }));
      cluster.atTable.set("besi", new Set([ROOM]));
      await applyTableAction(rt, act({ kind: "rejoin", userId: "besi" }));
      answer(null);
      await turns();
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), false, "a grace the rejoin cleared was armed again on the player now seated");
    });

    test("a drop that lands while the expiry is asking arms a fresh grace, which the read that began before it cannot end", async (t) => {
      const { rt, cluster, answer } = await expiryAsking(useGrace(t, { where: "unconfirmed" }));
      cluster.atTable.delete("besi");
      cluster.unconfirmed.delete("besi");
      await applyTableAction(rt, gone("besi"));
      answer(true);
      await turns();
      assert.equal(pending("disconnect", seatKey(ROOM, "besi")), true, "a player who dropped again holds the seat with no grace running");
    });

    test("a player at this table only through a peer not confirmed up, and gone once its entries lapsed, loses the seat to a bot", async (t) => {
      const grace = useGrace(t, { where: "unconfirmed" });
      const { game, release, cluster } = await expire(grace);
      cluster.atTable.delete("besi");
      cluster.unconfirmed.delete("besi");
      grace.clock.advance(INSTANCE_TTL_MS);
      await turns();
      assert.deepEqual(game.playerMap, { 0: "ana", 2: "carl" });
      assert.deepEqual(release.mock.calls.map((c) => c.arguments), [[ROOM, "besi"]]);
    });
  });
});

describe("resume and vacate", () => {
  test("resume arms a turn for the table", async (t) => {
    t.after(installClock(fakeClock()));
    const { rt, sent } = recordingRuntime();
    live();
    assert.deepEqual(await applyTableAction(rt, act({ kind: "resume", userId: "ana" })), { ok: true });
    assert.ok(sent.some((e) => e.event === "game:turn_deadline"));
  });

  test("vacate hands the seat to a bot, and between rounds a gate it closes deals the next round", async (t) => {
    useMemoryTableStores(t, {
      rooms: [[ROOM, { code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 3, status: "finished", hostUserId: "ana" }]],
      seats: [
        [
          ROOM,
          ["ana", "besi", "carl"].map((userId, seatIndex) => ({ userId, seatIndex, user: { id: userId, username: userId } as never })),
        ],
      ],
    });
    const { rt, sent } = recordingRuntime();
    const game = live({ rematchVotes: new Set(["ana", "besi"]) }, between());
    await applyTableAction(rt, act({ kind: "vacate", userId: "carl" }));
    assert.deepEqual(game.playerMap, { 0: "ana", 1: "besi" });
    assert.ok(sent.some((e) => e.event === "game:started"), "the gate carl was holding open was not re-evaluated");
  });
});
