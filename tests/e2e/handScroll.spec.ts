// tests/e2e/handScroll.spec.ts — a hand too wide for the phone, under a
// finger (#531).
//
// A three-player deal gives a seat 18 cards and the exchange a nineteenth, the
// widest hand the game reaches. On the smallest real phone that row does not fit
// its window, so part of the hand is out of sight and has to be brought in. Reaching for it and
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
import { DEAL_SIZE, openSeededGame } from "./helpers/offlineSeed";
import { PAST_HOLD_MS } from "./helpers/press";
import { HAND_CARDS, HAND_SELECTED, TABLE } from "./helpers/selectors";

/** iPhone SE landscape — the smallest real phone, and the worst case. */
const VIEWPORT = { width: 568, height: 320 };
/** The widest hand anyone holds, whatever §3 says today: the widest deal's, with the exchange's card. */
const MAX_HAND = DEAL_SIZE[3] + 1;
/** Hidden past this, `reach` stays a few points above zero, so a row that never moved cannot pass. */
const MIN_HIDDEN = 10;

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
  { from, to, y, holdMs }: { from: number; to: number; y: number; holdMs: number }
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchEnd" | "touchMove", x: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      // A stable id, or Chromium reads each move as a new finger arriving.
      touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }],
    });

  await send("touchStart", from);
  if (holdMs > 0) await page.waitForTimeout(holdMs);
  // In steps, not one jump: both the row's travel and the drop slot are read
  // from where the finger is, and one sample is one decision.
  // Paced: Chromium coalesces synthetic touch moves sent back to back, and a
  // drag that arrives as two samples measures two samples.
  for (let i = 1; i <= 16; i++) {
    await send("touchMove", from + ((to - from) * i) / 16);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(100);
  await send("touchEnd", to);
  await page.waitForTimeout(400);
}

async function openBigHand(page: Page, baseURL: string, seats: 2 | 3 | 4 = 2, cards = MAX_HAND): Promise<HandCard[]> {
  await page.setViewportSize(VIEWPORT);
  await openSeededGame(page, baseURL, seats, cards);
  await page.locator(TABLE).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  const row = await handRow(page);
  expect(row.length, "the seeded hand rendered no cards").toBeGreaterThan(4);
  return row;
}

test.use({ hasTouch: true });

test.describe("a hand wider than the phone", () => {
  test("moves under a finger that has not held anything", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const before = await openBigHand(page, baseURL!);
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
  });

  test("still reorders under a finger that held first", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const before = await openBigHand(page, baseURL!);
    const win = await handWindow(page);

    // The leftmost card the window actually shows, dragged to the right-hand
    // end of what is on screen.
    const held = before.find((c) => c.x > win.left + 8);
    expect(held, "no card is inside the hand's own window").toBeDefined();
    await finger(page, {
      from: held!.x + 4,
      to: win.right - 12,
      y: held!.y,
      holdMs: PAST_HOLD_MS,
    });

    const after = await handRow(page);
    const labels = after.map((c) => c.label);
    expect(labels, "a card was lost or duplicated by the drag").toHaveLength(before.length);
    expect(
      labels.indexOf(held!.label),
      `a finger held ${held!.label} and dragged it right, and the hand reads ${labels.join(", ")}`
    ).toBeGreaterThan(before.map((c) => c.label).indexOf(held!.label));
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

    const picked = await page.locator(HAND_SELECTED).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    expect(
      new Set(picked),
      `sliding from ${first.label} to ${last.label} picked ${picked.join(", ") || "nothing"}`
    ).toEqual(new Set(before.slice(0, PICKED).map((c) => c.label)));
    expect((await handRow(page)).map((c) => c.label), "a slide rearranged the hand").toEqual(before.map((c) => c.label));
  });
});
