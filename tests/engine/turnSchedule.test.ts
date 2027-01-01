// tests/engine/turnSchedule.test.ts — who acts next, after which gates, and against which deadline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMove, buildCombination, createDeck, startRound, TURN_TIMEOUT_MS, type GameState } from "../../lib/game/gameEngine.ts";
import { BOT_THINK_MS, isOfflineClock, OFFLINE_CLOCKS, offlineTurnSeconds, playingOut, standingPassMs, thinkLeft, turnSchedule, type Gate, type TableKind, type TurnAction } from "../../lib/game/turnSchedule.ts";
import { flightEndMs } from "../../components/flightPose.ts";
import { Motion } from "../../lib/tokens.ts";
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

const row = (name: string, state: () => GameState, action: TurnAction, bot: Gate[], human: Gate[], offlineTimed: boolean, passedByHand: Gate[] = ["handoff"], thinks = true): Row[] =>
  (["online", "offline"] as const).flatMap((table) => [
    { name, state, table, bot: true, action, gates: bot, timed: false, think: thinks },
    { name, state, table, bot: false, action, gates: table === "offline" ? [...passedByHand, ...human] : human, timed: table === "online" || offlineTimed, think: false },
  ]);

const ROWS: Row[] = [
  ...row("deal, the opening card leads", dealt, "lead", ["deal"], ["opening"], false),
  ...row("play", played, "follow", [], [], true, ["show", "handoff"]),
  ...row("pass closing the trick", passedClosingTrick, "lead", [], [], false, ["show", "handoff"]),
  ...row("pass inside the trick", passedInTrick, "follow", [], [], true, ["show", "handoff"]),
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
  assert.deepEqual(human(onMove, (onMove + 1) % SEATS.length)?.gates, ["show", "handoff"]);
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

/** Seat 1, a bot, on move over seat 2's card; seat 0, the human, still in. */
const botAnswers = (): GameState => ({ ...played(), currentTurnIndex: 1, lastPlayedBy: 2, lastMove: { seq: 1, kind: "play", seat: 2 } });
const handsEmptied = (state: GameState, ...seats: number[]): GameState => ({ ...state, players: state.players.map((p, i) => (seats.includes(i) ? { ...p, hand: [] } : p)) });
const humans = (...seats: number[]) => (seat: number) => !seats.includes(seat);
const pace = (state: GameState, isBot: (seat: number) => boolean, table: TableKind = "offline") => {
  const slot = table === "online" ? turnSchedule(state, "online", isBot) : turnSchedule(state, "offline", isBot, "standard");
  assert.ok(slot?.bot, "a bot is on move");
  return { gates: [...slot.gates], thinkMs: slot.thinkMs };
};
const PASSED = { seq: 2, kind: "pass", seat: 3, closedTrick: false } as const;

test("once every human is out, an offline bot waits for the thrown card to land and then thinks under half as long", () => {
  const out = handsEmptied(botAnswers(), 0);
  const answer = pace(out, humans(0));
  assert.deepEqual(answer.gates, ["landing"]);
  assert.ok(answer.thinkMs > 0 && answer.thinkMs < BOT_THINK_MS / 2, `${answer.thinkMs} ms`);
  const afterPass = pace({ ...out, lastMove: PASSED }, humans(0));
  assert.deepEqual(afterPass.gates, []);
  assert.ok(afterPass.thinkMs > 0 && afterPass.thinkMs < BOT_THINK_MS / 2, `${afterPass.thinkMs} ms`);
});

test("while any human holds a card, and at an online table, a bot thinks as long as ever", () => {
  const unhurried = { gates: [], thinkMs: BOT_THINK_MS };
  const out = handsEmptied(botAnswers(), 0);
  assert.deepEqual(pace(botAnswers(), humans(0)), unhurried);
  assert.deepEqual(pace(out, humans(0, 3)), unhurried, "one of two at a shared device is still in");
  assert.deepEqual(pace(out, humans(0), "online"), unhurried);
  assert.deepEqual(pace(out, humans()), unhurried, "a table with no human has nobody to go out");
});

test("a shared device plays out only once every human at it is out", () => {
  const out = handsEmptied(botAnswers(), 0);
  assert.equal(playingOut(out, "offline", humans(0, 3)), false);
  assert.equal(playingOut(handsEmptied(out, 3), "offline", humans(0, 3)), true);
  assert.deepEqual(pace(handsEmptied(out, 3), humans(0, 3)).gates, ["landing"]);
});

test("a round is still being played out at its last card, and the next deal is not", () => {
  assert.equal(playingOut({ ...handsEmptied(botAnswers(), 0), roundOver: true }, "offline", humans(0)), true);
  assert.equal(playingOut(dealt(), "offline", humans(0)), false);
});

test("a trick's winner and an emptied hand are given longer than an ordinary move", () => {
  const out = handsEmptied(botAnswers(), 0);
  const ordinary = pace(out, humans(0)).thinkMs;
  const moments = {
    closed: { ...out, lastPlayedCombination: null, lastMove: { ...PASSED, closedTrick: true } },
    emptied: handsEmptied(out, 2),
  };
  for (const [what, state] of Object.entries(moments)) {
    const { thinkMs } = pace(state, humans(0));
    assert.ok(thinkMs >= 1.5 * ordinary && thinkMs < BOT_THINK_MS, `${what}: ${thinkMs} ms against ${ordinary}`);
  }
});

test("a bot's think resumes from what the menu left of it, and is never negative", () => {
  assert.deepEqual([thinkLeft(1_200, 0), thinkLeft(1_200, 500), thinkLeft(1_200, 2_000)], [1_200, 700, 0]);
});

test("a standing pass leaves the turn on the table for a bot's full beat, longer after a bomb", () => {
  assert.equal(standingPassMs({ ...botAnswers(), lastMove: PASSED }), BOT_THINK_MS);
  const bomb = buildCombination(createDeck().filter((c) => c.rank === "9"));
  assert.ok(standingPassMs({ ...botAnswers(), lastPlayedCombination: bomb }) > BOT_THINK_MS);
});

test("after a bomb or a royal straight a bot acts only once the word on it has cleared, at every table and pace, and a human's turn waits for nothing", () => {
  const hearts = createDeck().filter((c) => c.suit === "hearts");
  const named = { bomb: createDeck().filter((c) => c.rank === "9"), royal: hearts.slice(0, 5), "longest royal": hearts };
  for (const [what, cards] of Object.entries(named)) {
    const follow = { ...botAnswers(), lastPlayedCombination: buildCombination(cards) };
    const cleared = flightEndMs(cards.length, false, true) + Motion.landing.word.end;
    for (const table of ["online", "offline"] as const) {
      const { gates, thinkMs } = pace(follow, humans(0), table);
      assert.deepEqual(gates, []);
      assert.ok(thinkMs >= cleared, `${what}, ${table}: ${thinkMs} ms, and its word is gone at ${cleared}`);
      assert.deepEqual(pace({ ...follow, lastMove: PASSED }, humans(0), table).thinkMs, BOT_THINK_MS, "the pass after it is an ordinary move");
    }
    const quick = pace(handsEmptied(follow, 0), humans(0));
    assert.deepEqual(quick.gates, ["landing"]);
    assert.ok(quick.thinkMs >= Motion.landing.word.end && quick.thinkMs < 2 * BOT_THINK_MS, `${what}, played out: ${quick.thinkMs} ms from its landing`);
    const human = turnSchedule(follow, "offline", humans(1), "standard");
    assert.deepEqual([human?.gates, human?.timed, human?.thinkMs], [[], true, 0]);
  }
});
