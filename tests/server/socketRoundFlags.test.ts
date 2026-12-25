// tests/server/socketRoundFlags.test.ts — pure turn logic, exercised against the
// module that owns it with no socket server and no database.
//
// Round flags: a human's AFK-forced move is chosen by autoMoveForSeat
// rather than sent through game:play, and must still record bomb/joker
// tracking — otherwise the purist / iron_will / wild_card achievements
// silently under-count whenever a player's forced-minimum card happens to
// be a lone joker. The flags are written where every move lands: commitMove.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { Card } from "../../lib/game/gameEngine.ts";
import { autoMoveForSeat } from "../../lib/game/autoMove.ts";
import { commitMove } from "../../server/game/tableMoves.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { card, joker, midRound, seat } from "../support/game.ts";

const ROOM = "round-flags-room";

afterEach(() => clearRoomTimers(ROOM));

/** Seat 0's only card, led by the AFK-forced-human path, and the flags committing it leaves on the game. */
function forcedToLead(only: Card) {
  const state = midRound({ players: [seat(0, [only]), seat(1, [card("4", "hearts")])] });
  const auto = autoMoveForSeat(state, 0, "floor");
  assert.ok(auto);
  assert.deepEqual(auto.move.kind === "play" && auto.move.combo.cards, [only], "the card must actually have been played");
  const game = onlineTable({ roomId: ROOM, playerMap: { 1: "bob" }, gameState: state });
  void commitMove(recordingRuntime().rt, game, auto);
  return game.roundFlags[0];
}

test("an AFK-forced lone-joker play sets roundFlags.joker (regression: used to be silently missed)", () => {
  assert.deepEqual(forcedToLead(joker("bw")), { bomb: false, joker: true });
});

test("an AFK-forced ordinary single flags neither", () => {
  assert.deepEqual(forcedToLead(card("5", "hearts")), { bomb: false, joker: false });
});
