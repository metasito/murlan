import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { ackUnchecked, eventually, waitFor, waitForWhere } from "../helpers/client.ts";
import {
  assertHandSecrecy,
  makeClients,
  setUpRoom,
  waitForDeal,
  type Client,
} from "../helpers/table.ts";
import { driveRound, roundOverOf } from "../helpers/gameDriver.ts";
import { hasActiveGame, seatedUsers, matchSnapshot, forceMatchNearTarget } from "../helpers/liveGame.ts";
import type { WireGameState } from "../../shared/protocol.ts";

/**
 * Shortened well below the 60s disconnect grace and 30s AFK production
 * defaults so a round played out against bots finishes in about a second; the
 * bot's own pace comes from the harness. This file always runs as its own
 * process under `node --test`, so the override never leaks into another test
 * file's process.
 */
process.env.MURLAN_AFK_TIMEOUT_MS = "300";
/**
 * A seat dropped between rounds is held under this, not under the disconnect
 * grace. Shortened so the test below can watch it expire; nothing else in this
 * file reaches it, because no other table here loses a human.
 */
process.env.MURLAN_LOBBY_GRACE_MS = "800";

/**
 * `game:rematch_vote` deals the next round from the running game's own
 * roster, never from `room_players`: that table holds humans only, so a roster
 * rebuilt from it drops every bot seat and renumbers the survivors — which
 * moves seats under `playerMap`, the one thing deciding whose cards a viewer
 * is sent and which seats the turn arbiter drives with the bot.
 */
describe("rematch roster", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.stop();
  });

  /**
   * Stops a table that is still mid-round, so its bot and AFK timers don't
   * keep playing into the suite's teardown and write against a closed pool.
   * One leave is enough: it drops the table below two seated players, which
   * disposes it.
   */
  async function closeTable(roomId: string, host: Client) {
    host.socket.emit("room:leave");
    await eventually(() => !hasActiveGame(roomId), "the table disposed after its host left");
  }

  test("a lone human plus bots deals a second round with the same seats", { timeout: 150_000 }, async () => {
    const [ivan] = await makeClients(server, ["rematch_solo_ivan"]);
    const room = await setUpRoom([ivan], 4);

    const over = roundOverOf(
      await driveRound([ivan], () => {
        ivan.socket.emit("room:start", { fillWithBots: true, botPersonality: "gent" });
      })
    );
    const seatedBefore = seatedUsers(room.roomId);
    assert.deepEqual(seatedBefore, { 0: ivan.user.id });

    const dealt = waitForDeal(ivan.socket);
    const started = waitFor(ivan.socket, "game:started", 8_000);
    ivan.socket.emit("game:rematch_vote", { wants: true });
    const next = await dealt;
    await started;

    assert.equal(next.players.length, 4, "the next round must keep every seat");
    assert.equal(
      matchSnapshot(room.roomId)?.dealFirstSeat,
      1,
      "the second round deals one seat further round, so the extra cards move"
    );
    assert.equal(next.players.filter((p) => p.type === "bot").length, 3);
    assertHandSecrecy(next, "solo rematch deal");
    // A seat with no playerMap entry is exactly what armTurn drives with the
    // Bot, so this is the assertion that the three bot seats are still bots and
    // that the human's seat did not move under him.
    assert.deepEqual(
      seatedUsers(room.roomId),
      seatedBefore,
      "seat numbering must not change across a round"
    );

    const phase = next.exchangePhase;
    assert.ok(phase, "a rematch deal always carries an exchange phase");
    assert.equal(
      next.players[phase.winnerIdx].id,
      over.finishingOrder[0],
      "the exchange must be seeded from the previous round's winner"
    );

    // And the second round is playable end to end: the bot seats really act.
    roundOverOf(
      await driveRound([ivan], () => {}, { onExchange: "wait" })
    );
    await closeTable(room.roomId, ivan);
  });

  test("a short match is dealt at 11, refuses any other length, and its rematch opens at 11 again", { timeout: 150_000 }, async () => {
    const [sara] = await makeClients(server, ["rematch_short_sara"]);
    const room = await setUpRoom([sara], 4);

    const refused = (await ackUnchecked(sara.socket, "room:start", [{ fillWithBots: true, matchLength: "eleven" }], 4_000)) as {
      ok: boolean;
      code?: string;
    };
    assert.deepEqual([refused.ok, refused.code], [false, "INVALID_PAYLOAD"]);
    assert.equal(hasActiveGame(room.roomId), false, "a refused length deals nothing");

    roundOverOf(
      await driveRound([sara], () => {
        sara.socket.emit("room:start", { fillWithBots: true, matchLength: "short" });
      })
    );
    assert.deepEqual(
      [matchSnapshot(room.roomId)?.matchLength, matchSnapshot(room.roomId)?.matchTarget],
      ["short", 11],
      "one round pays at most 3, so the short first target stands"
    );

    forceMatchNearTarget(room.roomId, 26, { [sara.user.id]: 1_000_000 });
    roundOverOf(await driveRound([sara], () => sara.socket.emit("game:rematch_vote", { wants: true }), { onExchange: "wait" }));
    assert.equal(matchSnapshot(room.roomId)?.matchOver, true, "the forced lead crosses the short final rung");

    const dealt = waitForDeal(sara.socket);
    sara.socket.emit("game:rematch_vote", { wants: true });
    await dealt;
    assert.deepEqual([matchSnapshot(room.roomId)?.matchLength, matchSnapshot(room.roomId)?.matchTarget], ["short", 11]);
    await closeTable(room.roomId, sara);
  });

  test("a two-human, two-bot table keeps all four seats across a rematch", async () => {
    const [jack, kira] = await makeClients(server, [
      "rematch_mixed_jack",
      "rematch_mixed_kira",
    ]);
    const room = await setUpRoom([jack, kira], 4);

    roundOverOf(
      await driveRound([jack, kira], () => {
        jack.socket.emit("room:start", { fillWithBots: true });
      })
    );
    const seatedBefore = seatedUsers(room.roomId);

    const deals = [jack, kira].map((c) => waitForDeal(c.socket));
    jack.socket.emit("game:rematch_vote", { wants: true });
    kira.socket.emit("game:rematch_vote", { wants: true });
    const [jackState, kiraState] = await Promise.all(deals);

    for (const state of [jackState, kiraState]) {
      // Dropping the two bot seats would leave a 2-seat table scoring 1/0
      // while cumulativeScores and matchTarget carried on from a 3/2/1/0 match.
      assert.equal(state.players.length, 4, "a bot seat must not be dropped by the rematch");
      assert.equal(state.players.filter((p) => p.type === "bot").length, 2);
      assertHandSecrecy(state, "mixed rematch deal");
    }
    assert.notEqual(
      jackState.viewerSeatIndex,
      kiraState.viewerSeatIndex,
      "two humans must not be told they hold the same seat"
    );
    assert.deepEqual(
      seatedUsers(room.roomId),
      seatedBefore,
      "seat numbering must not change across a round"
    );
    await closeTable(room.roomId, jack);
  });

  /**
   * The gate is `rematchVotes.size >= the seated-seat count`, and a seat
   * leaving moves the *right* side of it. A vote is the only thing that
   * evaluates it, so a table whose last missing voter gives up its seat
   * instead of voting has already cast every vote it will ever cast, and sits
   * on a full tally that nothing reads.
   */
  test("a seat given up between rounds deals the hand its vote was holding", async () => {
    const [nora, omar] = await makeClients(server, [
      "rematch_gone_nora",
      "rematch_gone_omar",
    ]);
    const room = await setUpRoom([nora, omar], 4);

    roundOverOf(
      await driveRound([nora, omar], () => {
        nora.socket.emit("room:start", { fillWithBots: true });
      })
    );

    const dealt = waitForDeal(nora.socket);
    nora.socket.emit("game:rematch_vote", { wants: true });
    // Omar never answers: the seat goes, and with it the vote the table was
    // waiting on.
    omar.socket.disconnect();

    const state = await dealt;
    assert.equal(state.players.length, 4, "the table deals on with the seats it has");
    await closeTable(room.roomId, nora);
  });

  /**
   * `handleRoundOver` sets `rooms.status = "finished"` after every round, not
   * only at the end of a match, so the room row alone cannot tell a running
   * match from an ended one. Accepting room:start on that status is a second
   * deal path: it deals the 3♠ opening (no exchange phase, so the
   * loser never gives up their strongest card) and takes `matchLength`
   * straight from the payload while the running match's scores and target
   * carry on.
   */
  test("room:start cannot deal the next round of a running match", async () => {
    const [mira] = await makeClients(server, ["newmatch_running_mira"]);
    const room = await setUpRoom([mira], 4);

    const over = roundOverOf(
      await driveRound([mira], () => {
        mira.socket.emit("room:start", { fillWithBots: true, botPersonality: "gent" });
      })
    );
    const before = matchSnapshot(room.roomId);
    assert.equal(before?.matchOver, false, "one round of a 21-point match settles nothing");

    const refused = waitFor(mira.socket, "room:error", 5_000);
    // The payload a losing host would send: convert the match into a one-round
    // shootout and re-deal it without the exchange.
    mira.socket.emit("room:start", { fillWithBots: true, matchLength: "single" });
    assert.equal((await refused).code, "MATCH_IN_PROGRESS");
    assert.deepEqual(
      matchSnapshot(room.roomId),
      before,
      "a refused room:start must leave the format, target, scores and round exactly as they were"
    );

    // The one path that may deal it, still dealing it properly.
    const dealt = waitForDeal(mira.socket);
    mira.socket.emit("game:rematch_vote", { wants: true });
    const next = await dealt;
    assert.ok(next.exchangePhase, "the next round of a running match carries an exchange phase");
    assert.equal(next.players[next.exchangePhase.winnerIdx].id, over.finishingOrder[0]);
    await closeTable(room.roomId, mira);
  });

  test("a new match after the last one needs the table, not just the host", async () => {
    const [nadia, omar] = await makeClients(server, [
      "newmatch_gate_nadia",
      "newmatch_gate_omar",
    ]);
    const room = await setUpRoom([nadia, omar], 2);

    // `matchLength: "single"` ends the match with the first round, so what
    // follows is a genuinely new match rather than the next round of this one.
    roundOverOf(
      await driveRound([nadia, omar], () => {
        nadia.socket.emit("room:start", { matchLength: "single" });
      })
    );

    const refused = waitFor(nadia.socket, "room:error", 5_000);
    nadia.socket.emit("room:start");
    assert.equal(
      (await refused).code,
      "NEW_MATCH_NOT_READY",
      "the host alone cannot commit the other seat to another match"
    );

    // A seat nobody holds abstains rather than blocking: the gate counts the
    // seats in playerMap, and Omar's is no longer one of them.
    // Listening from before the leave: with Omar's seat gone, Nadia's refused start already counts
    // as every vote, so the new match can be dealt in the same read as the takeover.
    const takeover = waitFor(nadia.socket, "game:seat_bot_takeover", 5_000);
    const started = waitFor(nadia.socket, "game:started", 8_000);
    const dealt = waitForDeal(nadia.socket);
    omar.socket.emit("room:leave");
    await takeover;

    nadia.socket.emit("room:start", { fillWithBots: true });
    await started;
    const next = await dealt;
    assert.equal(next.players.length, 2, "the new match deals a full table");
    assertHandSecrecy(next, "new match deal");
    await closeTable(room.roomId, nadia);
  });

  test("a rejoin at the results screen is told the votes so far", async () => {
    const [pia, remy] = await makeClients(server, ["rejoin_tally_pia", "rejoin_tally_remy"]);
    const room = await setUpRoom([pia, remy], 2);
    roundOverOf(
      await driveRound([pia, remy], () => {
        pia.socket.emit("room:start");
      })
    );
    const voted = waitForWhere(pia.socket, "game:vote_state", (v) => v.votes.length > 0, 5_000);
    remy.socket.emit("game:rematch_vote", { wants: true });
    await voted;

    const votes = waitFor(pia.socket, "game:vote_state", 5_000);
    pia.socket.emit("game:rejoin", { roomId: room.roomId });
    assert.deepEqual((await votes).votes, [remy.user.id]);
    remy.socket.emit("room:leave");
    await closeTable(room.roomId, pia);
  });

  test("after a finished match nobody was asked about, every seat's vote starts a new one", async () => {
    const [liam, mona] = await makeClients(server, ["rematch_unasked_liam", "rematch_unasked_mona"]);
    const room = await setUpRoom([liam, mona], 2);
    roundOverOf(
      await driveRound([liam, mona], () => {
        liam.socket.emit("room:start", { matchLength: "single" });
      })
    );
    assert.equal(matchSnapshot(room.roomId)?.matchOver, true);
    assert.notDeepEqual(matchSnapshot(room.roomId)?.cumulativeScores, {});

    const refused = waitFor(liam.socket, "game:error", 2_000).then(
      (e) => e.code,
      () => null
    );
    const dealt = waitForDeal(liam.socket);
    liam.socket.emit("game:rematch_vote", { wants: true });
    mona.socket.emit("game:rematch_vote", { wants: true });
    await dealt;
    assert.equal(await refused, null, "a vote after the match is never refused");
    assert.equal(matchSnapshot(room.roomId)?.matchOver, false);
    assert.deepEqual(matchSnapshot(room.roomId)?.cumulativeScores, {}, "the deal opens a new match");
    await closeTable(room.roomId, liam);
  });
  test("an AFK exchange is announced as an exchange, not as a pass", async () => {
    const [pia, quinn] = await makeClients(server, [
      "afk_exchange_pia",
      "afk_exchange_quinn",
    ]);
    const room = await setUpRoom([pia, quinn], 2);

    roundOverOf(
      await driveRound([pia, quinn], () => {
        pia.socket.emit("room:start");
      })
    );

    /** Votes another round in and returns the deal both seats were sent. */
    const dealNextRound = async () => {
      const dealt = waitForDeal(pia.socket);
      pia.socket.emit("game:rematch_vote", { wants: true });
      quinn.socket.emit("game:rematch_vote", { wants: true });
      return dealt;
    };

    // A loser holding both jokers skips the exchange entirely (docs/product/GAME-RULES.md
    // §10), and in a two-handed deal that is one round in sixteen — play those
    // out and deal again rather than asserting on whichever one turns up.
    let next = await dealNextRound();
    for (let attempt = 0; attempt < 6 && next.exchangePhase?.kind !== "open"; attempt++) {
      roundOverOf(
        await driveRound([pia, quinn], () => {}, { onExchange: "wait" })
      );
      next = await dealNextRound();
    }
    assert.equal(next.exchangePhase?.kind, "open", "the next round opens on an exchange");

    // Registered only now: an AFK auto-pass from any round played above would
    // otherwise be the first code seen and would pass this test for the wrong
    // reason.
    const afk = await waitForWhere(pia.socket, "game:notification", (payload) =>
      Boolean(payload.code?.startsWith("PLAYER_AFK_AUTO_"))
    );
    assert.equal(
      afk.code,
      "PLAYER_AFK_AUTO_EXCHANGE",
      "the exchange winner's timer hands over a card, so announcing a pass tells every seat the wrong thing"
    );
    await closeTable(room.roomId, pia);
  });

  /**
   * #803: a blind critique found this branch — `dealVotedRound` deciding the
   * next deal's seat when the round it is dealing follows a *finished*
   * match — reachable only through a live vote and untested anywhere at the
   * behavioral level. A source scan over the call site can be satisfied by a
   * hand-rolled rotation that never looks at `matchOver`; this drives the
   * real event both branches answer.
   */
  test("a rematch after the match ends resets the deal to seat 0; one still running rotates", async () => {
    // Four seats, not two: a reset to 0 and a rotation from seat 1 land on the
    // same seat at two players, so a mutation that always rotates would pass
    // undetected there. At four they land on 0 and 2 — different seats.
    const clients = await makeClients(server, [
      "dealreset_a",
      "dealreset_b",
      "dealreset_c",
      "dealreset_d",
    ]);
    const [a] = clients;
    const room = await setUpRoom(clients, 4);

    roundOverOf(
      await driveRound(clients, () => {
        a.socket.emit("room:start");
      })
    );
    assert.equal(
      matchSnapshot(room.roomId)?.matchOver,
      false,
      "one round of a full-length match settles nothing"
    );

    // Rotate case: the vote lands mid-match, so the deal moves one seat further.
    let dealt = waitForDeal(a.socket);
    for (const c of clients) c.socket.emit("game:rematch_vote", { wants: true });
    const rotated = await dealt;
    assert.equal(
      matchSnapshot(room.roomId)?.dealFirstSeat,
      1,
      "a round within a running match rotates the deal"
    );
    assert.deepEqual(
      seatsDealtTheExtraCards(rotated),
      [1, 2],
      "the cards themselves were dealt from seat 1, not only the stored seat"
    );

    // Exactly one seat set to cross the target, the rest set far below it —
    // more than one seat crossing at once escalates to a new target instead
    // of ending the match — and whatever this round's own score adds cannot
    // change which side of it any of them land on, so the reset the next
    // vote produces below is provably a reset, not a coincidental 0 landing
    // on a deal that only ever rotates.
    forceMatchNearTarget(room.roomId, 1, {
      [clients[0].user.id]: 1_000_000,
      [clients[1].user.id]: -1_000_000,
      [clients[2].user.id]: -1_000_000,
      [clients[3].user.id]: -1_000_000,
    });
    roundOverOf(await driveRound(clients, () => {}, { onExchange: "wait" }));
    assert.equal(
      matchSnapshot(room.roomId)?.matchOver,
      true,
      "the lowered target must be crossed by the round just played"
    );

    dealt = waitForDeal(a.socket);
    for (const c of clients) c.socket.emit("game:rematch_vote", { wants: true });
    const next = await dealt;
    assert.equal(next.players.length, 4);
    assert.equal(
      matchSnapshot(room.roomId)?.dealFirstSeat,
      0,
      "a rematch after the match ends resets to seat 0, not a further rotation from seat 1"
    );
    assert.deepEqual(seatsDealtTheExtraCards(next), [0, 1], "the cards themselves were dealt from seat 0");
    // `closeTable` disposes on one leave dropping the table below two seated
    // players — true at the two-seat rooms every other test in this file
    // uses, but not at four, where the host leaving still leaves three.
    for (const c of clients.slice(1)) c.socket.emit("room:leave");
    await closeTable(room.roomId, a);
  });
});

/**
 * 54 cards round-robin over four seats leaves the first two seats of the deal
 * one card up (`dealCards`). An open exchange has already moved the loser's
 * card to the winner, so that move is undone first.
 */
function seatsDealtTheExtraCards(state: WireGameState): number[] {
  const dealt = state.players.map((p) => p.handCount);
  const ex = state.exchangePhase;
  if (ex?.kind === "open") {
    dealt[ex.winnerIdx]!--;
    dealt[ex.loserIdx]!++;
  }
  const most = Math.max(...dealt);
  assert.deepEqual(dealt.toSorted(), [most - 1, most - 1, most, most], `a 14/14/13/13 deal, got ${dealt}`);
  return dealt.flatMap((n, seat) => (n === most ? [seat] : []));
}
