// tests/e2e/exchangeAttributionBystander.spec.ts — the exchange read from a seat outside it, and the Jokers' notice.
import { test, expect } from "./fixtures";
import { offlineSave } from "./helpers/offlineSeed";
import { LEG } from "../../lib/timeline/exchangeTimeline";
import { Hold } from "../../lib/tokens";
import { roundResultDealMs } from "../../lib/timeline/roundEnding";
import { expectNoteFits } from "./helpers/pillNote";
import { CEREMONY_GONE, checkLeg, FRAME, type Frame, NAMES, near, open, run, save, SLACK, table, TO_LOSER, TO_WINNER, WINDOW, X } from "./helpers/exchangeFrames";

test.describe.configure({ timeout: 240_000 });

test("a seat outside the announced reads both legs off the pile and the lit seats", async ({ page, baseURL }) => {
  await open(page, baseURL!, save(1, 2, [["5_hearts", "K_spades"], ["2_spades", "6_diamonds", "K_diamonds"], ["7_clubs", "8_clubs"]]), true);
  await table(page);
  const frames: Frame[] = [];
  await run(page, X.beat + 2 * (LEG.end + X.read) + X.giveWait + 2 * SLACK, frames, CEREMONY_GONE);
  checkLeg(frames, { id: TO_WINNER, giver: "Gent", receiver: "Luan", label: "Gent dà 2♠ a Luan", viewer: "Ana" });
  checkLeg(frames, { id: TO_LOSER, giver: "Luan", receiver: "Gent", label: "Luan dà 6♦ a Gent", viewer: "Ana" });
  expect(frames.some((f) => f.glow), "nothing arrives in a bystander's hand").toBe(false);
});

// A deal the loser holds both Jokers in: the shuffle draws from `crypto.getRandomValues`, held at 92
// for the deal (found by dealing an exchange `startRound` under the same stub).
test("both Jokers rest side by side on the pile under their notice, and go back", async ({ page, baseURL }) => {
  const over = offlineSave({
    seats: 3,
    names: NAMES,
    holding: [[], [], []],
    state: { roundOver: true, finishingOrder: ["player_0", "player_1", "player_2"] },
  });
  await open(page, baseURL!, over);
  await page.evaluate(() => {
    crypto.getRandomValues = (<T extends ArrayBufferView | null>(a: T) => {
      (a as unknown as Uint32Array).fill(92);
      return a;
    }) as Crypto["getRandomValues"];
  });
  await table(page);
  const frames: Frame[] = [];
  await run(page, roundResultDealMs(false) + X.beat + LEG.end + X.read + 2 * SLACK, frames, CEREMONY_GONE);

  const i0 = frames.findIndex((f) => f.fliers["exchange-joker-0"]);
  expect(i0, "the Jokers never flew").toBeGreaterThan(0);
  expect(frames.slice(0, i0).some((f) => f.dealt > 0), "the round was never dealt before the Jokers").toBe(true);
  expect(frames.slice(i0).every((f) => f.dealt === 0), "the deal still flew under the Jokers").toBe(true);
  expect(frames[i0].lit, "the loser's seat is lit while its Jokers are out").toContain("Gent");
  // A flier is drawn a frame after its clock moves, so its leg began within the frame before i0's;
  // these frames are the rest, notice and drawn pose both, for every start that allows.
  const resting = frames.filter((f) => f.t - frames[i0].t >= LEG.rest && f.t - frames[i0].t < LEG.tuck - 2 * FRAME);
  expect(resting.length).toBeGreaterThan((Hold.reveal - 4 * FRAME) / FRAME);
  for (const f of resting) {
    for (const [id, dx] of [["exchange-joker-0", -18], ["exchange-joker-1", 18]] as const) {
      expect(near(f.fliers[id], { x: f.pile!.x + dx, y: f.pile!.y }, 4), `${id} beside the pile centre`).toBe(true);
      expect(f.fliers[id].face).toBe(true);
    }
    expect(f.label?.text, "the notice names no exchange").toBe("Nessuno scambio – doppio jolly");
    expectNoteFits(f.facts, WINDOW, "the Jokers' notice");
  }
  expect(frames.at(-1)!.fliers["exchange-joker-0"], "the Jokers go back").toBeUndefined();
});
