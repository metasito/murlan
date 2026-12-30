// #850 clause 2: a vacated seat reads as vacated — a boolean on the sanitized
// player, never server-written text (docs/product/GAME-RULES.md § Decisions). Every client
// renders it through its own t(); the server must never be able to leak a
// name into a locale it does not carry.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { sanitizeStateForPlayer } from "../../server/game/gamePersistence.ts";
import { card, midRound, seat, state } from "../support/game.ts";

const withGhost = () => midRound({ players: [seat(0, [], { name: "Alice" }), seat(1, [], { name: "Ghost", type: "bot" })] });

describe("sanitizeStateForPlayer carries `vacated` as a boolean, never a message (#850 clause 2)", () => {
  test("the vacated seat's player reads vacated: true, its own name intact", () => {
    const sanitized = sanitizeStateForPlayer(
      withGhost(),
      "alice",
      { 0: "alice" },
      undefined,
      new Map([[1, { userId: "ghost", username: "Ghost" }]])
    );
    assert.equal(sanitized.players[1]!.vacated, true);
    assert.equal(sanitized.players[1]!.name, "Ghost", "the name is untouched — only the flag is new");
  });

  test("a seat nobody vacated reads vacated: false", () => {
    // An offline-shaped call passes no map at all, and still answers false, not undefined.
    for (const vacated of [new Map(), undefined]) {
      const sanitized = sanitizeStateForPlayer(withGhost(), "alice", { 0: "alice", 1: "bob" }, undefined, vacated);
      assert.deepEqual(sanitized.players.map((p) => p.vacated), [false, false]);
    }
  });
});

test("every seat an account sits in names it, to a watcher too, and a bot's names none", () => {
  const seen = sanitizeStateForPlayer(withGhost(), "eve", { 0: "alice" });
  assert.deepEqual([seen.viewerSeatIndex, seen.players.map((p) => p.userId)], [null, ["alice", undefined]]);
});

describe("sanitizeStateForPlayer shows each viewer only the hand they hold", () => {
  const table = () =>
    state({
      players: [
        seat(0, [card("3", "spades"), card("K", "hearts")]),
        seat(1, [card("4", "clubs")]),
        seat(2, [card("5", "clubs"), card("6", "clubs"), card("7", "clubs")]),
      ],
    });
  const seated = { 0: "ana", 1: "besi", 2: "cami" };

  test("a seated viewer sees their own cards and only a count of everyone else's", () => {
    const sent = sanitizeStateForPlayer(table(), "besi", seated);
    assert.deepEqual(sent.players.map((p) => p.hand.map((c) => c.id)), [[], ["4_clubs"], []]);
    assert.deepEqual(sent.players.map((p) => p.handCount), [2, 1, 3]);
    assert.equal(sent.viewerSeatIndex, 1);
  });

  test("a spectator sees no hand at all, and no seat of their own", () => {
    const sent = sanitizeStateForPlayer(table(), "sam", seated);
    assert.deepEqual(sent.players.map((p) => p.hand), [[], [], []]);
    assert.deepEqual(sent.players.map((p) => p.handCount), [2, 1, 3]);
    assert.equal(sent.viewerSeatIndex, null);
  });
});
