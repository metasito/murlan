// botChoosePlay's tiers, one constructed hand per branch, each threshold at n and n+1.
// Knobs are held still by the rng: 0.5 keeps a premium choice and never swaps it,
// 0.99 never contests a pass and trades a premium choice for a plain one when one exists.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { botChoosePlay } from "../../lib/game/bot.ts";
import type { BotView } from "../../lib/game/bot.ts";
import type { BotPersonalityId } from "../../lib/game/botPersonalities.ts";
import { buildCombination, DECK_BY_STRENGTH, getRankStrength } from "../../lib/game/gameEngine.ts";
import type { Card, Combination, Rank } from "../../lib/game/gameEngine.ts";
import { card as c, cardKey, joker as j, seat, viewOf } from "../support/game.ts";

const KEEP = () => 0.5;
const PASSIVE = () => 0.99;

const combo = (...cards: Card[]): Combination => buildCombination(cards)!;

function view(personality: BotPersonalityId, hand: Card[], over: Partial<BotView> = {}): BotView {
  return viewOf(seat(0, hand, { type: "bot", personality }), over);
}

/** A tally under which exactly `outstanding` of each rank are still out; every other card is played or held. */
function tallyLeaving(hand: Card[], outstanding: Partial<Record<Rank, number>>): number[] {
  const played = [...DECK_BY_STRENGTH];
  for (const card of hand) played[getRankStrength(card.rank)] -= 1;
  for (const [rank, n] of Object.entries(outstanding)) played[getRankStrength(rank as Rank)] -= n;
  return played;
}

/** One of each rank from 3 to K still out, nothing above: an A or a 2 led takes the trick, no bomb can exist. */
const aceIsTop = (hand: Card[]) =>
  tallyLeaving(hand, { "3": 1, "4": 1, "5": 1, "6": 1, "7": 1, "8": 1, "9": 1, "10": 1, J: 1, Q: 1, K: 1 });

const ids = (play: Combination | null | undefined) => (play ? cardKey(play.cards) : play);

const SINGLE_K = combo(c("K", "hearts"));
const SINGLE_10 = combo(c("10", "clubs"));
const SINGLE_6 = combo(c("6", "hearts"));
const SINGLE_3 = combo(c("3", "hearts"));

test("no legal play passes", () => {
  assert.equal(botChoosePlay(view("gent", [c("3", "clubs"), c("4", "clubs")], { toBeat: SINGLE_K })), null);
});

describe("a lead nothing can answer", () => {
  for (const personality of ["besnik", "gent"] as const) {
    test(`${personality} leads the cheaper of two certain singles once one other card is left, whatever the hand order`, () => {
      const hand = [c("2", "hearts"), c("A", "clubs"), c("4", "diamonds")];
      const choice = botChoosePlay(view(personality, hand, { playedRanks: aceIsTop(hand) }), KEEP);
      assert.equal(ids(choice), "A_clubs");
    });

    test(`${personality} keeps a certain single and a straight on a 2 while low cards are left`, () => {
      const hand = [
        c("A", "clubs"), c("2", "diamonds"), c("3", "hearts"), c("4", "spades"),
        c("5", "clubs"), c("9", "diamonds"), c("J", "hearts"),
      ];
      const choice = botChoosePlay(view(personality, hand, { playedRanks: aceIsTop(hand) }), KEEP);
      assert.equal(ids(choice), "9_diamonds");
    });

    test(`${personality} answering a trick still answers as cheaply as it can, certain card or not`, () => {
      const hand = [c("J", "clubs"), c("A", "diamonds"), c("4", "hearts"), c("6", "spades"), c("8", "diamonds")];
      const choice = botChoosePlay(view(personality, hand, { toBeat: SINGLE_10, playedRanks: aceIsTop(hand) }), KEEP);
      assert.equal(ids(choice), "J_clubs");
    });
  }
});

test("an unbeatable card that a straight needs is not led out of it", () => {
  const hand = [c("10", "clubs"), c("J", "diamonds"), c("Q", "hearts"), c("K", "spades"), c("A", "clubs"), c("4", "diamonds")];
  for (const tier of ["besnik", "gent"] as const) {
    const choice = botChoosePlay(view(tier, hand, { playedRanks: aceIsTop(hand), opponentHandCounts: [8] }), KEEP);
    assert.equal(choice?.type, "straight", tier);
  }
});

test("against one card a bomb is led before a royal straight", () => {
  const royal = (["5", "6", "7", "8", "9"] as const).map((r) => c(r, "hearts"));
  const kings = (["hearts", "diamonds", "clubs", "spades"] as const).map((s) => c("K", s));
  const choice = botChoosePlay(view("gent", [...royal, ...kings, c("3", "clubs")], { opponentHandCounts: [1, 8] }), KEEP);
  assert.equal(choice?.type, "bomb");
});

test("the hard tier answers with an Ace rather than pass to keep its straight", () => {
  const hand = [c("3", "clubs"), c("4", "clubs"), c("5", "diamonds"), c("6", "hearts"), c("7", "spades"), c("3", "diamonds"), c("4", "diamonds"), c("A", "clubs"), c("A", "diamonds")];
  const choice = botChoosePlay(view("gent", hand, { toBeat: combo(c("4", "hearts")), opponentHandCounts: [9] }), KEEP);
  assert.deepEqual(choice?.cards.map((x) => x.rank), ["A"]);
});

test("the hard tier takes the trick with its Joker rather than break the straight that then goes out", () => {
  const hand = [c("8", "clubs"), c("9", "diamonds"), c("10", "hearts"), c("J", "spades"), c("Q", "clubs"), j("colored")];
  const choice = botChoosePlay(view("gent", hand, { toBeat: combo(c("9", "hearts")), opponentHandCounts: [8] }), KEEP);
  assert.equal(ids(choice), "joker_colored");
  const low = [c("2", "hearts"), c("3", "clubs"), c("4", "diamonds"), c("5", "spades"), c("6", "clubs")];
  assert.equal(botChoosePlay(view("gent", low, { toBeat: combo(c("5", "hearts")), opponentHandCounts: [8] }), KEEP), null, "nor break it with its own 2");
});

test("a player who is out does not hide another on one card", () => {
  const hand = [c("3", "clubs"), c("6", "diamonds"), c("9", "hearts"), c("K", "clubs")];
  assert.equal(ids(botChoosePlay(view("besnik", hand, { opponentHandCounts: [0, 1, 8] }), KEEP)), "K_clubs");
});

describe("medium tier", () => {
  const eight = [
    c("10", "hearts"), c("10", "diamonds"), c("10", "clubs"),
    c("8", "hearts"), c("8", "diamonds"), c("8", "clubs"),
    c("5", "hearts"), c("3", "clubs"),
  ];

  test("at 8 cards it leads its longest set too, the cheaper of two", () => {
    assert.equal(ids(botChoosePlay(view("besnik", eight), KEEP)), "8_clubs,8_diamonds,8_hearts");
  });

  test("at 9 cards it leads its longest set, the cheaper of two", () => {
    const nine = [...eight, c("5", "diamonds")];
    assert.equal(ids(botChoosePlay(view("besnik", nine), KEEP)), "8_clubs,8_diamonds,8_hearts");
  });

  test("at 9 cards with only pairs it leads the cheapest pair", () => {
    const nine = [
      c("J", "hearts"), c("J", "diamonds"), c("6", "hearts"), c("6", "clubs"),
      c("3", "clubs"), c("5", "diamonds"), c("9", "spades"), c("K", "clubs"), c("A", "hearts"),
    ];
    assert.equal(ids(botChoosePlay(view("besnik", nine), KEEP)), "6_clubs,6_hearts");
  });

  test("answers with the cheapest single that beats the table, whatever the hand order", () => {
    const hand = [c("K", "clubs"), c("J", "diamonds"), c("3", "hearts"), c("4", "spades"), c("6", "clubs")];
    assert.equal(ids(botChoosePlay(view("besnik", hand, { toBeat: SINGLE_10 }), KEEP)), "J_diamonds");
  });

  test("answers a 2 with its joker before its bomb", () => {
    const hand = [
      j("bw"), c("4", "hearts"), c("4", "diamonds"), c("4", "clubs"), c("4", "spades"), c("7", "clubs"),
    ];
    const choice = botChoosePlay(view("besnik", hand, { toBeat: combo(c("2", "hearts")) }), KEEP);
    assert.equal(ids(choice), "joker_bw");
  });

  test("holds its only answer, a 2, with no one close to out, as hard does", () => {
    const hand = [
      c("2", "spades"), c("3", "clubs"), c("4", "diamonds"), c("6", "hearts"), c("8", "clubs"),
      c("10", "hearts"), c("Q", "diamonds"), c("3", "hearts"), c("5", "spades"), c("7", "diamonds"),
    ];
    const over = { toBeat: SINGLE_K, opponentHandCounts: [13] };
    assert.equal(botChoosePlay(view("besnik", hand, over), PASSIVE), null);
    assert.equal(botChoosePlay(view("gent", hand, over), PASSIVE), null);
  });
});

describe("hard tier: emergency bomb", () => {
  const twoBombs = [
    c("9", "hearts"), c("9", "diamonds"), c("9", "clubs"), c("9", "spades"),
    c("5", "hearts"), c("5", "diamonds"), c("5", "clubs"), c("5", "spades"),
    c("4", "clubs"),
  ];

  test("an opponent on 1 card draws the lowest bomb over a plain answer", () => {
    const choice = botChoosePlay(view("gent", twoBombs, { toBeat: SINGLE_3, opponentHandCounts: [13, 1] }), PASSIVE);
    assert.equal(ids(choice), "5_clubs,5_diamonds,5_hearts,5_spades");
  });

  test("an opponent on 2 cards gets the plain answer", () => {
    const choice = botChoosePlay(view("gent", twoBombs, { toBeat: SINGLE_3, opponentHandCounts: [2, 13] }), PASSIVE);
    assert.equal(ids(choice), "4_clubs");
  });

  test("on a lead a bomb goes before a loose single one card could answer", () => {
    const choice = botChoosePlay(view("gent", twoBombs, { opponentHandCounts: [1, 13] }), KEEP);
    assert.equal(ids(choice), "5_clubs,5_diamonds,5_hearts,5_spades");
  });

  test("with no bomb it answers with its highest", () => {
    const hand = [c("7", "clubs"), c("3", "diamonds"), c("9", "hearts"), c("10", "spades"), c("J", "clubs")];
    const choice = botChoosePlay(view("gent", hand, { toBeat: SINGLE_6, opponentHandCounts: [1, 13] }), PASSIVE);
    assert.equal(ids(choice), "J_clubs");
  });
});

describe("hard tier: the only opponent is on one card", () => {
  const duel = { opponentHandCounts: [1] };
  const loose = [c("3", "clubs"), c("6", "diamonds"), c("9", "hearts"), c("J", "spades"), c("K", "clubs")];
  const withPair = [...loose, c("6", "clubs")];

  for (const roll of [0, 0.5, 0.99]) {
    test(`leads a set, which one card cannot answer (rng ${roll})`, () => {
      assert.equal(ids(botChoosePlay(view("gent", withPair, duel), () => roll)), "6_clubs,6_diamonds");
    });

    test(`with only singles it leads the highest (rng ${roll})`, () => {
      assert.equal(ids(botChoosePlay(view("gent", loose, duel), () => roll)), "K_clubs");
    });

    test(`answers a single with its highest (rng ${roll})`, () => {
      assert.equal(ids(botChoosePlay(view("gent", withPair, { ...duel, toBeat: SINGLE_6 }), () => roll)), "K_clubs");
    });
  }

  test("a bomb is a set too: it goes down whole before a loose single is risked", () => {
    const hand = [...["9", "5"].flatMap((r) => (["hearts", "diamonds", "clubs", "spades"] as const).map((s) => c(r as Rank, s))), c("4", "clubs")];
    assert.equal(ids(botChoosePlay(view("gent", hand, duel), KEEP)), "5_clubs,5_diamonds,5_hearts,5_spades");
  });

  test("answers a pair as at any other time", () => {
    const hand = [...withPair, c("K", "hearts")];
    const over = { ...duel, toBeat: combo(c("5", "hearts"), c("5", "clubs")) };
    assert.equal(ids(botChoosePlay(view("gent", hand, over), KEEP)), "6_clubs,6_diamonds");
  });

  test("with the opponent on two cards it leads as at any other time", () => {
    const even = [c("3", "clubs"), c("5", "diamonds"), c("9", "hearts"), c("J", "spades"), c("K", "clubs")];
    assert.equal(ids(botChoosePlay(view("gent", even, { opponentHandCounts: [2] }), KEEP)), "3_clubs");
  });

  test("every tier does the same", () => {
    for (const tier of ["luan", "besnik"] as const) {
      assert.equal(ids(botChoosePlay(view(tier, withPair, duel), KEEP)), "6_clubs,6_diamonds");
      assert.equal(ids(botChoosePlay(view(tier, loose, { ...duel, toBeat: SINGLE_6 }), KEEP)), "K_clubs");
    }
  });
});

describe("hard tier: a held bomb", () => {
  const bomb = [c("9", "hearts"), c("9", "diamonds"), c("9", "clubs"), c("9", "spades")];
  const small = [c("3", "clubs"), c("4", "diamonds"), c("5", "hearts")];
  const SINGLE_8 = combo(c("8", "hearts"));
  const WHOLE = "9_clubs,9_diamonds,9_hearts,9_spades";

  test("is not broken for an answer another card can give", () => {
    const choice = botChoosePlay(view("gent", [...bomb, ...small, c("A", "clubs")], { toBeat: SINGLE_8 }), KEEP);
    assert.equal(ids(choice), "A_clubs");
  });

  test("is not broken for a lead", () => {
    assert.equal(ids(botChoosePlay(view("gent", [...bomb, ...small, c("K", "clubs")]), KEEP)), "3_clubs");
  });

  const middle = [c("5", "clubs"), c("6", "diamonds"), c("7", "hearts"), c("8", "spades")];
  const four = (rank: Rank) => bomb.map((x) => c(rank, x.suit!));
  const ranksOf = (play: Combination | null) => play?.cards.map((x) => x.rank);

  test("leads the straight through it that leaves little else", () => {
    const loose = [c("4", "clubs"), c("5", "diamonds"), c("6", "clubs"), ...four("7"), c("8", "diamonds"), c("9", "clubs"), c("10", "hearts")];
    assert.deepEqual(ranksOf(botChoosePlay(view("gent", [...bomb, ...middle]), KEEP)), ["5", "6", "7", "8", "9"]);
    assert.deepEqual(ranksOf(botChoosePlay(view("gent", loose), KEEP)), ["4", "5", "6", "7", "8", "9", "10"]);
  });

  test("against one card it leads that straight too, and what is left of the bomb goes out", () => {
    const duel = { opponentHandCounts: [1] };
    assert.deepEqual(ranksOf(botChoosePlay(view("gent", [...bomb, ...middle], duel), KEEP)), ["5", "6", "7", "8", "9"]);
    assert.deepEqual(ranksOf(botChoosePlay(view("gent", bomb.slice(1), duel), KEEP)), ["9", "9", "9"]);
  });

  test("answers a straight with the one through it that leaves little else", () => {
    const toBeat = combo(c("4", "hearts"), c("5", "spades"), c("6", "hearts"), c("7", "clubs"), c("8", "hearts"));
    assert.deepEqual(ranksOf(botChoosePlay(view("gent", [...bomb, ...middle], { toBeat }), KEEP)), ["5", "6", "7", "8", "9"]);
  });

  test("a straight through it that saves a single play is not worth it", () => {
    const paired = [...middle, c("5", "hearts"), c("6", "clubs"), c("K", "clubs")];
    const choice = botChoosePlay(view("gent", [...bomb, ...paired]), KEEP);
    assert.deepEqual(ranksOf(choice), ["5"]);
  });

  test("lets a trick go while every opponent holds 7 cards, and is thrown whole once one is under", () => {
    const answer = (opponentHandCounts: number[]) =>
      ids(botChoosePlay(view("gent", [...bomb, ...small], { toBeat: SINGLE_8, opponentHandCounts }), KEEP));
    assert.equal(answer([7, 13]), null);
    assert.equal(answer([6, 13]), WHOLE);
  });

  test("the normal tier still breaks it", () => {
    assert.equal(ids(botChoosePlay(view("besnik", [...bomb, ...small], { toBeat: SINGLE_8 }), KEEP)), "9_hearts");
  });
});

describe("hard tier: leading", () => {
  test("a hand two cards from out leads the play that leaves the fewest", () => {
    const hand = [
      c("3", "clubs"), c("4", "diamonds"), c("5", "hearts"), c("6", "spades"), c("7", "clubs"),
      c("9", "diamonds"), c("J", "hearts"),
    ];
    assert.equal(ids(botChoosePlay(view("gent", hand), KEEP)), "3_clubs,4_diamonds,5_hearts,6_spades,7_clubs");
  });

  test("otherwise it leads the cheapest of its longest plain sets, whatever the hand order", () => {
    const hand = [
      c("J", "hearts"), c("J", "diamonds"), c("6", "hearts"), c("6", "clubs"),
      c("3", "clubs"), c("5", "diamonds"), c("9", "spades"), c("K", "clubs"), c("A", "hearts"),
    ];
    assert.equal(ids(botChoosePlay(view("gent", hand), KEEP)), "6_clubs,6_hearts");
  });

  test("with only its 2s clear of a known card it leads low and keeps them", () => {
    const hand = [
      c("2", "hearts"), c("2", "diamonds"), c("2", "clubs"), c("2", "spades"),
      c("3", "clubs"), c("5", "diamonds"), c("8", "hearts"),
    ];
    const choice = botChoosePlay(view("gent", hand, { knownOpponentCards: [c("K", "spades")] }), KEEP);
    assert.equal(ids(choice), "3_clubs");
  });

  test("a held bomb is not broken for a set clear of a known card", () => {
    const hand = [
      c("3", "clubs"), c("5", "diamonds"), c("7", "hearts"), c("J", "clubs"), c("A", "diamonds"),
      c("9", "hearts"), c("9", "diamonds"), c("9", "clubs"), c("9", "spades"),
    ];
    const choice = botChoosePlay(view("gent", hand, { knownOpponentCards: [c("2", "spades")] }), KEEP);
    assert.equal(ids(choice), "3_clubs");
  });

  test("with only a royal straight clear of a known card it leads low and keeps the royal", () => {
    const hand = [
      c("3", "hearts"), c("4", "hearts"), c("5", "hearts"), c("6", "hearts"), c("7", "hearts"),
      c("9", "clubs"), c("10", "clubs"), c("J", "diamonds"), c("Q", "spades"),
    ];
    const choice = botChoosePlay(view("gent", hand, { knownOpponentCards: [c("K", "spades")] }), KEEP);
    assert.equal(ids(choice), "9_clubs");
  });
});

describe("hard tier: the answer that leaves the hand closest to empty", () => {
  const answer = (hand: Card[], toBeat = SINGLE_6) => ids(botChoosePlay(view("gent", hand, { toBeat }), KEEP));

  test("a lone card answers before a pair is split for a lower one", () => {
    assert.equal(answer([c("7", "clubs"), c("7", "hearts"), c("9", "spades"), c("3", "clubs"), c("3", "hearts")]), "9_spades");
  });

  test("a straight is not broken while a card outside it answers", () => {
    const straight = [c("4", "clubs"), c("5", "hearts"), c("6", "clubs"), c("7", "hearts"), c("8", "clubs")];
    assert.equal(answer([...straight, c("K", "spades")]), "K_spades");
  });

  test("a pair is split when the lone card is worth more than the play it saves", () => {
    const hand = (low: Rank) => [c(low, "clubs"), c(low, "hearts"), c("A", "spades"), c("3", "clubs"), c("3", "hearts")];
    assert.equal(answer(hand("5"), combo(c("4", "hearts"))), "5_clubs");
    assert.equal(answer(hand("7"), combo(c("4", "hearts"))), "A_spades");
  });
});

describe("hard tier: answering", () => {
  test("at 3 cards it answers with its cheapest single, whatever the hand order", () => {
    const hand = [c("J", "clubs"), c("7", "diamonds"), c("3", "hearts")];
    assert.equal(ids(botChoosePlay(view("gent", hand, { toBeat: SINGLE_6 }), KEEP)), "7_diamonds");
  });

  test("with plenty of cards it answers with its cheapest plain single", () => {
    const hand = [
      c("K", "clubs"), c("J", "diamonds"), c("2", "hearts"), c("3", "hearts"), c("4", "spades"),
      c("6", "clubs"), c("7", "hearts"), c("8", "spades"), c("5", "diamonds"), c("3", "spades"),
    ];
    assert.equal(ids(botChoosePlay(view("gent", hand, { toBeat: SINGLE_10 }), PASSIVE)), "J_diamonds");
  });

  const onlyHigh = (high: Card, size: number) =>
    [high, c("3", "clubs"), c("4", "diamonds"), c("6", "hearts"), c("8", "clubs"),
      c("10", "hearts"), c("Q", "diamonds"), c("3", "hearts"), c("5", "spades"), c("7", "diamonds")].slice(0, size);

  for (const high of [c("2", "spades"), j("bw")]) {
    test(`holds back its only answer, ${high.id}, at 7 cards with no one close`, () => {
      const choice = botChoosePlay(view("gent", onlyHigh(high, 7), { toBeat: SINGLE_K }), PASSIVE);
      assert.equal(choice, null);
    });

    test(`spends its only answer, ${high.id}, at 6 cards`, () => {
      const choice = botChoosePlay(view("gent", onlyHigh(high, 6), { toBeat: SINGLE_K }), PASSIVE);
      assert.equal(ids(choice), high.id);
    });

    test(`spends its only answer, ${high.id}, at 10 cards with an opponent on 3`, () => {
      const over = { toBeat: SINGLE_K, opponentHandCounts: [3, 13] };
      assert.equal(ids(botChoosePlay(view("gent", onlyHigh(high, 10), over), PASSIVE)), high.id);
    });

    test(`holds back its only answer, ${high.id}, at 10 cards with an opponent on 4`, () => {
      const over = { toBeat: SINGLE_K, opponentHandCounts: [4, 13] };
      assert.equal(botChoosePlay(view("gent", onlyHigh(high, 10), over), PASSIVE), null);
    });
  }

  test("with two high answers it spends the 2 before the joker", () => {
    const hand = [j("bw"), c("2", "spades"), c("3", "clubs"), c("4", "diamonds"), c("6", "hearts"), c("8", "clubs")];
    assert.equal(ids(botChoosePlay(view("gent", hand, { toBeat: SINGLE_K }), PASSIVE)), "2_spades");
  });

  const straightThroughTwo = [
    c("2", "clubs"), c("3", "diamonds"), c("4", "hearts"), c("5", "spades"), c("6", "clubs"),
    c("9", "diamonds"), c("J", "hearts"), c("9", "clubs"), c("J", "spades"), c("K", "hearts"),
  ];
  const lowStraight = combo(c("A", "hearts"), c("2", "diamonds"), c("3", "clubs"), c("4", "spades"), c("5", "hearts"));

  test("answers a straight with its only straight, one through a 2, at 6 cards", () => {
    const choice = botChoosePlay(view("gent", straightThroughTwo.slice(0, 6), { toBeat: lowStraight }), PASSIVE);
    assert.equal(ids(choice), "2_clubs,3_diamonds,4_hearts,5_spades,6_clubs");
  });

  test("holds back its only straight, one through a 2, at 10 cards with no one close", () => {
    assert.equal(botChoosePlay(view("gent", straightThroughTwo, { toBeat: lowStraight }), PASSIVE), null);
  });

  const bombAndSmall = [
    c("5", "hearts"), c("5", "diamonds"), c("5", "clubs"), c("5", "spades"),
    c("3", "clubs"), c("4", "diamonds"), c("6", "hearts"), c("7", "spades"), c("8", "clubs"), c("9", "diamonds"),
  ];

  test("with only a bomb to answer, an opponent on 3 draws it", () => {
    const over = { toBeat: SINGLE_K, opponentHandCounts: [3, 13] };
    assert.equal(ids(botChoosePlay(view("gent", bombAndSmall, over), PASSIVE)), "5_clubs,5_diamonds,5_hearts,5_spades");
  });

  test("with only a bomb to answer, an opponent on 4 does not", () => {
    const over = { toBeat: SINGLE_K, opponentHandCounts: [4, 13] };
    assert.equal(botChoosePlay(view("gent", bombAndSmall, over), PASSIVE), null);
  });

  test("with only a bomb to answer at 6 cards and no one close, it passes", () => {
    const over = { toBeat: SINGLE_K, opponentHandCounts: [13] };
    assert.equal(botChoosePlay(view("gent", bombAndSmall.slice(0, 6), over), PASSIVE), null);
  });

  test("with two bombs to answer, an opponent on 3 draws the lower", () => {
    const hand = [
      c("9", "hearts"), c("9", "diamonds"), c("9", "clubs"), c("9", "spades"),
      c("5", "hearts"), c("5", "diamonds"), c("5", "clubs"), c("5", "spades"),
      c("3", "clubs"), c("4", "diamonds"),
    ];
    const over = { toBeat: SINGLE_K, opponentHandCounts: [3, 13] };
    assert.equal(ids(botChoosePlay(view("gent", hand, over), PASSIVE)), "5_clubs,5_diamonds,5_hearts,5_spades");
  });

  test("with only a royal straight to answer and no one close, it passes", () => {
    const hand = [
      c("8", "hearts"), c("9", "hearts"), c("10", "hearts"), c("J", "hearts"), c("Q", "hearts"),
      c("3", "clubs"), c("4", "diamonds"), c("6", "spades"), c("3", "diamonds"), c("4", "clubs"),
    ];
    const toBeat = combo(c("3", "hearts"), c("4", "spades"), c("5", "clubs"), c("6", "diamonds"), c("7", "hearts"));
    assert.equal(botChoosePlay(view("gent", hand, { toBeat }), PASSIVE), null);
  });
});
