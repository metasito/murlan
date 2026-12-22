// A tap on a card the exchange rules out answers: the card nudges and the prompt pulses. The card the
// exchange handed over carries a gold edge that stays until the first play.

import { test, expect } from "./fixtures";
import { exchangeSave } from "./helpers/offlineSeed";
import { resumeToExchangePrompt } from "./helpers/exchangePrompt";
import { tapPoint } from "./helpers/press";

const KING = "hand-card-K_spades";

const save = () =>
  exchangeSave({
    seats: 2,
    winner: 0,
    loser: 1,
    cardFromLoser: "2_spades",
    holding: [["5_hearts", "9_clubs", "K_spades", "2_spades"], ["J_hearts", "Q_diamonds"]],
  });

test("a refused give nudges the card and pulses the prompt", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await resumeToExchangePrompt(page, baseURL!, save());
  const prompt = page.getByTestId("exchange-prompt");

  const king = page.getByTestId(KING);
  await expect(king).toBeAttached();
  await page.evaluate(() => {
    const w = window as unknown as { __seen: { dx: number; pulse: number } };
    w.__seen = { dx: 0, pulse: 1 };
    const card = document.querySelector('[data-testid="hand-card-K_spades"]') as HTMLElement;
    const pulse = document.querySelector('[data-testid="exchange-prompt-pulse"]') as HTMLElement;
    const left0 = card.getBoundingClientRect().left;
    const wide0 = pulse.getBoundingClientRect().width;
    const frame = () => {
      w.__seen.dx = Math.max(w.__seen.dx, Math.abs(card.getBoundingClientRect().left - left0));
      w.__seen.pulse = Math.max(w.__seen.pulse, pulse.getBoundingClientRect().width / wide0);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const box = (await king.boundingBox())!;
  await tapPoint(page, box.x + box.width * 0.12, box.y + box.height * 0.3);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: { dx: number } }).__seen.dx), "the refused card nudges").toBeGreaterThan(1);
  const seen = await page.evaluate(() => (window as unknown as { __seen: { pulse: number } }).__seen.pulse);
  expect(seen, "the prompt pulses").toBeGreaterThan(1.02);
  await expect(prompt, "and nothing was given").toBeVisible();
});
