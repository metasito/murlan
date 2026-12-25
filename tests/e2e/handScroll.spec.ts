// tests/e2e/handScroll.spec.ts — a hand too wide for the phone, under a
// finger (#531).
//
// A three-player deal gives a seat 18 cards and the exchange a nineteenth, the
// widest hand the game reaches. On the smallest real phone, with a notch beside it, that row does not fit
// its window even at the smallest its cards are drawn, so part of the hand is out of sight and has to be brought in. Reaching for it and
// rearranging it are then two things one finger has to mean.
//
// Only a real touch can tell them apart. Attaching a gesture to the row makes
// react-native-gesture-handler write `touch-action: none` onto it
// (`GestureHandlerWebDelegate.js:103`), which stops a browser scrolling it;
// `pan-x`, the obvious remedy, hands the browser the finger and the drag stops
// reordering. Both were measured, and a mouse — which `touch-action` says
// nothing about — passes either way. So the gesture arbitrates instead, and
// these two tests are the two answers it has to keep giving.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { DEAL_SIZE, offlineSave, openSeededGame, resumeSaved, type SaveOptions } from "./helpers/offlineSeed";
import { PAST_HOLD_MS } from "./helpers/press";
import { HAND_CARDS, HAND_SELECTED, TABLE } from "./helpers/selectors";
import { setSafeArea } from "./helpers/safeArea";
import { atRest } from "./helpers/settle";
import { SETTINGS_KEY } from "../../lib/storageKeys";

/** Whether GIOCA answers a refused play: what the move asks for stands at its full strength. */
const refusedAloud = (page: Page) =>
  page.getByTestId("btn-gioca-sub").evaluateAll((els) => els.some((el) => getComputedStyle(el.parentElement!).opacity === "1"));

/** iPhone SE landscape — the smallest real phone, and the worst case. */
const VIEWPORT = { width: 568, height: 320 };
/** What a notch takes of its left side. */
const NOTCH = 48;
/** The widest hand anyone holds, whatever §3 says today: the widest deal's, with the exchange's card. */
const MAX_HAND = DEAL_SIZE[3] + 1;
/** Hidden past this, `reach` stays a few points above zero, so a row that never moved cannot pass. */
const MIN_HIDDEN = 10;
/** A pair at the second and third place of the viewer's hand, and no three anywhere. */
const PAIR_HAND = [
  ["4_hearts", "5_spades", "5_hearts", "7_clubs", "9_diamonds", "J_spades", "K_hearts"],
  ["6_spades", "8_clubs"],
  ["6_hearts", "8_spades"],
  ["6_clubs", "8_hearts"],
];

interface HandCard {
  label: string;
  x: number;
  y: number;
}

/** The hand as it is actually laid out, left to right — clipped cards included. */
async function handRow(page: Page): Promise<HandCard[]> {
  const found: HandCard[] = [];
  for (const card of await page.locator(HAND_CARDS).all()) {
    const box = await card.boundingBox();
    const label = await card.getAttribute("aria-label");
    if (box && label) found.push({ label, x: box.x, y: box.y + box.height / 2 });
  }
  return found.sort((a, b) => a.x - b.x);
}

/**
 * The window the row is moved under: the clipping box, and how much row is
 * hidden. A finger outside it lands on the felt, which is how this spec spent
 * three runs measuring nothing.
 */
async function handWindow(page: Page): Promise<{ left: number; right: number; hidden: number }> {
  // Walked up from a card, not searched for: the screen's own clipping boxes also hold a wider child.
  const found = await page.evaluate((cards) => {
    for (let el = document.querySelector(cards)?.parentElement ?? null; el; el = el.parentElement) {
      const child = el.firstElementChild;
      if (child === null || !["hidden", "clip"].includes(getComputedStyle(el).overflow)) continue;
      const win = el.getBoundingClientRect();
      const row = child.getBoundingClientRect();
      if (row.width > win.width + 1) return { left: win.left, right: win.right, hidden: row.width - win.width };
    }
    return null;
  }, HAND_CARDS);
  expect(
    found,
    "no clipped row — this viewport did not overflow, so nothing here is under test"
  ).not.toBeNull();
  return found!;
}

/**
 * A finger, through CDP. `page.touchscreen` taps and does not drag, and
 * `page.mouse` is not a finger: `touch-action` governs touch alone, so a mouse
 * would pass these whatever the CSS did.
 */
async function finger(
  page: Page,
  { from, to, y, holdMs, toY = y, end = "touchEnd", beforeEnd }: {
    from: number;
    to: number;
    y: number;
    holdMs: number;
    toY?: number;
    end?: "touchEnd" | "touchCancel";
    /** Run with the finger still down at the end of its way. */
    beforeEnd?: (move: (x: number) => Promise<void>) => Promise<void>;
  }
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchEnd" | "touchMove" | "touchCancel", x: number, atY = y) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      // A stable id, or Chromium reads each move as a new finger arriving.
      touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y: atY, id: 1, radiusX: 6, radiusY: 6, force: 1 }],
    });

  await send("touchStart", from);
  if (holdMs > 0) await page.waitForTimeout(holdMs); // fixed wait on purpose: the hold's length is what the app reads
  // In steps, not one jump: both the row's travel and the drop slot are read
  // from where the finger is, and one sample is one decision.
  // Paced: Chromium coalesces synthetic touch moves sent back to back, and a
  // drag that arrives as two samples measures two samples.
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await send("touchMove", from + ((to - from) * i) / steps, y + ((toY - y) * i) / steps);
    await page.waitForTimeout(16); // fixed wait on purpose: a finger's pace, one move a frame
  }
  await page.waitForTimeout(100); // fixed wait on purpose: a finger that rests before it lifts throws nothing
  await beforeEnd?.(async (x) => {
    for (let i = 1; i <= steps; i++) {
      await send("touchMove", to + ((x - to) * i) / steps, toY);
      // fixed wait on purpose: the pace of the finger, one sample a frame
      await page.waitForTimeout(16);
    }
  });
  await send(end, to);
}

async function openBigHand(page: Page, baseURL: string, seats: 2 | 3 | 4 = 2, cards = MAX_HAND, notch = 0): Promise<HandCard[]> {
  await page.setViewportSize(VIEWPORT);
  await openSeededGame(page, baseURL, seats, cards);
  await page.locator(TABLE).waitFor({ timeout: 30_000 });
  if (notch > 0) await setSafeArea(page, notch, 0, 0);
  else await atRest(page, HAND_CARDS);
  const row = await handRow(page);
  expect(row.length, "the seeded hand rendered no cards").toBeGreaterThan(4);
  return row;
}

test.use({ hasTouch: true });

test.describe("a hand wider than the phone", () => {
  test("moves under a finger that has not held anything, and reorders under one that held first", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const before = await openBigHand(page, baseURL!, 2, MAX_HAND, NOTCH);
    const win = await handWindow(page);

    // No hold in front of it: a player reaching for the far end of their own
    // hand, which has to move the row rather than a card.
    // Further than the row can go: the pan stops at the hand's own end, and a
    // finger short of it would measure the harness's dropped moves instead.
    const travel = (win.right - win.left) / 3;
    expect(win.hidden, "the row hides too little to tell a pan from a jitter").toBeGreaterThan(MIN_HIDDEN);
    const reach = Math.min(20, win.hidden / 2 - 1);
    await finger(page, {
      from: win.right - 20,
      to: win.right - 20 - travel,
      y: before[0].y,
      holdMs: 0,
    });

    await atRest(page, HAND_CARDS);
    const after = await handRow(page);
    expect(
      after.map((c) => c.label),
      "a finger that never held anything rearranged the hand"
    ).toEqual(before.map((c) => c.label));
    // That it moved, not how far: Chromium delivers a synthetic drag as a
    // fraction of the moves it is sent, so the distance here measures the
    // harness. The row tracks the finger one-to-one over what does arrive.
    expect(
      before[0].x - after[0].x,
      `the row did not move under the finger (first card ${before[0].x} → ${after[0].x}), so the ` +
        `${Math.round(win.hidden)}px of hand outside the window cannot be reached`
    ).toBeGreaterThan(reach);

    // The leftmost card the window actually shows, dragged to the right-hand
    // end of what is on screen.
    const held = after.find((c) => c.x > win.left + 8);
    expect(held, "no card is inside the hand's own window").toBeDefined();
    await finger(page, {
      from: held!.x + 4,
      to: win.right - 12,
      y: held!.y,
      holdMs: PAST_HOLD_MS,
    });

    await atRest(page, HAND_CARDS);
    const labels = (await handRow(page)).map((c) => c.label);
    expect(labels, "a card was lost or duplicated by the drag").toHaveLength(before.length);
    expect(
      labels.indexOf(held!.label),
      `a finger held ${held!.label} and dragged it right, and the hand reads ${labels.join(", ")}`
    ).toBeGreaterThan(after.map((c) => c.label).indexOf(held!.label));
  });
});

// Where the whole hand fits, nothing needs reaching for, so the same unheld drag picks: every card
// it crosses goes up, which is how a strip narrower than a fingertip is chosen without aiming.
test.describe("a hand the phone holds whole", () => {
  const FULL_HAND = 13;
  const PICKED = 5;

  test("picks the cards an unheld finger slides across, and moves none", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const before = await openBigHand(page, baseURL!, 4, FULL_HAND);
    expect(before.length, "the seeded hand is a full one").toBe(FULL_HAND);
    expect(
      await page.getByTestId("hand-window").evaluate((el) => getComputedStyle(el).overflow),
      "the hand scrolls here, so an unheld drag pans it instead"
    ).toBe("visible");

    const first = before[0];
    const last = before[PICKED - 1];
    const stripMid = (i: number) => (before[i].x + before[i + 1].x) / 2;
    await finger(page, { from: stripMid(0), to: stripMid(PICKED - 1), y: first.y, holdMs: 0 });
    await expect(page.locator(HAND_SELECTED)).toHaveCount(PICKED);

    const picked = await page.locator(HAND_SELECTED).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    expect(
      new Set(picked),
      `sliding from ${first.label} to ${last.label} picked ${picked.join(", ") || "nothing"}`
    ).toEqual(new Set(before.slice(0, PICKED).map((c) => c.label)));
    expect((await handRow(page)).map((c) => c.label), "a slide rearranged the hand").toEqual(before.map((c) => c.label));

    // Back over cards it took in the same touch, the finger gives them back.
    await finger(page, { from: stripMid(PICKED - 1), to: stripMid(0), y: first.y, holdMs: 0 });
    await expect(page.locator(HAND_SELECTED)).toHaveCount(0);
    await finger(page, {
      from: stripMid(0),
      to: stripMid(PICKED - 1),
      y: first.y,
      holdMs: 0,
      beforeEnd: (move) => move(stripMid(1)),
    });
    await expect(page.locator(HAND_SELECTED), "sliding back keeps the cards up to the finger").toHaveCount(2);
  });
});

// Where a finger lets go is where the card is drawn, so only a laid-out page can say that it flew from there.
const PHONES = [
  { name: "844x390", viewport: { width: 844, height: 390 }, playOnLeft: false, home: false },
  { name: "667x375, left-handed", viewport: { width: 667, height: 375 }, playOnLeft: true, home: true },
];

for (const { name, viewport, playOnLeft, home } of PHONES) {
  test.describe(`cards dragged out of the hand, ${name}`, () => {
    const HELD = '[data-testid="held-shadow"]';
    const FLYING = '[data-testid="flying-card"]';
    /** Over the cloth, clear of the hand. */
    const CLOTH = { x: viewport.width / 2 + 30, y: viewport.height * 0.42 };

    async function openHand(page: Page, baseURL: string, o: Partial<SaveOptions> = {}): Promise<HandCard[]> {
      await page.setViewportSize(viewport);
      await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ playOnLeft })] as const);
      await resumeSaved(page, baseURL, offlineSave({ seats: 4, hand: 13, ...o }), { holdTurn: true });
      await atRest(page, HAND_CARDS);
      return handRow(page);
    }
    const names = async (page: Page) => (await handRow(page)).map((c) => c.label);
    /** Every card is in the row, where and as it was. */
    async function expectBack(page: Page, before: HandCard[]): Promise<void> {
      await expect(page.locator(HELD), "a card is still out of the hand").toHaveCount(0);
      await expect(async () => {
        const after = await handRow(page);
        expect(after.map((c) => c.label)).toEqual(before.map((c) => c.label));
        after.forEach((c, i) => {
          expect(Math.abs(c.x - before[i].x), `${c.label} is not back in its slot`).toBeLessThanOrEqual(1);
          expect(Math.abs(c.y - before[i].y), `${c.label} is not back in its slot`).toBeLessThanOrEqual(1);
        });
      }).toPass({ intervals: [50], timeout: 5_000 });
    }
    const up = (card: HandCard) => ({ from: card.x + 10, y: card.y, to: CLOTH.x, toY: CLOTH.y, holdMs: 0 });

    test("one is played where the finger lets go of it, with no hold, and none once the turn has gone", async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const before = await openHand(page, baseURL!);
      const card = before[5];
      let held = { x: 0, y: 0 };
      await finger(page, {
        ...up(card),
        beforeEnd: async () => {
          await expect(page.locator(HELD)).toHaveCount(1);
          await expect(page.locator('[data-testid="held-armed"]'), "nothing says that letting go plays").toHaveCSS("opacity", "1");
          held = await page.locator(HELD).evaluate((el) => {
            const box = el.parentElement!.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          });
          await page.evaluate((flying) => {
            const w = window as unknown as { firstFlight?: { x: number; y: number } };
            const look = () => {
              const box = document.querySelector(flying)?.getBoundingClientRect();
              if (box) w.firstFlight = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
              else requestAnimationFrame(look);
            };
            look();
          }, FLYING);
        },
      });
      await expect.poll(() => names(page)).toEqual(before.map((c) => c.label).filter((l) => l !== card.label));
      const first = await page.evaluate(() => (window as unknown as { firstFlight?: { x: number; y: number } }).firstFlight);
      expect(first, "the card never flew").toBeDefined();
      expect(Math.hypot(first!.x - held.x, first!.y - held.y), "it flew from somewhere else than the finger").toBeLessThanOrEqual(12);

      await expect(page.locator(FLYING)).toHaveCount(0);
      await atRest(page, HAND_CARDS);
      const left = await handRow(page);
      await finger(page, up(left[4]));
      await expect.poll(() => refusedAloud(page), "nothing said why").toBe(true);
      await expectBack(page, left);
    });

    // The way home is one code path at every size, and the narrower phone has the closer cards.
    if (home) test("one goes home when it is let go low, taken away, or cannot be played, and the picked ones come along: to one slot in their own order, and to the table together", async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const before = await openHand(page, baseURL!, { holding: PAIR_HAND, pile: { cards: ["3_clubs", "3_hearts"], by: 3 } });
      const card = before[4];
      await finger(page, { ...up(card), to: card.x + 14, toY: card.y - 40 });
      await expectBack(page, before);
      await finger(page, { ...up(card), end: "touchCancel" });
      await expectBack(page, before);
      expect(await refusedAloud(page), "a card taken home was answered as a play").toBe(false);

      await finger(page, {
        ...up(card),
        beforeEnd: () => expect(page.locator('[data-testid="held-armed"]'), "a play the table refuses looks ready").toHaveCSS("opacity", "0"),
      });
      await expect.poll(() => refusedAloud(page), "nothing said why").toBe(true);
      await expectBack(page, before);

      const labels = before.map((c) => c.label);
      for (const i of [1, 2]) await page.touchscreen.tap(before[i].x + 10, before[i].y);
      await expect(page.locator(HAND_SELECTED)).toHaveCount(2);
      const [picked, others] = [labels.slice(1, 3), labels.filter((_, i) => i !== 1 && i !== 2)];

      const grabbed = (await handRow(page))[2];
      await finger(page, { from: grabbed.x + 10, y: grabbed.y, to: before.at(-1)!.x + 40, holdMs: PAST_HOLD_MS });
      await expect(page.locator(HELD)).toHaveCount(0);
      await expect.poll(() => names(page)).toEqual([...others, ...picked]);

      await atRest(page, HAND_CARDS);
      const last = (await handRow(page)).at(-1)!;
      await finger(page, { ...up(last), beforeEnd: () => expect(page.locator(HELD)).toHaveCount(2) });
      await expect.poll(() => names(page)).toEqual(others);
    });
  });
}
