// tests/engine/schemaVerdicts.test.ts — what the client's schemas answer, message for message, so that
// the library behind them (classic zod or zod/mini) cannot change a verdict or a reason unseen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGameState } from "../../shared/gameStateSchema.ts";
import { gameStateSchema, roomStateSchema, roundOverSchema, turnDeadlineSchema } from "../../shared/protocol.ts";
import { decodeOfflineSave, encodeOfflineSave } from "../../lib/offlineSave.ts";
import { card, seat, state } from "../support/game.ts";
import { VERDICTS } from "./schemaVerdicts.golden.ts";

const NOT_A_NUMBER = { not: "a number" };
const hand = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}` }));
const wireState = {
  players: [{ id: "p0", name: "a", hand: hand(2), handCount: 2, extra: 1 }],
  currentTurnIndex: 0,
  roundOver: false,
  finishingOrder: [],
  playedRanks: [0, 1],
  openingCard: null,
  turn: "t",
  turnRemainingMs: 1,
  newerField: { kept: true },
};
const scoreLine = { seatIndex: 0, engineId: "p0", userId: null, username: "a", points: 1, total: 1, vacated: false };
const roundOver = {
  finishingOrder: ["p0"],
  scores: [scoreLine],
  matchTarget: 5,
  matchLength: "short",
  roundsPlayed: 1,
  matchOver: false,
  matchWinnerIds: [],
  matchContinues: true,
  isDraw: false,
  ratingDeltas: { u: 1 },
  ratingsAfter: { u: { rating: 1, rounds: 1 } },
  recorded: true,
  voided: false,
};
const roomState = { roomId: "r", code: "ABCDEF", status: "waiting", players: [{ seatIndex: 0, userId: "u", username: "a" }] };
const deadline = { turnRemainingMs: 5, roomId: "r", epoch: 1, seq: 2 };

const issues = (schema: { safeParse(raw: unknown): { success: boolean; error?: { issues: { code: string; path: PropertyKey[]; message: string }[] } } }, raw: unknown) => {
  const parsed = schema.safeParse(raw);
  return parsed.success ? "ok" : parsed.error!.issues.map(({ code, path, message }) => `${code} @${path.join(".")}: ${message}`);
};
const reasonOf = (raw: unknown) => {
  const parsed = parseGameState(raw);
  return parsed.ok ? "ok" : parsed.reason;
};
const withState = (over: Record<string, unknown>) => ({ ...JSON.parse(JSON.stringify(state())), ...over });
const four = card("4", "clubs");

const CASES: Record<string, () => unknown> = {
  "game state: players not an array": () => reasonOf(withState({ players: "x" })),
  "game state: no players": () => reasonOf(withState({ players: [] })),
  "game state: turn index fractional": () => reasonOf(withState({ currentTurnIndex: 1.5 })),
  "game state: turn index a string": () => reasonOf(withState({ currentTurnIndex: "1" })),
  "game state: negative pass count": () => reasonOf(withState({ passCount: -1 })),
  "game state: unknown game mode": () => reasonOf(withState({ gameMode: "solo" })),
  "game state: round flag missing": () => reasonOf(withState({ roundOver: undefined })),
  "game state: card suit invalid": () => reasonOf(withState({ players: [seat(0, [{ ...four, suit: "stars" as never }])] })),
  "game state: card id a number": () => reasonOf(withState({ players: [seat(0, [{ ...four, id: 4 as never }])] })),
  "game state: player type unknown": () => reasonOf(withState({ players: [{ ...seat(0), type: "cat" }] })),
  "game state: team unknown": () => reasonOf(withState({ players: [{ ...seat(0), team: "C" }] })),
  "game state: last move kind unknown": () => reasonOf(withState({ lastMove: { seq: 1, kind: "swap", seat: 0 } })),
  "game state: last move seat negative": () => reasonOf(withState({ lastMove: { seq: 1, kind: "play", seat: -1 } })),
  "game state: exchange kind unknown": () => reasonOf(withState({ exchangePhase: { kind: "x", winnerIdx: 0, loserIdx: 1 } })),
  "game state: exchange seat missing": () => reasonOf(withState({ exchangePhase: { kind: "twoJokers", winnerIdx: 0 } })),
  "game state: start reason type unknown": () => reasonOf(withState({ startReason: { type: "why", playerIdx: 0 } })),
  "game state: combination type unknown": () => reasonOf(withState({ lastPlayedCombination: { type: "x", cards: [], strength: 1 } })),
  "game state: played ranks short": () => reasonOf(withState({ playedRanks: [0] })),
  "game state: played ranks fractional": () => reasonOf(withState({ playedRanks: state().playedRanks.map(() => 0.5) })),
  "game state: played ranks beyond the deck": () => reasonOf(withState({ playedRanks: state().playedRanks.map(() => 9) })),
  "game state: a card twice": () => reasonOf(withState({ players: [seat(0, [four, four]), seat(1)] })),
  "game state: unknown personality": () => reasonOf(withState({ players: [{ ...seat(0), personality: "nobody" }] })),
  "game state: stored with its extra field": () => {
    const parsed = parseGameState({ ...JSON.parse(JSON.stringify(state())), stray: 1 });
    return parsed.ok ? Object.keys(parsed.state).includes("stray") : "refused";
  },
  "wire state: valid, extras kept": () => {
    const parsed = gameStateSchema.safeParse(wireState);
    return parsed.success ? parsed.data : "refused";
  },
  "wire state: empty object": () => issues(gameStateSchema, {}),
  "wire state: null": () => issues(gameStateSchema, null),
  "wire state: no players": () => issues(gameStateSchema, { ...wireState, players: [] }),
  "wire state: hand card without id": () => issues(gameStateSchema, { ...wireState, players: [{ id: "p", name: "n", hand: [{}], handCount: 1 }] }),
  "wire state: opening card absent": () => issues(gameStateSchema, { ...wireState, openingCard: undefined }),
  "wire state: turn a number": () => issues(gameStateSchema, { ...wireState, turn: 4 }),
  "wire state: ranks not numbers": () => issues(gameStateSchema, { ...wireState, playedRanks: ["a"] }),
  "wire state: finishing order wrong": () => issues(gameStateSchema, { ...wireState, finishingOrder: [1] }),
  "wire state: finishing order absent": () => issues(gameStateSchema, { ...wireState, finishingOrder: undefined }),
  "round over: valid, extras kept": () => {
    const parsed = roundOverSchema.safeParse({ ...roundOver, newer: 1 });
    return parsed.success ? parsed.data : "refused";
  },
  "round over: empty object": () => issues(roundOverSchema, {}),
  "round over: match length unknown": () => issues(roundOverSchema, { ...roundOver, matchLength: "epic" }),
  "round over: voided absent": () => issues(roundOverSchema, { ...roundOver, voided: undefined }),
  "round over: score line userId a number": () => issues(roundOverSchema, { ...roundOver, scores: [{ ...scoreLine, userId: 4 }] }),
  "round over: ratings after malformed": () => issues(roundOverSchema, { ...roundOver, ratingsAfter: { u: { rating: "x" } } }),
  "round over: deltas not numbers": () => issues(roundOverSchema, { ...roundOver, ratingDeltas: { u: NOT_A_NUMBER } }),
  "room state: valid": () => issues(roomStateSchema, roomState),
  "room state: status unknown": () => issues(roomStateSchema, { ...roomState, status: "lost" }),
  "room state: player seat a string": () => issues(roomStateSchema, { ...roomState, players: [{ seatIndex: "0", userId: "u", username: "a" }] }),
  "room state: players absent": () => issues(roomStateSchema, { ...roomState, players: undefined }),
  "deadline: valid without a deadline": () => issues(turnDeadlineSchema, deadline),
  "deadline: deadline a string": () => issues(turnDeadlineSchema, { ...deadline, turnDeadlineMs: "9" }),
  "deadline: epoch absent": () => issues(turnDeadlineSchema, { ...deadline, epoch: undefined }),
};

test("every verdict and reason is the one on record", () => {
  const actual = Object.fromEntries(Object.entries(CASES).map(([name, run]) => [name, run()]));
  assert.deepEqual(actual, VERDICTS);
});

const save = (match: unknown) =>
  JSON.stringify({ ...JSON.parse(encodeOfflineSave({ gameState: state(), match: match as never, dealFirstSeat: 0 })) });
const aMatch = { length: "short", target: 5, over: false, winners: [], isDraw: false, scores: { p0: 1 }, rounds: [{ finishingOrder: ["p0"], pointsAwarded: { p0: 1 } }] };

test("a stored match is read the same way", () => {
  const verdict = (match: unknown) => decodeOfflineSave(save(match)).kind;
  const bad = {
    "length unknown": { ...aMatch, length: "epic" },
    "target zero": { ...aMatch, target: 0 },
    "target fractional": { ...aMatch, target: 1.5 },
    "over a string": { ...aMatch, over: "no" },
    "winners a string": { ...aMatch, winners: "p0" },
    "scores not numbers": { ...aMatch, scores: { p0: "1" } },
    "rounds malformed": { ...aMatch, rounds: [{ finishingOrder: [1], pointsAwarded: {} }] },
    "round missing points": { ...aMatch, rounds: [{ finishingOrder: [] }] },
    absent: undefined,
  };
  assert.equal(verdict(aMatch), "ok");
  assert.deepEqual(
    Object.fromEntries(Object.entries(bad).map(([name, match]) => [name, verdict(match)])),
    Object.fromEntries(Object.keys(bad).map((name) => [name, "incompatible"]))
  );
});
