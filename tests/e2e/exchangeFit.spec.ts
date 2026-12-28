// tests/e2e/exchangeFit.spec.ts — the whole exchange fits a landscape phone.
//
// #352: the exchange dialog's stack of two player rows, a picker and a confirm
// was taller than a ~375-390pt window, and the overlay centred the overflow —
// half off the top, half off the bottom, taking the confirm with it. The hand
// cannot proceed until a card is given, so the player was stuck.
//
// The dialog is gone (#533) and the exchange is the table itself, which makes
// the same defect cheaper to hit and no less fatal: the prompt is the turn
// chip, the giveable cards are in the fan, and the confirm is the table's
// own GIOCA. Any of the three off the edge, or covered, and the player is stuck
// exactly as before.
//
// Only a browser can see it: react-test-renderer never runs flexbox
// (CLAUDE.md, *Known pitfalls*), and the other exchange specs set no viewport,
// so they run at the 720pt-tall desktop default where everything fits.
import { test, expect } from "./fixtures";
import { exchangeSave, DEAL_SIZE } from "./helpers/offlineSeed";
import { resumeToExchangePrompt } from "./helpers/exchangePrompt";
import { Colors, TOUCH_TARGET_MIN } from "../../lib/tokens";
import { HAND_CARD_BOXES, HAND_CARDS, TABLE, TABLE_SCREEN } from "./helpers/selectors.ts";
import { atRest } from "./helpers/settle";

// tests/e2e/tableFit.spec.ts's own phone fixtures, which are the windows this
// is actually seen in.
const VIEWPORTS = [
  { name: "small phone landscape", width: 667, height: 375 },
  { name: "large phone landscape", width: 844, height: 390 },
];

/**
 * A two-seat hand mid-exchange with the viewer as the winner, dealt in full:
 * the fan holds every card the winner was given, which is the most the table
 * ever has to fit at once during an exchange.
 */
const midExchangeSave = () =>
  exchangeSave({ seats: 2, hand: DEAL_SIZE[2], winner: 0, loser: 1 });

for (const vp of VIEWPORTS) {
  test(`the whole exchange is on screen and hittable — ${vp.name}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await resumeToExchangePrompt(page, baseURL!, midExchangeSave());

    const prompt = page.getByTestId("exchange-prompt").getByTestId("exchange-words");
    await atRest(page, TABLE_SCREEN);

    // Soft, so one run reports every way it does not fit rather than stopping
    // at the first — the prompt and the confirm go off different edges.
    const promptBox = await prompt.boundingBox();
    if (!promptBox) throw new Error("the prompt never rendered");

    // The floor: a prompt with no height would satisfy every bound below.
    expect.soft(promptBox.height, "the prompt has no height at all").toBeGreaterThan(20);
    expect.soft(
      Math.round(promptBox.y),
      `the prompt runs from ${Math.round(promptBox.y)} to ` +
        `${Math.round(promptBox.y + promptBox.height)} on a ${vp.height}px-tall screen`
    ).toBeGreaterThanOrEqual(0);
    expect.soft(Math.round(promptBox.y + promptBox.height)).toBeLessThanOrEqual(vp.height);
    expect.soft(Math.round(promptBox.x)).toBeGreaterThanOrEqual(0);
    expect.soft(Math.round(promptBox.x + promptBox.width)).toBeLessThanOrEqual(vp.width);

    const stacking = await page.locator(HAND_CARD_BOXES).evaluateAll((els) =>
      els
        .map((el) => {
          let slot: Element = el;
          while (slot.parentElement && !els.some((other) => other !== el && slot.parentElement!.contains(other))) slot = slot.parentElement;
          return { x: el.getBoundingClientRect().left, z: Number(getComputedStyle(slot).zIndex) };
        })
        .sort((a, b) => a.x - b.x)
        .map((card) => card.z)
    );
    expect.soft(stacking.length, "the dealt hand and the card received").toBe(DEAL_SIZE[2] + 1);
    expect.soft(stacking.every((z, i) => i === 0 || z > stacking[i - 1]), `a card hides the next one's index: ${stacking}`).toBe(true);

    // At least one card in the fan is giveable, and it is reachable.
    const giveable = page.locator(`${TABLE} button[aria-label]:not([aria-disabled="true"])`);
    expect.soft(await giveable.count(), "no card in the fan can be given").toBeGreaterThan(0);

    const confirm = page.getByTestId("btn-gioca");
    const box = await confirm.boundingBox();
    if (!box) throw new Error("the confirm button never rendered");

    expect.soft(
      Math.round(box.height),
      `the confirm is ${Math.round(box.height)}pt tall, under the ${TOUCH_TARGET_MIN}pt floor`
    ).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    expect.soft(
      Math.round(box.y + box.height),
      `the confirm ends at ${Math.round(box.y + box.height)} on a ${vp.height}px-tall screen — ` +
        `it is off the bottom edge, and the hand cannot proceed without it`
    ).toBeLessThanOrEqual(vp.height);
    expect.soft(Math.round(box.y), "the confirm starts above the top edge").toBeGreaterThanOrEqual(0);

    // Off-screen is not the only way to lose it: something drawn over it takes
    // the tap just as completely.
    const hit = await confirm.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top ? el.contains(top) || top.contains(el) : false;
    });
    expect.soft(hit, "the point at the confirm's centre does not resolve to it").toBe(true);
  });
}

/**
 * The giveable marker is light around a card, never a line around a run.
 *
 * A hand fans by overlapping, so a four-sided rim around each giveable card
 * loses three of its sides to the card drawn over it. What survives is the top
 * edge, and the top edges of a run of adjacent cards join into one unbroken
 * hard line with a square cap at either end. The owner read the result as a
 * rectangle the cards were sitting inside, and a card lifting through it as
 * being cut by it (2026-08-31) — which is not a thing the app draws anywhere.
 *
 * Two properties, both of which the rim broke and a halo cannot: the marker
 * draws no border, and it carries the card's own corner radius, so what is seen
 * of it follows the card's cutout rather than boxing it.
 */
test("the giveable marker is light around a card, not a line around the run", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 568, height: 320 });
  await resumeToExchangePrompt(page, baseURL!, midExchangeSave());
  await atRest(page, TABLE_SCREEN);

  const marks = await page.evaluate(({ sel, gold }) => {
    const out: { border: number; radius: number; cardRadius: number }[] = [];
    // Scoped to the hand: GIOCA's own face is this same gold on the turn it
    // borrows the exchange's confirm, and an unscoped sweep would read that
    // as a card the player can give away.
    for (const button of Array.from(document.querySelectorAll(sel))) {
      const wrap = button.parentElement?.parentElement;
      if (!wrap || button.getAttribute("aria-disabled") === "true") continue;
      // The card's own corners, read off the thing that draws the card.
      const face = button.querySelector("*");
      const cardRadius = face ? parseFloat(getComputedStyle(face).borderTopLeftRadius) || 0 : 0;
      for (const kid of Array.from(wrap.children)) {
        const st = getComputedStyle(kid);
        const marks = st.backgroundColor === gold || st.borderTopColor === gold;
        if (!marks || st.opacity === "0") continue;
        out.push({
          border: parseFloat(st.borderTopWidth) || 0,
          radius: parseFloat(st.borderTopLeftRadius) || 0,
          cardRadius,
        });
      }
    }
    return out;
  }, { sel: HAND_CARDS, gold: `rgb(${[1, 3, 5].map((at) => parseInt(Colors.action.slice(at, at + 2), 16)).join(", ")})` });

  expect(marks.length, "no giveable card carries a marker at all").toBeGreaterThan(0);
  for (const m of marks) {
    expect(
      m.border,
      `a giveable marker draws a ${m.border}pt border — under the fan's overlap only its top ` +
        `edge survives, and those join into one line across the whole run`
    ).toBe(0);
    expect(
      m.radius,
      `a giveable marker is rounded to ${m.radius} against the card's own ${m.cardRadius}, ` +
        `so it does not follow the card's cutout`
    ).toBeGreaterThan(0);
  }
});
