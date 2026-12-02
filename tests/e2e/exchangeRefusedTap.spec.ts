// A tap on a card the exchange rules out answers: the card nudges and the prompt pulses. The card the
// exchange handed over carries a gold edge that stays until the first play.

import { test, expect } from "./fixtures";
import { exchangeSave, resumeSaved } from "./helpers/offlineSeed";
import { tap } from "./helpers/press";
import { Colors } from "../../lib/tokens.ts";

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

const KING_SPOKEN = "K di Picche";
const RECEIVED = "2 di Picche";

const save = () =>
  exchangeSave({
    seats: 2,
    winner: 0,
    loser: 1,
    cardFromLoser: "2_spades",
    holding: [["5_hearts", "9_clubs", "K_spades", "2_spades"], ["J_hearts", "Q_diamonds"]],
  });

test("a refused give nudges the card and pulses the prompt; the received card is edged in gold", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await resumeSaved(page, baseURL!, save());
  const prompt = page.getByTestId("exchange-prompt");
  await expect(prompt).toBeVisible({ timeout: 15_000 });

  const received = page.getByRole("button", { name: RECEIVED });
  await expect(received.locator("xpath=..").getByTestId("hand-received-edge"), "the card handed over is edged").toHaveCount(1);
  const edge = await received.locator("xpath=..").getByTestId("hand-received-edge").evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: parseFloat(s.borderTopWidth), colour: s.borderTopColor };
  });
  expect(edge.width, "a visible edge").toBeGreaterThanOrEqual(2);
  expect(edge.colour, "in goldLit").toBe(rgb(Colors.goldLit));

  const king = page.getByRole("button", { name: KING_SPOKEN });
  await king.waitFor();
  await page.evaluate(() => {
    const w = window as unknown as { __seen: { dx: number; pulse: number } };
    w.__seen = { dx: 0, pulse: 1 };
    const card = document.querySelector('[aria-label="K di Picche"]')!.closest('[data-testid^="hand-card-"]') as HTMLElement;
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
  await tap(page, king);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: { dx: number } }).__seen.dx), "the refused card nudges").toBeGreaterThan(1);
  const seen = await page.evaluate(() => (window as unknown as { __seen: { pulse: number } }).__seen.pulse);
  expect(seen, "the prompt pulses").toBeGreaterThan(1.02);
  await expect(prompt, "and nothing was given").toBeVisible();
});
