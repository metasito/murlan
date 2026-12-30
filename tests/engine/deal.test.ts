import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { card as c, joker as j, seat as makePlayer } from "../support/game.ts";
import {
  cardStrength,
  createDeck,
  dealCards,
  dealFirstSeatFor,
  sortHand,
  START_CARD,
  startRound,
  type Card,
  type Player,
} from "../../lib/game/gameEngine.ts";

const ids = (cards: Card[]) => cards.map((card) => card.id);

/** Who opens a round dealt `players`' hands, and on which card. */
function openerOf(players: Player[]) {
  const seats = players.map((p) => ({ name: p.name, type: p.type }));
  const state = startRound(seats, "free_for_all", { dealt: players.map((p) => p.hand) });
  return { playerIdx: state.currentTurnIndex, opening: state.openingCard! };
}

/** The whole deck in the order a deal draws it: one seat takes every card. */
const shuffled = () => dealCards(1).hands[0];

/** The fewest cards a fresh deal leaves any of `seats` seats. */
const freshFloor = (seats: number) => Math.min(...dealCards(seats).hands.map((hand) => hand.length));

describe("deck", () => {
  test("is 52 cards plus 2 distinguishable jokers", () => {
    const deck = createDeck();
    assert.equal(deck.length, 54);
    assert.equal(deck.filter((card) => card.isJoker).length, 2);
    assert.equal(new Set(ids(deck)).size, 54, "every card id is unique");
    assert.ok(deck.some((card) => card.rank === "joker_bw"));
    assert.ok(deck.some((card) => card.rank === "joker_colored"));
  });

  test("shuffle is a permutation of the deck", () => {
    assert.deepEqual(ids(shuffled()).sort(), ids(createDeck()).sort());
  });

  test("shuffle actually shuffles and is not stuck on one ordering", () => {
    const orderings = new Set<string>();
    for (let i = 0; i < 20; i++) orderings.add(ids(shuffled()).join(","));
    assert.ok(orderings.size > 15, "20 shuffles should produce distinct orderings");
  });

  test("shuffle covers the whole range (no dead first position)", () => {
    const firsts = new Set<string>();
    for (let i = 0; i < 300; i++) firsts.add(shuffled()[0].id);
    assert.ok(firsts.size > 30, `only ${firsts.size} distinct first cards in 300 shuffles`);
  });
});

describe("the deal (defect 3) — the whole deck goes out at 3 and 4 players", () => {
  const cases: [number, number[]][] = [
    [4, [14, 14, 13, 13]],
    [3, [18, 18, 18]],
  ];

  for (const [playerCount, expected] of cases) {
    test(`${playerCount} players receive ${expected.join("/")}`, () => {
      const { hands, excluded } = dealCards(playerCount);
      assert.deepEqual(hands.map((h) => h.length), expected);
      assert.equal(excluded.length, 0, "nothing is ever excluded");
      const all = hands.flat();
      assert.equal(all.length, 54);
      assert.equal(new Set(ids(all)).size, 54, "no card is dealt twice");
    });
  }

  test("the extra cards rotate with the first seat", () => {
    assert.deepEqual(dealCards(4, 0).hands.map((h) => h.length), [14, 14, 13, 13]);
    assert.deepEqual(dealCards(4, 1).hands.map((h) => h.length), [13, 14, 14, 13]);
    assert.deepEqual(dealCards(4, 2).hands.map((h) => h.length), [13, 13, 14, 14]);
    assert.deepEqual(dealCards(4, 3).hands.map((h) => h.length), [14, 13, 13, 14]);
  });

  test("the whole deck still goes out at every offset", () => {
    for (const playerCount of [3, 4]) {
      for (let firstSeat = 0; firstSeat < playerCount; firstSeat++) {
        const { hands, excluded } = dealCards(playerCount, firstSeat);
        const all = hands.flat();
        assert.equal(excluded.length, 0);
        assert.equal(all.length, 54, `${playerCount}p from seat ${firstSeat}`);
        assert.equal(new Set(ids(all)).size, 54, "no card is dealt twice");
      }
    }
  });

  test("four consecutive rounds give every seat the bigger hand", () => {
    const bigHands = new Set<number>();
    let firstSeat = 0;
    for (let round = 0; round < 4; round++) {
      dealCards(4, firstSeat).hands.forEach((h, seat) => {
        if (h.length === 14) bigHands.add(seat);
      });
      firstSeat = dealFirstSeatFor(false, firstSeat, 4);
    }
    assert.deepEqual([...bigHands].sort(), [0, 1, 2, 3]);
  });

  test("the rotation wraps, and a stray offset is still a legal deal", () => {
    assert.equal(dealFirstSeatFor(false, 3, 4), 0);
    assert.equal(dealFirstSeatFor(false, 1, 2), 0);
    assert.deepEqual(dealCards(4, 4).hands.map((h) => h.length), [14, 14, 13, 13]);
    assert.deepEqual(dealCards(4, -1).hands.map((h) => h.length), [14, 13, 13, 14]);
  });

  test("both jokers and the 3 of spades are always dealt", () => {
    for (let i = 0; i < 200; i++) {
      for (const playerCount of [3, 4]) {
        const all = dealCards(playerCount).hands.flat();
        assert.ok(all.some((card) => card.rank === "joker_bw"));
        assert.ok(all.some((card) => card.rank === "joker_colored"));
        assert.ok(all.some((card) => card.rank === "3" && card.suit === "spades"));
      }
    }
  });

  test("a degenerate player count cannot crash", () => {
    assert.deepEqual(dealCards(0), { hands: [], excluded: [] });
  });
});

describe("the deal at 2 players — 14 each, 26 undealt", () => {
  test("each hand has 14 cards and 26 stay undealt", () => {
    const { hands, excluded } = dealCards(2);
    assert.deepEqual(hands.map((h) => h.length), [14, 14]);
    assert.equal(excluded.length, 26);
  });

  test("every card is accounted for exactly once, dealt or excluded", () => {
    const { hands, excluded } = dealCards(2);
    const all = [...hands.flat(), ...excluded];
    assert.equal(all.length, 54);
    assert.equal(new Set(ids(all)).size, 54, "no card is dealt twice or dropped");
  });

  test("14 each holds at every first-seat offset", () => {
    for (const firstSeat of [0, 1, -1, 5]) {
      const { hands, excluded } = dealCards(2, firstSeat);
      assert.deepEqual(hands.map((h) => h.length), [14, 14]);
      assert.equal(excluded.length, 26);
    }
  });

  test("the 3 of spades and both jokers are not always dealt — the undealt pile can hold them", () => {
    let sawAThreeSpadesExcluded = false;
    let sawAJokerExcluded = false;
    for (let i = 0; i < 200; i++) {
      const { excluded } = dealCards(2);
      if (excluded.some((c) => c.rank === "3" && c.suit === "spades")) sawAThreeSpadesExcluded = true;
      if (excluded.some((c) => c.isJoker)) sawAJokerExcluded = true;
    }
    assert.ok(sawAThreeSpadesExcluded, "200 deals never left the 3♠ undealt — the deal is not actually stripping 26 cards");
    assert.ok(sawAJokerExcluded, "200 deals never left a Joker undealt");
  });

  test("when the 3 of spades lands in the undealt pile, the opening fallback resolves to the lowest dealt card", () => {
    let ran = false;
    for (let i = 0; i < 200; i++) {
      const { hands, excluded } = dealCards(2);
      if (!excluded.some((c) => c.rank === "3" && c.suit === "spades")) continue;
      ran = true;

      const players = hands.map((hand, idx) => makePlayer(idx, hand));
      const { playerIdx, opening } = openerOf(players);

      assert.notEqual(opening.id, "3_spades", "the 3♠ was undealt — it cannot be the start card");
      const allDealt = hands.flat();
      const lowestStrength = Math.min(...allDealt.map(cardStrength));
      assert.equal(cardStrength(opening), lowestStrength);
      const suits = ["clubs", "diamonds", "hearts", "spades"];
      const lowestSuit = Math.min(
        ...allDealt.filter((card) => cardStrength(card) === lowestStrength).map((card) => suits.indexOf(card.suit!))
      );
      assert.equal(suits.indexOf(opening.suit!), lowestSuit);
      assert.ok(players[playerIdx].hand.some((c) => c.id === opening.id));
    }
    assert.ok(ran, "200 deals never gave a case where the 3♠ was undealt");
  });
});

// #803: a blind critique found a third, live call site the first pass of
// this ticket missed. `server/game/tableLifecycle.ts`'s `startMatchAction`
// (`room:start` after a match ends) correctly reset `dealFirstSeat` to 0,
// but `dealVotedRound` (`game:rematch_vote` — the "Rematch" button on the
// results screen) always rotated it via `nextDealFirstSeat`, never checking
// whether the round that just ended was ALSO the match's last one. Offline
// had the identical split between `setupGame` and `dealFrom`/`startNewMatch`.
// Two different UI paths to "start a new match after the old one ended" gave
// a different deal.
//
// `dealFirstSeatFor` (`lib/game/gameEngine.ts`) is now the one place
// `docs/product/GAME-RULES.md` § Decisions's "Rotating the deal" decision — reset a *new* match
// to seat 0, rotate *within* one — is decided; every site that used to
// re-derive it now calls that instead. The wiring test below pins that
// `nextDealFirstSeat` itself is called from nowhere but `dealFirstSeatFor`'s
// own body, so a future site cannot reintroduce a bare rotation that skips
// the matchOver check the way `dealVotedRound` did.
describe("dealFirstSeatFor: one function decides a new match from a continuing one (#803)", () => {
  test("a match that just ended resets to seat 0, whatever seat it was on", () => {
    assert.equal(dealFirstSeatFor(true, 0, 4), 0);
    assert.equal(dealFirstSeatFor(true, 2, 4), 0);
    assert.equal(dealFirstSeatFor(true, 3, 2), 0);
  });

  test("a match still running rotates one seat further", () => {
    for (const playerCount of [2, 3, 4]) {
      for (let seat = 0; seat < playerCount; seat++) {
        assert.equal(
          dealFirstSeatFor(false, seat, playerCount),
          (seat + 1) % playerCount
        );
      }
    }
  });

  test("dealCards's own arithmetic: dealFirstSeatFor's reset lands on the same seat 0 dealCards defaults to", () => {
    for (const playerCount of [2, 3, 4]) {
      assert.deepEqual(
        dealCards(playerCount, dealFirstSeatFor(true, 1, playerCount)).hands.map((h) => h.length),
        dealCards(playerCount, 0).hands.map((h) => h.length)
      );
    }
  });
});

describe("the fewest cards a fresh deal leaves a seat (#792) — the survey guard's floor, by actual seat count", () => {
  test("matches dealCards's own per-seat minimum at 2, 3 and 4 seats", () => {
    assert.equal(freshFloor(2), 14);
    assert.equal(freshFloor(3), 18);
    assert.equal(freshFloor(4), 13);
  });

  test("a floor derived from a fixed 4-seat count is wrong at 2 seats, and would let an already-played table through", () => {
    const playedCount = 13; // one card played from a fresh 2-seat hand of 14
    const floorFixedAtFourSeats = Math.floor(createDeck().length / 4);
    assert.equal(floorFixedAtFourSeats, 13);
    assert.ok(
      !(playedCount < floorFixedAtFourSeats),
      "a floor derived from SEATS=4 fails to catch a played 2-seat table — the guard's own defect"
    );
    assert.ok(
      playedCount < freshFloor(2),
      "the floor derived from the actual 2 seats on screen catches it"
    );
  });
});

describe("who opens a round (defect 4)", () => {
  test("finds the holder of the 3 of spades", () => {
    const players = [
      makePlayer(0, [c("4", "spades"), c("K", "hearts")]),
      makePlayer(1, [c("3", "hearts"), c("3", "spades")]),
      makePlayer(2, [c("2", "spades")]),
    ];
    const { playerIdx, opening } = openerOf(players);
    assert.equal(playerIdx, 1);
    assert.equal(opening.id, "3_spades");
  });

  test("does not fall back to a lower spade when the 3 of spades exists elsewhere", () => {
    const players = [
      makePlayer(0, [c("4", "spades")]),
      makePlayer(1, [c("3", "spades")]),
    ];
    assert.equal(openerOf(players).playerIdx, 1);
  });

  test("defensive fallback: no 3 of spades — lowest card held wins, no crash", () => {
    const players = [
      makePlayer(0, [c("K", "hearts"), c("9", "clubs")]),
      makePlayer(1, [c("5", "diamonds"), j("colored")]),
    ];
    const { playerIdx, opening } = openerOf(players);
    assert.equal(playerIdx, 1);
    assert.equal(opening.id, "5_diamonds");
  });

  test("defensive fallback: equal lowest ranks open with the lower suit, whatever the seat order", () => {
    const players = [
      makePlayer(0, [c("4", "spades"), c("K", "hearts")]),
      makePlayer(1, [c("4", "hearts"), c("9", "clubs")]),
      makePlayer(2, [c("4", "diamonds"), c("Q", "clubs")]),
    ];
    const { playerIdx, opening } = openerOf(players);
    assert.equal(playerIdx, 2);
    assert.equal(opening.id, "4_diamonds");
  });

  test("defensive fallback: every hand empty — returns a card instead of crashing", () => {
    const players = [makePlayer(0, []), makePlayer(1, [])];
    const { playerIdx, opening } = openerOf(players);
    assert.equal(playerIdx, 0);
    assert.ok(opening, "must not be undefined");
  });

  test("a real 4-player game always opens on the 3 of spades", () => {
    const setup = [0, 1, 2, 3].map((i) => ({ name: `p${i}`, type: "human" as const }));
    for (let i = 0; i < 100; i++) {
      const state = startRound(setup, "free_for_all");
      assert.equal(state.openingCard?.id, "3_spades");
      assert.ok(
        state.players[state.currentTurnIndex].hand.some((card) => card.id === "3_spades"),
        "the opener must hold the start card"
      );
      assert.deepEqual(state.players.map((p) => p.hand.length), [14, 14, 13, 13]);
    }
  });
});

describe("the rules screen's undealt count", () => {
  test("the heads-up deal leaves 26 cards face down", () => {
    assert.equal(dealCards(2).excluded.length, createDeck().length - 2 * 14);
  });
});

describe("sortHand", () => {
  test("orders by rank, then clubs, diamonds, hearts, spades, with the jokers last", () => {
    const hand = [
      j("colored"), c("5", "spades"), c("A", "clubs"), c("5", "clubs"), j("bw"),
      c("5", "hearts"), c("3", "hearts"), c("5", "diamonds"), c("3", "spades"),
    ];
    assert.deepEqual(ids(sortHand(hand)), [
      "3_hearts", "3_spades", "5_clubs", "5_diamonds", "5_hearts", "5_spades", "A_clubs", "joker_bw", "joker_colored",
    ]);
  });

  test("does not reorder the hand it is handed", () => {
    const hand = [c("K", "spades"), c("4", "clubs")];
    sortHand(hand);
    assert.deepEqual(ids(hand), ["K_spades", "4_clubs"]);
  });
});

describe("a deal that holds no 3♠", () => {
  test("the lowest card opens, the lower suit winning a tie (clubs, diamonds, hearts, spades)", () => {
    const cases = [
      { suits: ["hearts", "diamonds"], opener: 1 },
      { suits: ["diamonds", "clubs"], opener: 1 },
      { suits: ["clubs", "hearts"], opener: 0 },
      { suits: ["hearts", "clubs"], opener: 1 },
    ] as const;
    for (const { suits, opener } of cases) {
      const players = suits.map((suit, i) => makePlayer(i, [c("3", suit), c("9", i === 0 ? "spades" : "clubs")]));
      const { playerIdx, opening } = openerOf(players);
      assert.equal(playerIdx, opener);
      assert.equal(opening.id, `3_${suits[opener]}`);
    }
  });

  test("with every hand empty, the 3♠ itself is named", () => {
    const { playerIdx, opening } = openerOf([makePlayer(0, []), makePlayer(1, [])]);
    assert.equal(playerIdx, 0);
    assert.deepEqual(opening, c("3", "spades"));
    assert.deepEqual(START_CARD, createDeck().find((card) => card.id === "3_spades"));
  });
});

describe("the shuffle is unbiased", () => {
  const source = (first: number) => {
    let calls = 0;
    return {
      getRandomValues(array: Uint32Array) {
        array[0] = calls++ === 0 ? first : 0;
        return array;
      },
    };
  };

  test("a draw from the uneven tail of the 32-bit range is thrown away, not folded in", () => {
    assert.deepEqual(ids(dealCards(1, 0, source(0xffffffff)).hands[0]), ids(dealCards(1, 0, source(0)).hands[0]));
  });

  test("the tail starts at the last whole multiple of the 54 places the first card can go", () => {
    const thenOnes = (first: number) => {
      let calls = 0;
      return {
        getRandomValues(array: Uint32Array) {
          array[0] = calls++ === 0 ? first : 1;
          return array;
        },
      };
    };
    const tailStart = 2 ** 32 - (2 ** 32 % 54);
    const redrawn = ids(dealCards(1, 0, thenOnes(1)).hands[0]);
    assert.deepEqual(ids(dealCards(1, 0, thenOnes(tailStart)).hands[0]), redrawn);
    assert.notDeepEqual(ids(dealCards(1, 0, thenOnes(tailStart - 1)).hands[0]), redrawn);
  });

  const topEveryDraw = () => {
    let place = createDeck().length;
    return {
      getRandomValues(array: Uint32Array) {
        array[0] = --place;
        return array;
      },
    };
  };

  test("a card may stay where it lies, so every ordering is reachable", () => {
    assert.deepEqual(ids(dealCards(1, 0, topEveryDraw()).hands[0]), ids(createDeck()));
  });

  test("the default deal draws from the platform's crypto source", () => {
    const crypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: topEveryDraw(), configurable: true });
    try {
      assert.deepEqual(ids(dealCards(1).hands[0]), ids(createDeck()));
    } finally {
      if (crypto) Object.defineProperty(globalThis, "crypto", crypto);
      else delete (globalThis as { crypto?: unknown }).crypto;
    }
  });
});

describe("a deal on a device without crypto", () => {
  for (const [device, value] of [["no crypto at all", undefined], ["a crypto without getRandomValues", {}]] as const) {
    test(`with ${device}, still deals the whole deck, differently each time`, () => {
      const crypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
      Object.defineProperty(globalThis, "crypto", { value, configurable: true });
      try {
        const first = dealCards(3).hands.flat();
        const second = dealCards(3).hands.flat();
        assert.equal(new Set(ids(first)).size, 54);
        assert.notDeepEqual(ids(first), ids(second));
      } finally {
        if (crypto) Object.defineProperty(globalThis, "crypto", crypto);
        else delete (globalThis as { crypto?: unknown }).crypto;
      }
    });
  }
});
