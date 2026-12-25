import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBeats,
  evaluateExchange,
  evaluatePlay,
  type ExchangeBeat,
  type PlayBeat,
} from "../../lib/tutorial/beats.ts";
import { resumeIndex } from "../../lib/tutorial/progress.ts";
import { getAllValidPlays } from "../../lib/game/gameEngine.ts";
import type { TFn } from "../../lib/i18n.ts";

const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key} ${JSON.stringify(params)}` : key) as unknown as TFn;

const beats = buildBeats(t);
const playBeat = (id: string) => beats.find((b): b is PlayBeat => b.kind === "play" && b.id === id)!;
const pick = (beat: PlayBeat, ...ids: string[]) => {
  for (const id of ids) assert.ok(beat.handCards.some((c) => c.id === id), `${id} is in the hand`);
  return new Set(ids);
};

const answers: { id: string; accepted: string[]; refused: string[]; message: string }[] = [
  { id: "open", accepted: ["3_spades"], refused: ["4_hearts"], message: "tutorial.errMustIncludeCard" },
  { id: "respond", accepted: ["10_clubs"], refused: ["5_hearts"], message: "tutorial.errTooWeak" },
  { id: "pair", accepted: ["Q_diamonds", "Q_spades"], refused: ["5_clubs", "5_hearts"], message: "tutorial.errTooWeak" },
  { id: "triple", accepted: ["J_clubs", "J_diamonds", "J_hearts"], refused: ["J_clubs", "J_diamonds"], message: "tutorial.errWrongExpectedType" },
  { id: "straight", accepted: ["5_clubs", "6_diamonds", "7_clubs", "8_diamonds", "9_spades"], refused: ["4_hearts"], message: "tutorial.errWrongExpectedType" },
  { id: "royal", accepted: ["4_hearts", "5_hearts", "6_hearts", "7_hearts", "8_hearts", "9_hearts"], refused: ["4_hearts"], message: "tutorial.errOnlyHigherBomb" },
];

describe("tutorial play beats", () => {
  for (const { id, accepted, refused, message } of answers) {
    const beat = playBeat(id);
    it(`${id} accepts its answer`, () => {
      const result = evaluatePlay(pick(beat, ...accepted), beat, t);
      assert.deepEqual(result, { ok: true, message: beat.success ?? "tutorial.right" });
    });
    it(`${id} refuses a wrong answer`, () => {
      const result = evaluatePlay(pick(beat, ...refused), beat, t);
      assert.equal(result.ok, false);
      assert.equal(result.message.replace(/ \{.*$/, ""), message);
    });
  }

  it("every play beat but pass is covered above", () => {
    const covered = new Set([...answers.map((a) => a.id), "pass"]);
    for (const b of beats) if (b.kind === "play") assert.ok(covered.has(b.id), b.id);
  });

  it("is one round: each step's answer leaves the next step's hand, and the last one leaves none", () => {
    const plays = beats.filter((b): b is PlayBeat => b.kind === "play");
    plays.forEach((beat, i) => {
      assert.equal(beat.opponentLabel !== undefined, beat.demand.toBeat !== null, beat.id);
      const left = beat.handCards.filter(({ id }) => !beat.spends.includes(id)).map(({ id }) => id);
      assert.deepEqual(left, (plays[i + 1]?.handCards ?? []).map(({ id }) => id), beat.id);
    });
    const dealt = plays.flatMap((beat) => [...beat.spends, ...(beat.demand.toBeat?.cards ?? []).map(({ id }) => id)]);
    assert.equal(new Set(dealt).size, dealt.length, "a card is played twice");
  });

  it("refuses a good play of cards a later step needs, and a part of the last hand", () => {
    const reds = pick(playBeat("straight"), "5_clubs", "6_hearts", "7_clubs", "8_diamonds", "9_spades");
    assert.deepEqual(evaluatePlay(reds, playBeat("straight"), t), { ok: false, allowed: true, message: "tutorial.errKeepForLater" });
    const five = pick(playBeat("royal"), "5_hearts", "6_hearts", "7_hearts", "8_hearts", "9_hearts");
    assert.deepEqual(evaluatePlay(five, playBeat("royal"), t), { ok: false, allowed: true, message: "tutorial.errPlayThemAll" });
  });

  it("pass has only the royal straight to play, which is kept, and refuses each card", () => {
    const beat = playBeat("pass");
    assert.equal(beat.passes, true);
    const plays = getAllValidPlays(beat.handCards, beat.demand);
    assert.ok(plays.length > 0 && plays.every(({ type }) => type === "royal_straight"));
    for (const { cards } of plays) {
      assert.deepEqual(evaluatePlay(new Set(cards.map(({ id }) => id)), beat, t), { ok: false, allowed: true, message: "tutorial.errKeepForLater" });
    }
    for (const card of beat.handCards) {
      assert.equal(evaluatePlay(new Set([card.id]), beat, t).ok, false);
    }
  });

  it("a start card with a card that makes no combination is refused as such", () => {
    const beat = playBeat("open");
    assert.equal(evaluatePlay(pick(beat, "3_spades", "4_hearts"), beat, t).message, "tutorial.errNotAValidCombo");
  });

  it("an empty selection is refused", () => {
    assert.deepEqual(evaluatePlay(new Set(), playBeat("open"), t), { ok: false, message: "tutorial.errSelectAtLeastOne" });
  });

  it("only the opening beat demands a card", () => {
    const demands = beats.filter((b): b is PlayBeat => b.kind === "play").filter((b) => b.demand.mustInclude);
    assert.deepEqual(demands.map((b) => b.id), ["open"]);
  });
});

describe("tutorial exchange beat", () => {
  const beat = beats.find((b): b is ExchangeBeat => b.kind === "exchange")!;

  it("accepts a card the winner may give back", () => {
    assert.deepEqual(evaluateExchange(new Set(["5_diamonds"]), beat, t), { ok: true, message: beat.success });
  });

  it("refuses the card just received", () => {
    assert.deepEqual(evaluateExchange(new Set(["joker_colored"]), beat, t), { ok: false, message: "tutorial.errJustReceived" });
  });

  it("refuses a card above the giveback range", () => {
    assert.deepEqual(evaluateExchange(new Set(["K_clubs"]), beat, t), { ok: false, message: "tutorial.errExchangeRange" });
  });

  it("asks for a card when none is picked", () => {
    assert.deepEqual(evaluateExchange(new Set(), beat, t), { ok: false, message: "tutorial.errSelectCardToReturn" });
  });

  it("falls back to the generic refusal when the engine refuses a card the range allows", () => {
    const stuck: ExchangeBeat = { ...beat, state: { ...beat.state, roundOver: true } };
    assert.deepEqual(evaluateExchange(new Set(["5_diamonds"]), stuck, t), { ok: false, message: "tutorial.errExchangeGeneric" });
  });
});

describe("tutorial resume", () => {
  const ids = ["welcome", "open", "respond"];
  it("resumes at the saved beat", () => assert.equal(resumeIndex(ids, "respond"), 2));
  it("starts at the top without a saved beat", () => assert.equal(resumeIndex(ids, null), 0));
  it("starts at the top on an unknown beat", () => assert.equal(resumeIndex(ids, "gone"), 0));
});
