// What a screen reader is told the table currently shows.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { announceTable, describeTableForA11y, type TableA11yStrings, type TableNews } from "../../components/tableA11y.ts";


// Stand-in for the strings GameTable.tsx would build via t()/tn() — every
// phrase carries a distinctive marker so assertions can pin exactly which
// sentence fired without depending on real copy.
const a11yStrings: TableA11yStrings = {
  yourTurn: "YOUR_TURN",
  turnOf: (name) => `TURN_OF(${name})`,
  emptyTable: "EMPTY_TABLE",
  youPlayed: (label) => `YOU_PLAYED(${label})`,
  playerPlayed: (name, label) => `PLAYED(${name},${label})`,
  playerPassed: (name) => `PASSED(${name})`,
  opponentCardCount: (name, count) => `OPP(${name}=${count})`,
  yourCardCount: (count) => `YOU=${count}`,
  exchangeGiveCard: (loserName) => `EXCHANGE_GIVE(${loserName})`,
  exchangeWaitForCard: (winnerName) => `EXCHANGE_WAIT(${winnerName})`,
  roundOver: "ROUND_OVER",
  matchOver: "MATCH_OVER",
  dealing: "DEALING",
};

describe("describeTableForA11y", () => {
  test("a round that is over, still on the table, names nobody on move", () => {
    const base = { currentTurnName: "Ana", myCardCount: 0, lastPlay: null, opponents: [], roundOver: true };
    for (const isMyTurn of [true, false]) {
      const text = describeTableForA11y({ ...base, isMyTurn }, a11yStrings);
      assert.ok(text.startsWith("ROUND_OVER"), text);
      assert.doesNotMatch(text, /YOUR_TURN|TURN_OF/);
    }
  });

  test("the match's last round names the match's end, not the round's", () => {
    const base = { isMyTurn: false, currentTurnName: "Ana", myCardCount: 0, lastPlay: null, opponents: [] };
    const over = describeTableForA11y({ ...base, roundOver: true, matchOver: true }, a11yStrings);
    assert.ok(over.startsWith("MATCH_OVER"), over);
    assert.doesNotMatch(over, /ROUND_OVER/);
    assert.ok(describeTableForA11y({ ...base, roundOver: true, matchOver: false }, a11yStrings).startsWith("ROUND_OVER"));
  });

  test("a deal still in the air names nobody on move", () => {
    const base = { currentTurnName: "Ana", myCardCount: 13, lastPlay: null, opponents: [], dealing: true };
    for (const isMyTurn of [true, false]) {
      const text = describeTableForA11y({ ...base, isMyTurn }, a11yStrings);
      assert.ok(text.startsWith("DEALING"), text);
      assert.doesNotMatch(text, /YOUR_TURN|TURN_OF/);
    }
  });

  test("the brief's example: viewer's turn, one opponent, matches both name and count", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: true,
        currentTurnName: "",
        myCardCount: 7,
        lastPlay: { label: "coppia di 8", byViewer: false, byName: "Ana" },
        opponents: [{ name: "Ana", cardCount: 3 }],
      },
      a11yStrings
    );
    assert.match(text, /Ana/);
    assert.match(text, /3/);
  });

  test("whoever only watches is told of every seat and of no hand of their own", () => {
    const text = describeTableForA11y(
      { isMyTurn: false, currentTurnName: "Ana", myCardCount: null, lastPlay: null, opponents: [{ name: "Ana", cardCount: 3 }, { name: "Ben", cardCount: 9 }] },
      a11yStrings
    );
    assert.match(text, /OPP\(Ana=3\).*OPP\(Ben=9\)/);
    assert.doesNotMatch(text, /YOU=/);
  });

  test("whose turn leads the description, and it differs for the viewer vs someone else", () => {
    const base = {
      myCardCount: 5,
      lastPlay: null,
      opponents: [] as { name: string; cardCount: number }[],
    };
    const mine = describeTableForA11y({ ...base, isMyTurn: true, currentTurnName: "Ana" }, a11yStrings);
    assert.ok(mine.startsWith("YOUR_TURN"));

    const theirs = describeTableForA11y({ ...base, isMyTurn: false, currentTurnName: "Ana" }, a11yStrings);
    assert.ok(theirs.startsWith("TURN_OF(Ana)"));
  });

  test("an empty table (nobody has led the round yet) says so instead of naming a play", () => {
    const text = describeTableForA11y(
      { isMyTurn: true, currentTurnName: "", myCardCount: 10, lastPlay: null, opponents: [] },
      a11yStrings
    );
    assert.match(text, /EMPTY_TABLE/);
    assert.doesNotMatch(text, /PLAYED/);
  });

  test("the viewer's own last play reads differently from an opponent's", () => {
    const mine = describeTableForA11y(
      {
        isMyTurn: false,
        currentTurnName: "Ana",
        myCardCount: 6,
        lastPlay: { label: "tris di re", byViewer: true, byName: "" },
        opponents: [],
      },
      a11yStrings
    );
    assert.match(mine, /YOU_PLAYED\(tris di re\)/);

    const theirs = describeTableForA11y(
      {
        isMyTurn: false,
        currentTurnName: "Ana",
        myCardCount: 6,
        lastPlay: { label: "tris di re", byViewer: false, byName: "Ana" },
        opponents: [],
      },
      a11yStrings
    );
    assert.match(theirs, /PLAYED\(Ana,tris di re\)/);
  });

  test("multiple opponents with different counts are each named, in the order given", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: true,
        currentTurnName: "",
        myCardCount: 9,
        lastPlay: null,
        opponents: [
          { name: "Ana", cardCount: 12 },
          { name: "Bes", cardCount: 1 },
          { name: "Cel", cardCount: 7 },
        ],
      },
      a11yStrings
    );
    assert.match(text, /OPP\(Ana=12\)/);
    assert.match(text, /OPP\(Bes=1\)/);
    assert.match(text, /OPP\(Cel=7\)/);
    // Order: Ana before Bes before Cel.
    assert.ok(text.indexOf("Ana=12") < text.indexOf("Bes=1"));
    assert.ok(text.indexOf("Bes=1") < text.indexOf("Cel=7"));
  });

  test("opponent counts and the viewer's own count both appear, own count last", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: true,
        currentTurnName: "",
        myCardCount: 4,
        lastPlay: null,
        opponents: [{ name: "Ana", cardCount: 2 }],
      },
      a11yStrings
    );
    assert.ok(text.indexOf("OPP(Ana=2)") < text.indexOf("YOU=4"));
    assert.ok(text.endsWith("YOU=4"));
  });

  test("exchange phase: the viewer who won is told to give, not asked whose turn it is", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: false,
        currentTurnName: "Ana",
        myCardCount: 13,
        lastPlay: null,
        opponents: [],
        exchange: {
          open: true,
          viewerIsWinner: true,
          viewerIsLoser: false,
          winnerName: "",
          loserName: "Dea",
        },
      },
      a11yStrings
    );
    assert.match(text, /^EXCHANGE_GIVE\(Dea\)/);
    assert.doesNotMatch(text, /YOUR_TURN|TURN_OF/);
  });

  test("exchange phase: the viewer who lost is told they are waiting", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: false,
        currentTurnName: "Ana",
        myCardCount: 14,
        lastPlay: null,
        opponents: [],
        exchange: {
          open: true,
          viewerIsWinner: false,
          viewerIsLoser: true,
          winnerName: "Ana",
          loserName: "",
        },
      },
      a11yStrings
    );
    assert.match(text, /^EXCHANGE_WAIT\(Ana\)/);
  });

  test("exchange phase: a bystander gets the ordinary turn sentence, not an exchange one", () => {
    const text = describeTableForA11y(
      {
        isMyTurn: false,
        currentTurnName: "Ana",
        myCardCount: 8,
        lastPlay: null,
        opponents: [],
        exchange: {
          open: true,
          viewerIsWinner: false,
          viewerIsLoser: false,
          winnerName: "Ana",
          loserName: "Dea",
        },
      },
      a11yStrings
    );
    assert.match(text, /^TURN_OF\(Ana\)/);
    assert.doesNotMatch(text, /EXCHANGE/);
  });
});

describe("announceTable", () => {
  const you = { name: "Me", isViewer: true, cardCount: 9 };
  const ana = (cardCount = 9) => ({ name: "Ana", isViewer: false, cardCount });
  const played = (label: string, byViewer = false) => ({ label, byViewer, byName: byViewer ? "Me" : "Ana" });
  const at = (over: Partial<TableNews>): TableNews => ({
    isMyTurn: false,
    currentTurnName: "Besi",
    myCardCount: 9,
    lastPlay: played("8s"),
    opponents: [{ name: "Ana", cardCount: 9 }, { name: "Besi", cardCount: 9 }],
    move: { seq: 4, kind: "play", seat: 1 },
    viewerSeat: 0,
    mover: ana(),
    ...over,
  });
  const before = at({ move: { seq: 3, kind: "play", seat: 0 }, mover: you, currentTurnName: "Ana", lastPlay: played("6s", true) });

  const moves: [string, TableNews, string][] = [
    ["an opponent's play, and who is next", at({}), "PLAYED(Ana,8s) TURN_OF(Besi)"],
    ["their count once it is low", at({ mover: ana(2) }), "PLAYED(Ana,8s) OPP(Ana=2) TURN_OF(Besi)"],
    ["no count for a hand just emptied", at({ mover: ana(0) }), "PLAYED(Ana,8s) TURN_OF(Besi)"],
    ["your own play", at({ mover: you, lastPlay: played("8s", true) }), "YOU_PLAYED(8s) TURN_OF(Besi)"],
    ["a pass, without repeating the pile", at({ move: { seq: 4, kind: "pass", seat: 1, closedTrick: false }, lastPlay: before.lastPlay }), "PASSED(Ana) TURN_OF(Besi)"],
    ["the pass that clears the table", at({ move: { seq: 4, kind: "pass", seat: 1, closedTrick: true }, lastPlay: null, isMyTurn: true }), "PASSED(Ana) EMPTY_TABLE YOUR_TURN"],
    ["your own pass by the turn alone: the float says it", at({ move: { seq: 4, kind: "pass", seat: 0, closedTrick: false }, mover: you, lastPlay: before.lastPlay }), "TURN_OF(Besi)"],
    ["the play that ends the round", at({ roundOver: true }), "PLAYED(Ana,8s) ROUND_OVER"],
    ["nothing when nothing changed", { ...before }, ""],
    ["only the turn when only the turn changed", { ...before, isMyTurn: true }, "YOUR_TURN"],
    ["where the table stands after a catch-up", at({ move: { seq: 9, kind: "play", seat: 1 } }), "TURN_OF(Besi) PLAYED(Ana,8s)"],
    ["where the table stands after a rewind", at({ move: { seq: 1, kind: "play", seat: 1 } }), "TURN_OF(Besi) PLAYED(Ana,8s)"],
    ["where the table stands for the player who takes the device", { ...before, viewerSeat: 1, isMyTurn: true }, "YOUR_TURN YOU_PLAYED(6s)"],
  ];
  for (const [what, next, said] of moves) {
    test(`says ${what}`, () => assert.equal(announceTable(before, next, a11yStrings).text, said));
  }

  test("the viewer's turn repeats every move since their last, and the next one starts afresh", () => {
    const besi = { name: "Besi", isViewer: false, cardCount: 9 };
    const first = at({});
    const second = at({ move: { seq: 5, kind: "pass", seat: 2, closedTrick: false }, mover: besi, isMyTurn: true });
    const one = announceTable(before, first, a11yStrings, ["OLD"]);
    assert.equal(one.text, "PLAYED(Ana,8s) TURN_OF(Besi)");
    const two = announceTable(first, second, a11yStrings, announceTable(before, first, a11yStrings).since);
    assert.equal(two.text, "PLAYED(Ana,8s) PASSED(Besi) YOUR_TURN");
    assert.deepEqual(two.since, []);
    const mine = at({ move: { seq: 6, kind: "play", seat: 0 }, mover: you, lastPlay: played("9s", true), currentTurnName: "Ana" });
    assert.deepEqual(announceTable(second, mine, a11yStrings, two.since).since, []);
  });

  test("a turn a standing pass will answer is not called, nor given to anyone else, until the pass is lifted", () => {
    const answered = at({ isMyTurn: true, turnAnswered: true, currentTurnName: "Me" });
    const quiet = announceTable(before, answered, a11yStrings);
    assert.equal(quiet.text, "PLAYED(Ana,8s)");
    assert.equal(announceTable(answered, { ...answered, turnAnswered: false }, a11yStrings, quiet.since).text, "YOUR_TURN");
  });

  test("says where the table stands on arrival", () => {
    assert.equal(announceTable(null, at({}), a11yStrings).text, "TURN_OF(Besi) PLAYED(Ana,8s)");
    assert.equal(announceTable(null, at({ lastPlay: null, isMyTurn: true }), a11yStrings).text, "YOUR_TURN");
  });
});
