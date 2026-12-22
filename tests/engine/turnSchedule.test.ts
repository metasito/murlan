// tests/engine/turnSchedule.test.ts — who acts next, after which gates, and against which deadline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMove, buildCombination, createDeck, startRound, TURN_TIMEOUT_MS, type GameState } from "../../lib/game/gameEngine.ts";
import { BOT_THINK_MS, isOfflineClock, OFFLINE_CLOCKS, offlineTurnSeconds, turnSchedule, type Gate, type TableKind, type TurnAction } from "../../lib/game/turnSchedule.ts";
import { aThreePlayed } from "../support/game.ts";

const SEATS = [0, 1, 2, 3].map((i) => ({ name: `S${i}`, type: "human" as const, id: `player_${i}` }));

const dealt = (): GameState => startRound(SEATS, "free_for_all");

function exchangeDealt(loserHoldsBothJokers: boolean): GameState {
  const deck = createDeck();
  const jokers = deck.filter((c) => c.isJoker);
  const rest = loserHoldsBothJokers ? deck.filter((c) => !c.isJoker) : deck;
  const hands = SEATS.map((_, s) => rest.filter((_, i) => i % SEATS.length === s));
  if (loserHoldsBothJokers) hands[3].push(...jokers);
  return startRound(SEATS, "free_for_all", { opening: { kind: "exchange", winnerSeat: 0, loserSeat: 3 }, dealt: hands });
}

/** Seat 0 wins holding only Jokers-free J to A, so once seat 3's 2♣ is taken it has nothing from 3 to 10 to give back. */
function oneWayDealt(): GameState {
  const deck = createDeck();
  const face = deck.filter((c) => ["J", "Q", "K", "A"].includes(c.rank));
  const twos = deck.filter((c) => c.rank === "2");
  const jokers = deck.filter((c) => c.isJoker);
  const low = deck.filter((c) => !face.includes(c) && !twos.includes(c) && !c.isJoker);
  const hands = [
    face.slice(0, 14),
    [...jokers, ...face.slice(14), ...low.slice(9, 19)],
    low.slice(19),
    [...twos, ...low.slice(0, 9)],
  ];
  return startRound(SEATS, "free_for_all", { opening: { kind: "exchange", winnerSeat: 0, loserSeat: 3 }, dealt: hands });
}

function played(): GameState {
  const s = dealt();
  const seat = (s.currentTurnIndex + 1) % SEATS.length;
  const trick = buildCombination([s.players[s.currentTurnIndex].hand[0]]);
  return { ...s, currentTurnIndex: seat, lastPlayedCombination: trick, lastPlayedBy: seat - 1, playedRanks: aThreePlayed(), lastMove: { seq: 1, kind: "play", seat: seat - 1 } };
}

function passedClosingTrick(): GameState {
  const s = played();
  return { ...s, lastPlayedCombination: null, lastMove: { seq: 2, kind: "pass", seat: 0, closedTrick: true } };
}

function passedInTrick(): GameState {
  const s = played();
  return { ...s, lastMove: { seq: 2, kind: "pass", seat: 0, closedTrick: false } };
}

function gaveBack(): GameState {
  const s = exchangeDealt(false);
  const phase = s.exchangePhase;
  assert.ok(phase?.kind === "open");
  const gave = applyMove(s, phase.winnerIdx, { kind: "giveback", cardId: s.players[phase.winnerIdx].hand[0].id });
  assert.ok(gave.ok);
  return gave.state;
}

interface Row {
  name: string;
  state: () => GameState;
  table: TableKind;
  bot: boolean;
  action: TurnAction;
  gates: Gate[];
  timed: boolean;
  think: boolean;
}

const row = (name: string, state: () => GameState, action: TurnAction, bot: Gate[], human: Gate[], offlineTimed: boolean, thinks = true): Row[] =>
  (["online", "offline"] as const).flatMap((table) => [
    { name, state, table, bot: true, action, gates: bot, timed: false, think: thinks },
    { name, state, table, bot: false, action, gates: table === "offline" ? ["handoff", ...human] : human, timed: table === "online" || offlineTimed, think: false },
  ]);

const ROWS: Row[] = [
  ...row("deal, the opening card leads", dealt, "lead", ["deal"], ["opening"], false),
  ...row("play", played, "follow", [], [], true),
  ...row("pass closing the trick", passedClosingTrick, "lead", [], [], false),
  ...row("pass inside the trick", passedInTrick, "follow", [], [], true),
  ...row("giveback, the opener leads", gaveBack, "lead", ["ceremony"], ["opening"], false),
  ...row("deal into an open exchange, the winner gives", () => exchangeDealt(false), "give", ["deal", "receive"], [], false),
  ...row("deal holding both Jokers", () => exchangeDealt(true), "lead", ["deal", "ceremony"], ["opening"], false),
  ...row("deal into a one-way exchange, the loser leads", oneWayDealt, "lead", ["deal", "oneWay"], ["opening"], false),
];

for (const r of ROWS) {
  test(`${r.name} — ${r.table}, ${r.bot ? "bot" : "human"}`, () => {
    const state = r.state();
    const slot = r.table === "online" ? turnSchedule(state, "online", () => r.bot) : turnSchedule(state, "offline", () => r.bot, "standard");
    assert.ok(slot);
    const seat = state.exchangePhase?.kind === "open" ? state.exchangePhase.winnerIdx : state.currentTurnIndex;
    assert.deepEqual(
      { ...slot, gates: [...slot.gates] },
      { seat, bot: r.bot, action: r.action, gates: r.gates, timed: r.timed, thinkMs: r.think ? BOT_THINK_MS : 0, menuHolds: r.table === "offline" }
    );
  });
}

test("a device is handed over only between humans who share it", () => {
  const table = played();
  const human = (...seats: number[]) => turnSchedule(table, "offline", (seat) => !seats.includes(seat), "standard");
  const onMove = table.currentTurnIndex;
  assert.deepEqual(human(onMove)?.gates, []);
  assert.deepEqual(human(onMove, (onMove + 1) % SEATS.length)?.gates, ["handoff"]);
  assert.equal(human((onMove + 1) % SEATS.length, (onMove + 2) % SEATS.length)?.gates.includes("handoff"), false);
});

test("every lastMove kind has a row", () => {
  const kinds = new Set(ROWS.map((r) => r.state().lastMove.kind));
  assert.deepEqual([...kinds].sort(), ["deal", "giveback", "pass", "play"]);
});

test("a winner with nothing from 3 to 10 is the exchange the deal settles", () => {
  const phase = oneWayDealt().exchangePhase;
  assert.equal(phase?.kind, "settled");
  assert.equal(phase?.kind === "settled" && phase.cardToLoser, undefined);
});

test("both Jokers is the round that holds no exchange to give", () => {
  assert.equal(exchangeDealt(true).exchangePhase?.kind, "twoJokers");
});

test("a round that is over has nobody on move", () => {
  assert.equal(turnSchedule({ ...played(), roundOver: true }, "online", () => true), null);
});

test("the offline clock runs the online deadline, twice it, or not at all", () => {
  assert.deepEqual(
    OFFLINE_CLOCKS.map((clock) => [clock, offlineTurnSeconds(clock)]),
    [["standard", TURN_TIMEOUT_MS / 1000], ["relaxed", (2 * TURN_TIMEOUT_MS) / 1000], ["off", null]]
  );
});

test("with the offline clock off no offline turn is timed, and online keeps its deadline", () => {
  const follow = played();
  const human = () => false;
  assert.deepEqual(
    OFFLINE_CLOCKS.map((clock) => [clock, turnSchedule(follow, "offline", human, clock)?.timed]),
    [["standard", true], ["relaxed", true], ["off", false]]
  );
  assert.equal(turnSchedule(follow, "online", human)?.timed, true);
});

test("an offline caller cannot leave its clock out, nor an online one pass one", () => {
  const follow = played();
  const human = () => false;
  // @ts-expect-error an offline turn's timing depends on the player's clock
  assert.equal(turnSchedule(follow, "offline", human)?.timed, false);
  // @ts-expect-error the online deadline is the server's, never a player's
  assert.equal(turnSchedule(follow, "online", human, "off")?.timed, true);
});

test("a stored offline clock is one of the three, or it is ignored", () => {
  for (const clock of OFFLINE_CLOCKS) assert.equal(isOfflineClock(clock), true);
  for (const junk of ["Relaxed", "", 2, null, undefined, {}]) assert.equal(isOfflineClock(junk), false, String(junk));
});
