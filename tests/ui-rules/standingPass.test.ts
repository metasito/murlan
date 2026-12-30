// tests/ui-rules/standingPass.test.ts — how long "pass until the trick ends" stands, over rounds the engine plays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMove, buildCombination, emptyRankTally, type Card, type GameState, type Move, type Rank } from "../../lib/game/gameEngine.ts";
import { mayStand, standAt, standingAfter, trickSeen, type TrickSeen } from "../../lib/table/standingPass.ts";

const SUITS = ["spades", "hearts", "clubs", "diamonds"] as const;
const card = (rank: Rank, seat: number): Card => ({ id: `${rank}_${SUITS[seat]}`, rank, suit: SUITS[seat], isJoker: false });
const RANKS: Rank[] = ["4", "6", "8", "10", "Q", "A"];
const ME = 0;
const TRICK = 1;

/** Four seats, seat 1 on top with a five, and the move that follows it. */
const table = (over: Partial<GameState> = {}): GameState => ({
  players: ["Ana", "Besi", "Cimi", "Drin"].map((name, seat) => ({ id: `p${seat}`, name, type: "human", hand: RANKS.map((r) => card(r, seat)) })),
  currentTurnIndex: ME,
  lastPlayedCombination: buildCombination([{ id: "5_x", rank: "5", suit: "clubs", isJoker: false }]),
  lastPlayedBy: 1,
  passCount: 0,
  gameMode: "free_for_all",
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: emptyRankTally(),
  lastMove: { seq: 7, kind: "play", seat: 1 },
  ...over,
});
const after = (state: GameState, move: Move): GameState => {
  const done = applyMove(state, state.currentTurnIndex, move);
  assert.ok(done.ok, JSON.stringify(done));
  return done.state;
};
const play = (rank: Rank) => (state: GameState) => after(state, { kind: "play", cardIds: [card(rank, state.currentTurnIndex).id] });
const pass = (state: GameState) => after(state, { kind: "pass" });

test("it stands through the plays and passes of its trick, its own among them, and not into the next", () => {
  let state = pass(table());
  let seen = trickSeen(null, state);
  let standing = standAt(state, ME, seen.id);
  const trick = [play("6"), pass, pass, pass];
  for (const [i, move] of trick.entries()) {
    state = move(state);
    seen = trickSeen(seen, state);
    standing = standingAfter(standing, state, ME, seen.id);
    assert.equal(standing !== null, i < trick.length - 1, `after move ${i}`);
  }
  assert.equal(state.lastPlayedCombination, null, "the trick closed");
  assert.equal(standingAfter(standing, play("8")(state), ME, seen.id), null);
});

test("it is not offered to a seat that leads, holds the top play, is out, gives a card or is nobody's here", () => {
  assert.equal(mayStand(table(), ME), true);
  const out = table();
  out.players[ME] = { ...out.players[ME], finishPosition: 1 };
  const refused: Record<string, [GameState, number | null]> = {
    leads: [table({ lastPlayedCombination: null }), ME],
    onTop: [table(), 1],
    out: [out, ME],
    roundOver: [table({ roundOver: true }), ME],
    exchange: [table({ exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", 1) } }), ME],
    covered: [table(), null],
  };
  for (const [why, [state, seat]] of Object.entries(refused)) {
    assert.equal(mayStand(state, seat), false, why);
    assert.equal(standAt(state, seat, TRICK), null, why);
    assert.equal(standingAfter({ seat: seat ?? ME, trick: TRICK, seq: 7 }, state, seat, TRICK), null, why);
  }
});

test("it ends with its trick, and when the device goes to another player", () => {
  const standing = standAt(table(), ME, TRICK);
  assert.equal(standingAfter(standing, table(), ME, TRICK + 1), null);
  assert.equal(standingAfter(standing, table(), 2, TRICK), null);
  assert.deepEqual(standingAfter(standing, table({ lastMove: { seq: 9, kind: "play", seat: 1 } }), ME, TRICK), { ...standing, seq: 9 }, "two moves met at once");
});

test("a trick is followed move by move; a gap, an empty cloth or another round starts a new one", () => {
  const at = (seq: number, over: Partial<GameState> = {}) => table({ lastMove: { seq, kind: "play", seat: 1 }, ...over });
  const follow = (states: [GameState, round?: string][]) => states.reduce<TrickSeen | null>((seen, [state, round]) => trickSeen(seen, state, round), null)!.id;
  const led = follow([[at(7)]]);
  assert.equal(follow([[at(7)], [at(8)], [at(8)], [at(9)]]), led);
  assert.notEqual(follow([[at(7)], [at(9)]]), led, "a move went by unseen");
  assert.notEqual(follow([[at(7)], [at(8, { lastPlayedCombination: null })], [at(9)]]), led, "the trick closed");
  assert.notEqual(follow([[at(7), "a"], [at(8), "b"]]), led, "another round");
});

test("a table that says the same move again keeps the very same pass", () => {
  const standing = standAt(table(), ME, TRICK);
  assert.equal(standingAfter(standing, table(), ME, TRICK), standing);
});
