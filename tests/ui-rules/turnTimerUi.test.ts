// The turn's own clock, and the two controls that read it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  passKeyOf,
  keysShown,
  turnTimerActive,
  urgentThresholdSeconds,
  pulseRepeats,
  CLOCK_RUNNING_OUT_SECONDS,
  turnPresentation,
  chipDrawsSeconds,
} from "../../components/turnTimerUi.ts";
import { describeTableForA11y, type TableA11yStrings } from "../../components/tableA11y.ts";
import type { TFn } from "../../lib/i18n.ts";
import { TURN_POLICY, turnAction, underDeadline } from "../../lib/game/turnSchedule.ts";
import { scanSources, sourcesUnder } from "../helpers/sourceScan.ts";
import path from "node:path";
import { readFileSync } from "node:fs";

const root = path.resolve(import.meta.dirname, "..", "..");


describe("passKeyOf", () => {
  test("you may pass when answering someone else's combination", () => {
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: false, exchangeOpen: false }), "pass");
  });

  test("leading a round is compulsory — the press is refused", () => {
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: true, exchangeOpen: false }), "lead");
  });

  test("not your turn, or already out: idle, even on a new trick", () => {
    assert.equal(passKeyOf({ isMyTurn: false, isFinished: false, isNewTrick: false, exchangeOpen: false }), "idle");
    assert.equal(passKeyOf({ isMyTurn: false, isFinished: false, isNewTrick: true, exchangeOpen: false }), "idle");
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: true, isNewTrick: false, exchangeOpen: false }), "idle");
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: true, isNewTrick: true, exchangeOpen: false }), "idle");
  });

  test("the exchange takes no pass, so a press there is neither a pass nor the lead's refusal", () => {
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: true, exchangeOpen: true }), "idle");
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: false, exchangeOpen: true }), "idle");
    assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: true, exchangeOpen: false }), "lead");
  });

  test("on the viewer's turn the key is the turn's own action: a give takes no pass, a lead refuses one", () => {
    const facts = [true, false].flatMap((exchangeOpen) => [true, false].map((leading) => ({ exchangeOpen, leading })));
    const want = { give: "idle", lead: "lead", follow: "pass" } as const;
    for (const f of facts) {
      assert.equal(passKeyOf({ isMyTurn: true, isFinished: false, isNewTrick: f.leading, exchangeOpen: f.exchangeOpen }), want[turnAction(f)]);
    }
  });
});

describe("keysShown", () => {
  const base = { roundOver: false, isFinished: false, exchangeOpen: false, isNewTrick: false, matchOnTable: false };

  test("both keys and the hand while a round is being played", () => {
    assert.deepEqual(keysShown(base), { passa: true, gioca: true, hand: true });
  });

  test("the exchange keeps GIOCA, which confirms the give, and drops PASSA, which does nothing there", () => {
    assert.deepEqual(keysShown({ ...base, exchangeOpen: true }), { passa: false, gioca: true, hand: true });
  });

  test("under a round's result neither key does anything; under the match board the hand goes too", () => {
    assert.deepEqual(keysShown({ ...base, roundOver: true }), { passa: false, gioca: false, hand: true });
    assert.deepEqual(keysShown({ ...base, roundOver: true, matchOnTable: true }), { passa: false, gioca: false, hand: false });
  });

  test("once the viewer is out, neither key has anything left to do", () => {
    assert.deepEqual(keysShown({ ...base, isFinished: true }), { passa: false, gioca: false, hand: true });
  });
});

describe("turnTimerActive", () => {
  const base = {
    isMyTurn: true,
    isFinished: false,
    roundOver: false,
    exchangeHolds: false,
  };

  test("runs while answering a combination on your turn", () => {
    assert.equal(turnTimerActive(base), true);
  });

  test("never during the exchange, after the game, or when it is not your turn", () => {
    assert.equal(turnTimerActive({ ...base, exchangeHolds: true }), false);
    assert.equal(turnTimerActive({ ...base, roundOver: true }), false);
    assert.equal(turnTimerActive({ ...base, isMyTurn: false }), false);
    assert.equal(turnTimerActive({ ...base, isFinished: true }), false);
  });

  test("a lifted announcement hold never overrides the harder stops", () => {
    assert.equal(turnTimerActive({ ...base, exchangeHolds: true, announcementHolds: false }), false);
  });

  test("an announcement holding the table stops a clock this client owns", () => {
    // The floor: without the hold the same case runs, so this is about the
    // hold and not about some other stop already covering it.
    assert.equal(turnTimerActive(base), true);
    assert.equal(
      turnTimerActive({ ...base, announcementHolds: true }),
      false
    );
  });

  test("…and the caller says so, because a pause a server is not keeping is a lie", () => {
    // Online the deadline is the server's: `turnPresentation` holds only an
    // offline table, so the hold never reaches here and the clock keeps running.
    assert.equal(
      turnTimerActive({ ...base, announcementHolds: false }),
      true
    );
  });
});


describe("urgentThresholdSeconds", () => {
  test("a short clock turns red well before the last five seconds", () => {
    // 20s: five seconds' warning on a clock that short arrives too late to
    // choose a card with.
    assert.equal(urgentThresholdSeconds(20), 8);
    assert.ok(urgentThresholdSeconds(20) > CLOCK_RUNNING_OUT_SECONDS);
  });

  test("a longer clock warns proportionally, not identically", () => {
    assert.equal(urgentThresholdSeconds(30), 12);
  });

  test("a very short clock never warns later than the audible tick", () => {
    assert.equal(urgentThresholdSeconds(6), CLOCK_RUNNING_OUT_SECONDS);
    assert.equal(urgentThresholdSeconds(0), CLOCK_RUNNING_OUT_SECONDS);
  });

  test("the threshold is a whole number of seconds — the countdown is integer", () => {
    for (const clock of [7, 13, 20, 25, 30, 45]) {
      assert.equal(urgentThresholdSeconds(clock) % 1, 0, `clock ${clock}`);
    }
  });
});

describe("pulseRepeats", () => {
  test("a clock already out of time arms no pulse, since a count of 0 would repeat forever", () => {
    assert.equal(pulseRepeats(4000, 0), 0);
  });

  test("counts a beat a second across the urgent stretch, rounding a partial beat up", () => {
    assert.equal(pulseRepeats(4000, 10_000), 4);
    assert.equal(pulseRepeats(4000, 2500), 3);
    assert.equal(pulseRepeats(4000, 1), 1);
  });
});

/**
 * The turn chip over every input it reads. `viewerOnMove` is the shown turn being the
 * viewer's, still holding cards; a row with it set while the round is over or dealing is
 * left out, since the chip and the screen reader then read it as false.
 *
 * [roundOver, matchOver, dealing, viewerOnMove, exchangeChip, chip, spoken, lit, a11y]
 */
type Bit = 0 | 1;
const TURN_TABLE: [Bit, Bit, Bit, Bit, Bit, string, string, Bit, string][] = [
  [0, 0, 0, 0, 0, "gameShared.turnOf(Ana)", "gameTable.a11yTurnOf(Ana)", 0, "a11y.turnOf(Ana)"],
  [0, 0, 0, 0, 1, "CHIP", "CHIP", 1, "a11y.give(L)"],
  [0, 0, 0, 1, 0, "gameShared.yourTurn", "gameTable.a11yYourTurn", 1, "a11y.yourTurn"],
  [0, 0, 0, 1, 1, "CHIP", "CHIP", 1, "a11y.give(L)"],
  [0, 0, 1, 0, 0, "gameShared.dealing", "gameTable.a11yDealing", 0, "a11y.dealing"],
  [0, 0, 1, 0, 1, "CHIP", "CHIP", 1, "a11y.dealing"],
  [0, 1, 0, 0, 0, "gameShared.turnOf(Ana)", "gameTable.a11yTurnOf(Ana)", 0, "a11y.turnOf(Ana)"],
  [0, 1, 0, 0, 1, "CHIP", "CHIP", 1, "a11y.give(L)"],
  [0, 1, 0, 1, 0, "gameShared.yourTurn", "gameTable.a11yYourTurn", 1, "a11y.yourTurn"],
  [0, 1, 0, 1, 1, "CHIP", "CHIP", 1, "a11y.give(L)"],
  [0, 1, 1, 0, 0, "gameShared.dealing", "gameTable.a11yDealing", 0, "a11y.dealing"],
  [0, 1, 1, 0, 1, "CHIP", "CHIP", 1, "a11y.dealing"],
  [1, 0, 0, 0, 0, "gameShared.roundOver", "gameTable.a11yRoundOver", 0, "a11y.roundOver"],
  [1, 0, 0, 0, 1, "CHIP", "CHIP", 1, "a11y.roundOver"],
  [1, 0, 1, 0, 0, "gameShared.roundOver", "gameTable.a11yRoundOver", 0, "a11y.roundOver"],
  [1, 0, 1, 0, 1, "CHIP", "CHIP", 1, "a11y.roundOver"],
  [1, 1, 0, 0, 0, "gameShared.matchOver", "gameTable.a11yMatchOver", 0, "a11y.matchOver"],
  [1, 1, 0, 0, 1, "CHIP", "CHIP", 1, "a11y.matchOver"],
  [1, 1, 1, 0, 0, "gameShared.matchOver", "gameTable.a11yMatchOver", 0, "a11y.matchOver"],
  [1, 1, 1, 0, 1, "CHIP", "CHIP", 1, "a11y.matchOver"],
];

/**
 * Both timer questions over every input they read: `c` the viewer's chip counts down,
 * `s` the ring on the seat on move sweeps.
 *
 * Bits: isMyTurn, isFinished, isNewTrick, roundOver, exchangeOpen, online, holdingForStart.
 * Offline owns its deadline and pauses it for an announcement; online never does (the server's AFK window runs on).
 */
const CLOCK_TABLE: string[] = [
  "0000000:-s 0000001:-- 0000010:-s 0000011:-s 0000100:-- 0000101:-- 0000110:-s 0000111:-s",
  "0001000:-- 0001001:-- 0001010:-- 0001011:-- 0001100:-- 0001101:-- 0001110:-- 0001111:--",
  "0010000:-s 0010001:-- 0010010:-s 0010011:-s 0010100:-- 0010101:-- 0010110:-s 0010111:-s",
  "0011000:-- 0011001:-- 0011010:-- 0011011:-- 0011100:-- 0011101:-- 0011110:-- 0011111:--",
  "0100000:-s 0100001:-- 0100010:-s 0100011:-s 0100100:-- 0100101:-- 0100110:-s 0100111:-s",
  "0101000:-- 0101001:-- 0101010:-- 0101011:-- 0101100:-- 0101101:-- 0101110:-- 0101111:--",
  "0110000:-s 0110001:-- 0110010:-s 0110011:-s 0110100:-- 0110101:-- 0110110:-s 0110111:-s",
  "0111000:-- 0111001:-- 0111010:-- 0111011:-- 0111100:-- 0111101:-- 0111110:-- 0111111:--",
  "1000000:cs 1000001:-- 1000010:cs 1000011:cs 1000100:-- 1000101:-- 1000110:cs 1000111:cs",
  "1001000:-- 1001001:-- 1001010:-- 1001011:-- 1001100:-- 1001101:-- 1001110:-- 1001111:--",
  "1010000:-s 1010001:-- 1010010:cs 1010011:cs 1010100:-- 1010101:-- 1010110:cs 1010111:cs",
  "1011000:-- 1011001:-- 1011010:-- 1011011:-- 1011100:-- 1011101:-- 1011110:-- 1011111:--",
  "1100000:-s 1100001:-- 1100010:-s 1100011:-s 1100100:-- 1100101:-- 1100110:-s 1100111:-s",
  "1101000:-- 1101001:-- 1101010:-- 1101011:-- 1101100:-- 1101101:-- 1101110:-- 1101111:--",
  "1110000:-s 1110001:-- 1110010:-s 1110011:-s 1110100:-- 1110101:-- 1110110:-s 1110111:-s",
  "1111000:-- 1111001:-- 1111010:-- 1111011:-- 1111100:-- 1111101:-- 1111110:-- 1111111:--",
];
const clockRows = CLOCK_TABLE.flatMap((line) => line.split(" ")).map((cell) => {
  const [bits, answer] = cell.split(":");
  const [isMyTurn, isFinished, isNewTrick, roundOver, exchangeOpen, online, holdingForStart] = [...bits].map(
    (b) => b === "1"
  );
  return { isMyTurn, isFinished, isNewTrick, roundOver, exchangeOpen, online, holdingForStart, answer };
});

const fakeT = ((key: string, params?: Record<string, unknown>) => (params ? `${key}(${params.name})` : key)) as TFn;
const a11yFirst: TableA11yStrings = {
  yourTurn: "a11y.yourTurn",
  turnOf: (name) => `a11y.turnOf(${name})`,
  emptyTable: "",
  youPlayed: () => "",
  playerPlayed: () => "",
  opponentCardCount: () => "",
  yourCardCount: () => "",
  exchangeGiveCard: (name) => `a11y.give(${name})`,
  exchangeWaitForCard: (name) => `a11y.wait(${name})`,
  roundOver: "a11y.roundOver",
  matchOver: "a11y.matchOver",
  dealing: "a11y.dealing",
};

describe("the turn chip and its clocks", () => {
  test("the tables cover every input", () => {
    assert.equal(TURN_TABLE.length, 20);
    assert.equal(new Set(TURN_TABLE.map((r) => r.slice(0, 5).join(""))).size, 20);
    assert.equal(clockRows.length, 128);
    assert.equal(new Set(clockRows.map((r) => JSON.stringify(r))).size, 128);
  });

  for (const [roundOver, matchOver, dealing, viewerOnMove, exchange, , , , a11y] of TURN_TABLE) {
    test(`a11y for ${[roundOver, matchOver, dealing, viewerOnMove, exchange].join("")}`, () => {
      const said = describeTableForA11y(
        {
          isMyTurn: viewerOnMove === 1,
          currentTurnName: "Ana",
          myCardCount: 0,
          lastPlay: null,
          opponents: [],
          roundOver: roundOver === 1,
          matchOver: matchOver === 1,
          dealing: dealing === 1,
          exchange: exchange
            ? { open: true, viewerIsWinner: true, viewerIsLoser: false, winnerName: "W", loserName: "L" }
            : undefined,
        },
        a11yFirst
      );
      assert.equal(said.split(" ")[0], a11y);
    });
  }

  const base = {
    onMoveName: "Ana",
    roundOver: false,
    matchOver: false,
    dealing: false,
    shownTurnIsMine: false,
    exchange: { chip: null, choiceOpen: false, viewerIsWinner: false, open: false, winnerSeat: null },
    isMyTurn: false,
    isFinished: false,
    isNewTrick: false,
    shownTurnSeat: 0,
    isBot: (_seat: number) => false,
    holdingForStart: false,
    held: false,
    turnToken: "tok",
    t: fakeT,
  };

  for (const [roundOver, matchOver, dealing, viewerOnMove, exchange, chip, spoken, lit] of TURN_TABLE) {
    test(`chip for ${[roundOver, matchOver, dealing, viewerOnMove, exchange].join("")}`, () => {
      const shown = turnPresentation({
        ...base,
        roundOver: roundOver === 1,
        matchOver: matchOver === 1,
        dealing: dealing === 1,
        shownTurnIsMine: viewerOnMove === 1,
        exchange: exchange ? { chip: "CHIP", choiceOpen: true, viewerIsWinner: true, open: true, winnerSeat: null } : base.exchange,
      }).chip;
      assert.deepEqual(shown, { text: chip, spoken, lit: lit === 1 });
    });
  }

  test("a viewer gone out is not on move, and the count is drawn while the deal flies", () => {
    const out = turnPresentation({ ...base, shownTurnIsMine: true, isFinished: true });
    assert.deepEqual([out.chip.text, out.chip.lit, out.clock.revealed], ["gameShared.turnOf(Ana)", false, false]);
    const dealing = turnPresentation({ ...base, shownTurnIsMine: true, dealing: true });
    assert.deepEqual([dealing.chip.text, dealing.chip.lit, dealing.clock.revealed], ["gameShared.dealing", false, true]);
  });

  test("an exchange chip lights only for the winner whose choice is open", () => {
    for (const [choiceOpen, viewerIsWinner] of [[false, true], [true, false], [false, false]]) {
      const shown = turnPresentation({ ...base, shownTurnIsMine: true, exchange: { chip: "CHIP", choiceOpen, viewerIsWinner, open: true, winnerSeat: null } });
      assert.equal(shown.chip.lit, false);
    }
  });

  test("both timer questions", () => {
    for (const r of clockRows) {
      const shown = turnPresentation({
        ...base,
        roundOver: r.roundOver,
        exchange: { ...base.exchange, open: r.exchangeOpen },
        timer: { seconds: 20, table: r.online ? "online" : "offline" },
        isMyTurn: r.isMyTurn,
        isFinished: r.isFinished,
        isNewTrick: r.isNewTrick,
        holdingForStart: r.holdingForStart,
      });
      assert.equal(`${shown.clock.active ? "c" : "-"}${shown.seatClock ? "s" : "-"}`, r.answer, JSON.stringify(r));
    }
  });

  test("the clock's seat is the exchange winner while the exchange is open online, and nobody offline", () => {
    for (const [table, expected] of [["online", 2], ["offline", null]] as const) {
      const shown = turnPresentation({
        ...base,
        exchange: { ...base.exchange, open: true, winnerSeat: 2 },
        shownTurnSeat: null,
        timer: { seconds: 20, table },
      });
      assert.equal(shown.clockSeat, expected, table);
    }
    const turn = turnPresentation({ ...base, shownTurnSeat: 1, timer: { seconds: 20, table: "online" } });
    assert.equal(turn.clockSeat, 1, "outside the exchange it is the seat the table shows on move");
    assert.equal(turnPresentation({ ...base, shownTurnSeat: 1 }).clockSeat, null);
  });

  test("a bot or vacated seat has no deadline online, so it draws no ring, in the exchange or out of it", () => {
    const bots = { isBot: (seat: number) => seat === 2 };
    const exchange = { ...base.exchange, open: true, winnerSeat: 2 };
    const botWinner = turnPresentation({ ...base, ...bots, exchange, shownTurnSeat: null, timer: { seconds: 20, table: "online" } });
    assert.deepEqual([botWinner.clockSeat, botWinner.seatClock], [null, false]);
    const human = turnPresentation({ ...base, ...bots, exchange: { ...exchange, winnerSeat: 1 }, shownTurnSeat: null, timer: { seconds: 20, table: "online" } });
    assert.equal(human.clockSeat, 1);
    const botTurn = turnPresentation({ ...base, ...bots, shownTurnSeat: 2, timer: { seconds: 20, table: "online" } });
    assert.equal(botTurn.clockSeat, null);
  });

  test("the chip and the server read one decision: underDeadline", () => {
    for (const table of ["online", "offline"] as const) {
      for (const action of ["give", "lead", "follow"] as const) {
        assert.equal(underDeadline(table, action, true), false, `a bot ${table} ${action}`);
        assert.equal(underDeadline(table, action, false), TURN_POLICY[table][action].timed);
      }
    }
  });

  test("with no timer, neither clock runs", () => {
    const shown = turnPresentation({ ...base, shownTurnIsMine: true, isMyTurn: true });
    assert.equal(shown.clock.active, false);
    assert.equal(shown.seatClock, false);
  });

  test("the chip's clock and the ring restart on the same key, and hold together", () => {
    const shown = turnPresentation({
      ...base,
      shownTurnIsMine: true,
      isMyTurn: true,
      held: true,
      timer: { seconds: 20, resetKey: "re", table: "online" },
    });
    assert.equal(shown.seatClock, true);
    assert.deepEqual([shown.window.resetKey, shown.window.running, shown.window.held], ["tok|re", true, true]);
    assert.equal(shown.clock.revealed, true);
  });

  test("a lead offline runs the window, which only an active chip's turn lets expire", () => {
    const onExpire = () => {};
    const lead = turnPresentation({ ...base, isMyTurn: true, isNewTrick: true, timer: { seconds: 20, table: "offline", onExpire } });
    assert.deepEqual([lead.clock.active, lead.window.running, lead.window.onExpire], [false, true, undefined]);
    const answer = turnPresentation({ ...base, isMyTurn: true, timer: { seconds: 20, table: "offline", onExpire } });
    assert.deepEqual([answer.clock.active, answer.window.running, answer.window.onExpire], [true, true, onExpire]);
  });

  test("the next-round vote takes the chip's countdown, which nothing holds and nothing expires", () => {
    const onExpire = () => {};
    const shown = turnPresentation({
      ...base,
      roundOver: true,
      held: true,
      timer: { seconds: 20, table: "offline", onExpire },
      vote: { seconds: 30, resetKey: "v1", voted: false },
    });
    assert.deepEqual(shown.clock, { active: true, revealed: true, warns: true });
    assert.deepEqual(shown.window, { seconds: 30, resetKey: "vote|v1", running: true, held: false });
  });

  test("a vote the viewer has cast still counts down, and no longer warns", () => {
    const shown = turnPresentation({ ...base, roundOver: true, vote: { seconds: 30, resetKey: "v1", voted: true } });
    assert.deepEqual(shown.clock, { active: true, revealed: true, warns: false });
  });

  test("a turn's clock always warns: only a cast vote's does not", () => {
    for (const isMyTurn of [true, false]) {
      const { clock } = turnPresentation({ ...base, shownTurnIsMine: isMyTurn, isMyTurn, timer: { seconds: 20, table: "online" } });
      assert.equal(clock.warns, true);
    }
  });

  test("the chip's clock on a lead and on an answer is the table's TURN_POLICY", () => {
    for (const table of ["online", "offline"] as const) {
      for (const [isNewTrick, action] of [[true, "lead"], [false, "follow"]] as const) {
        const shown = turnPresentation({ ...base, shownTurnIsMine: true, isMyTurn: true, isNewTrick, timer: { seconds: 20, table } });
        assert.equal(shown.clock.active, TURN_POLICY[table][action].timed, `${table} ${action}`);
      }
    }
  });

  test("the keys count down only the viewer's own deadline: never a seat's, an untimed lead's or a vote's", () => {
    const mine = { ...base, shownTurnIsMine: true, isMyTurn: true, timer: { seconds: 30, table: "offline" as const } };
    assert.equal(turnPresentation(mine).keyClock, true, "a timed follow");
    assert.equal(turnPresentation({ ...mine, isNewTrick: true }).keyClock, false, "an offline lead has no deadline");
    assert.equal(turnPresentation({ ...mine, shownTurnIsMine: false, isMyTurn: false, shownTurnSeat: 1 }).keyClock, false, "a seat's turn");
    assert.equal(turnPresentation({ ...mine, vote: { seconds: 10, resetKey: "v", voted: false } }).clock.active, true, "the floor: a vote runs the chip");
    assert.equal(turnPresentation({ ...mine, vote: { seconds: 10, resetKey: "v", voted: false } }).keyClock, false, "a vote");
    assert.equal(turnPresentation({ ...mine, timer: undefined }).keyClock, false, "no clock at all");
  });

  test("the chip draws the seconds only where the keys do not: one count on screen at a time", () => {
    const mine = { ...base, shownTurnIsMine: true, isMyTurn: true, timer: { seconds: 30, table: "offline" as const } };
    const keyed = turnPresentation(mine);
    assert.deepEqual([keyed.keyClock, keyed.clock.revealed, chipDrawsSeconds(keyed)], [true, true, false]);
    const lead = turnPresentation({ ...mine, timer: { seconds: 30, table: "online" as const }, isNewTrick: true });
    assert.equal(chipDrawsSeconds(lead), lead.clock.revealed && !lead.keyClock);
    const vote = turnPresentation({ ...mine, roundOver: true, vote: { seconds: 10, resetKey: "v", voted: false } });
    assert.deepEqual([vote.keyClock, chipDrawsSeconds(vote)], [false, true]);
    const seat = turnPresentation({ ...mine, shownTurnIsMine: false, isMyTurn: false, shownTurnSeat: 1 });
    assert.equal(chipDrawsSeconds(seat), false, "a seat's turn draws no count in the chip");
    const table = readFileSync(path.join(root, "components/GameTable.tsx"), "utf8");
    assert.match(table, /countDrawn=\{chipDrawsSeconds\(turn\)\}/, "the chip is told by turnTimerUi whether to draw its count");
  });

  test("the give row is the policy's too: offline it has no deadline, online it has one the chip counts down", () => {
    for (const table of ["online", "offline"] as const) {
      const shown = turnPresentation({ ...base, shownTurnIsMine: true, isMyTurn: true, isNewTrick: true, exchange: { ...base.exchange, open: true }, timer: { seconds: 20, table } });
      assert.equal(shown.clock.active, TURN_POLICY[table].give.timed, `${table} give`);
      assert.equal(turnAction({ exchangeOpen: true, leading: true }), "give");
    }
    assert.equal(turnAction({ exchangeOpen: false, leading: true }), "lead");
    assert.equal(turnAction({ exchangeOpen: false, leading: false }), "follow");
  });

  test("no table states its own lead clock: each names its table and the policy answers", () => {
    const callers = sourcesUnder(root, ["app", "context"]).filter(([, text]) => /turnTimer/.test(text));
    assert.ok(callers.length >= 2, `found only ${callers.map(([f]) => f).join(", ")}`);
    assert.deepEqual(scanSources(/includeNewTrick\s*:/g, callers), []);
  });
});
