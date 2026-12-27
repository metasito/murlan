// tests/engine/gameStateSchema.test.ts — the one parse both restore seams hold a stored engine state to.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { UNSATISFIABLE_EXCHANGE, parseGameState, type Same } from "../../shared/gameStateSchema.ts";
import type { Card, GameState, Player } from "../../lib/game/gameEngine.ts";
import { reachSteps } from "../../lib/situation.ts";
import { ALL_CAPTURE_STATES, captureGameState } from "../../lib/captureStates.ts";
import { card, seat, state } from "../support/game.ts";

const reason = (raw: unknown): string => {
  const parsed = parseGameState(raw);
  assert.equal(parsed.ok, false, "parsed a state that should have been refused");
  return parsed.ok ? "" : parsed.reason;
};

describe("every state the engine writes parses, unchanged", () => {
  test("each step of every named situation", () => {
    for (const capture of ALL_CAPTURE_STATES) {
      reachSteps(capture.situation).forEach((reached, step) => {
        const parsed = parseGameState(JSON.parse(JSON.stringify(reached)));
        assert.ok(parsed.ok, `${capture.situation.name} step ${step}: ${parsed.ok ? "" : parsed.reason}`);
        assert.deepEqual(parsed.state, JSON.parse(JSON.stringify(reached)));
      });
      assert.ok(parseGameState(captureGameState(capture)).ok, capture.situation.name);
    }
  });

  test("state()'s default", () => {
    const parsed = parseGameState(state());
    assert.ok(parsed.ok, parsed.ok ? "" : parsed.reason);
    assert.deepEqual(parsed.state, state());
  });
});

describe("a state in an older stored shape is refused, not converted", () => {
  test("opening flags in place of openingCard", () => {
    const { openingCard: _opening, ...rest } = state();
    assert.match(reason({ ...rest, firstPlayMade: true, trickWinner: null }), /^game state openingCard: /);
  });

  test("exchange flags in place of the phase's kind", () => {
    const stored = {
      ...state({ players: [seat(0, [card("A", "spades"), card("5", "hearts")]), seat(1, [card("4", "clubs")])] }),
      exchangePhase: { active: true, winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades"), twoJokerException: false },
    };
    assert.match(reason(stored), /^game state exchangePhase/);
  });
});

describe("states the engine could not have written", () => {
  test("an open exchange whose winner holds nothing to give back", () => {
    const empty = state({
      players: [seat(0, []), seat(1, [card("4", "clubs")])],
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("4", "hearts") },
    });
    assert.equal(reason(empty), UNSATISFIABLE_EXCHANGE);
    assert.ok(parseGameState({ ...empty, exchangePhase: { kind: "twoJokers", winnerIdx: 0, loserIdx: 1 } }).ok);
  });

  test("a round with no played-rank tally, or one the deck cannot hold", () => {
    const { playedRanks: _dropped, ...untallied } = state();
    assert.match(reason(untallied), /^game state playedRanks: /);
    assert.match(reason(state({ playedRanks: [0] })), /^game state playedRanks: /);
    assert.match(reason(state({ playedRanks: state().playedRanks.map(() => 5) })), /more of a rank played than the deck holds/);
  });

  test("a card, seat or last move of the wrong shape names where", () => {
    assert.match(reason(state({ players: [seat(0, [{ ...card("4", "clubs"), rank: "1" as never }])] })), /^game state players\.0\.hand\.0\.rank: /);
    assert.match(reason(state({ players: [{ ...seat(0), personality: "nobody" as never }] })), /unknown bot personality/);
    assert.match(reason(state({ lastMove: { seq: 3, kind: "deal" } as never })), /^game state lastMove: /);
  });

  test("a card dealt twice, held twice or held while on the pile", () => {
    const four = card("4", "clubs");
    assert.match(reason(state({ players: [seat(0, [four, four]), seat(1)] })), /4_clubs more than once/);
    assert.match(reason(state({ players: [seat(0, [four]), seat(1, [four])] })), /4_clubs more than once/);
    assert.match(
      reason(state({ players: [seat(0, [four]), seat(1)], lastPlayedCombination: { type: "single", cards: [four], strength: 1 } })),
      /4_clubs more than once/
    );
  });

  test("a card the deck does not hold, under a made-up id or a joker's rank", () => {
    const ace = card("A", "spades");
    assert.match(reason(state({ players: [seat(0, [{ ...ace, id: "x1" }]), seat(1, [{ ...ace, id: "x2" }])] })), /a card the deck does not hold/);
    assert.match(
      reason(state({ players: [seat(0, [{ id: "joker_bw_hearts", suit: "hearts", rank: "joker_bw", isJoker: false } as never]), seat(1)] })),
      /a card the deck does not hold/
    );
    assert.match(
      reason(state({ players: [seat(0, [{ id: "joker_bw", suit: "hearts", rank: "joker_bw", isJoker: true } as never]), seat(1)] })),
      /a card the deck does not hold/
    );
  });

  test("a named card no hand holds: phantom opening card, phantom taken card", () => {
    assert.match(reason(state({ openingCard: card("3", "spades") })), /a named card no hand holds/);
    // Held, but by a seat other than the one on move: the same soft-lock.
    assert.match(
      reason(state({ players: [seat(0), seat(1, [card("3", "spades")])], openingCard: card("3", "spades") })),
      /a named card no hand holds/
    );
    assert.ok(parseGameState(state({ players: [seat(0, [card("3", "spades")]), seat(1)], openingCard: card("3", "spades") })).ok);
    const open = state({
      players: [seat(0, [card("5", "hearts"), card("6", "hearts")]), seat(1, [card("4", "clubs")])],
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades") },
    });
    assert.match(reason(open), /a named card no hand holds/);
    // The same card in the winner's hand is the state the engine writes.
    const held = state({
      players: [seat(0, [card("A", "spades"), card("5", "hearts")]), seat(1, [card("4", "clubs")])],
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades") },
    });
    assert.ok(parseGameState(held).ok);
  });

  test("anything that is not an object", () => {
    for (const raw of [null, undefined, [], "state", 4]) assert.equal(reason(raw), "no game state");
  });
});

describe("Same, the check that pins each schema to the engine's type", () => {
  type Phase = Extract<NonNullable<GameState["exchangePhase"]>, { kind: "settled" }>;
  const phase = {
    kind: z.literal("settled"),
    winnerIdx: z.number(),
    loserIdx: z.number(),
    cardFromLoser: z.custom<Card>(),
    cardToLoser: z.custom<Card>(),
  };

  test("refuses a schema missing an optional field, at the top or nested", () => {
    const whole = z.object({ ...phase, settledAt: z.number().optional() });
    const withoutSettledAt = z.object(phase);
    const matches: Same<z.infer<typeof whole>, Phase> = true;
    // @ts-expect-error a schema missing the optional `settledAt` is not the engine's phase
    const drifted: Same<z.infer<typeof withoutSettledAt>, Phase> = true;
    // @ts-expect-error a player missing the optional `finishPosition`, inside an array, is not the engine's
    const nested: Same<{ players: Omit<Player, "finishPosition">[] }, { players: Player[] }> = true;
    const settled = { kind: "settled", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades"), cardToLoser: card("4", "clubs") };
    assert.ok(whole.safeParse(settled).success && withoutSettledAt.safeParse(settled).success, "only the type can tell them apart");
    assert.deepEqual([matches, drifted, nested], [true, true, true]);
  });
});
