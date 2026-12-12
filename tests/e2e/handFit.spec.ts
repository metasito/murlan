// tests/e2e/handFit.spec.ts — a full hand can be read, picked and seen past, on every phone.
//
// Each of the thirteen cards is measured by what a finger actually reaches: `elementFromPoint`
// along the row, never a box. The pressables overlap, so their rects say nothing about which card a
// point belongs to; the span where a card wins is its strip. That strip has to hold the card's
// whole index, rank over suit, and be a finger tall. The hand also has to leave the table to the
// table: no seat and no pile card under it, and no card scrolled out of sight.
import type { Page } from "@playwright/test";
import { INDEX_SUIT_SIZE, INDEX_SUIT_Y, INDEX_X, rankInset } from "../../components/cardFaceModel";
import { TOUCH_TARGET_MIN } from "../../lib/tokens";
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { playAnyLegal } from "./helpers/bot.ts";
import { PHONES } from "./helpers/phones";
import { HAND_CARDS, HAND_ZONE, TABLE } from "./helpers/selectors";
import { atRest } from "./helpers/settle";

const LANDSCAPE = [...PHONES, { name: "iPhone SE 2nd gen", width: 667, height: 375 }];
const PORTRAIT = [
  { name: "iPhone SE portrait", width: 320, height: 568 },
  { name: "iPhone SE 2nd gen portrait", width: 375, height: 667 },
  { name: "iPhone 12 portrait", width: 390, height: 844 },
];
const FULL_HAND = 13;
/** The browser rounds each box to a layout unit, and the scan steps half of one. */
const SLACK = 1;
/** The most of the screen's height the hand may take, its arc and crop included. */
const HAND_HEIGHT_SHARE = 0.3;

interface Measured {
  label: string;
  stripW: number;
  stripH: number;
  indexW: number;
  /** Points of the index a tap there gives to another card, or to none. */
  lostIndex: string[];
}

async function measure(page: Page): Promise<Measured[]> {
  return page.evaluate(
    ({ cards, slack, ratios }) => {
      // The pressable, not the card's wrapper: the wrapper is a whole card wide, and the strip the
      // row hit-tests a finger against is the pressable's.
      const owner = (x: number, y: number) =>
        document.elementFromPoint(x, y)?.closest('[role="button"]')?.closest('[data-testid^="hand-card-"]')?.getAttribute("data-testid") ?? null;
      const run = (along: (t: number) => string | null, from: number, to: number, at: number, me: string) => {
        let lo = at;
        let hi = at;
        while (lo - 0.5 >= from && along(lo - 0.5) === me) lo -= 0.5;
        while (hi + 0.5 <= to && along(hi + 0.5) === me) hi += 0.5;
        return along(at) === me ? hi - lo : 0;
      };
      return [...document.querySelectorAll(cards)].map((pressable) => {
        const wrap = pressable.closest('[data-testid^="hand-card-"]')!;
        const me = wrap.getAttribute("data-testid")!;
        const box = wrap.querySelector<HTMLElement>('[data-testid="card-box"]')!;
        const h = box.offsetHeight;
        const ranks = [...box.querySelectorAll<HTMLElement>("div")].filter(
          (el) => el.childElementCount === 0 && (el.textContent ?? "").trim() !== "" && getComputedStyle(el).position === "absolute"
        );
        const rank = ranks.map((el) => el.getBoundingClientRect()).sort((a, b) => a.top - b.top)[0];
        const cardTop = rank.top - ratios.inset * h;
        const suitY = cardTop + ratios.suitY * h;
        const suitX = rank.left + ratios.indexX * box.offsetWidth;
        const suitHalf = (ratios.suitSize * h) / 2 - slack;
        const points: [string, number, number][] = [
          ["rank top-left", rank.left + slack, rank.top + slack],
          ["rank top-right", rank.right - slack, rank.top + slack],
          ["rank bottom-left", rank.left + slack, rank.bottom - slack],
          ["rank bottom-right", rank.right - slack, rank.bottom - slack],
          ["suit left", suitX - suitHalf, suitY],
          ["suit right", suitX + suitHalf, suitY],
        ];
        const midY = (rank.top + rank.bottom) / 2;
        const midX = (rank.left + rank.right) / 2;
        const stripW = run((x) => owner(x, midY), 0, window.innerWidth, midX, me);
        const stripH = run((y) => owner(midX, y), 0, window.innerHeight - 1, midY, me);
        return {
          label: pressable.getAttribute("aria-label") ?? me,
          stripW,
          stripH,
          indexW: rank.width,
          lostIndex: points.filter(([, x, y]) => owner(x, y) !== me).map(([what]) => what),
        };
      });
    },
    {
      cards: HAND_CARDS,
      slack: SLACK,
      ratios: { inset: rankInset(1), suitY: INDEX_SUIT_Y, suitSize: INDEX_SUIT_SIZE, indexX: INDEX_X },
    }
  );
}

/** Every drawn rect of `selector`, in window points. */
const rectsOf = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }))
  );

type Box = { l: number; t: number; r: number; b: number };
const overlap = (a: Box, b: Box) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > SLACK && Math.min(a.b, b.b) - Math.max(a.t, b.t) > SLACK;

async function expectReadable(page: Page): Promise<void> {
  const cards = await measure(page);
  expect(cards.length, "the seeded hand is a full one").toBe(FULL_HAND);
  for (const c of cards) {
    expect(c.lostIndex, `${c.label}: its index is covered or taken by another card at`).toEqual([]);
    expect(c.stripW, `${c.label}: its strip is ${c.stripW}px, narrower than its ${c.indexW.toFixed(1)}px index`).toBeGreaterThanOrEqual(c.indexW - SLACK);
    expect(c.stripH, `${c.label}: its strip is ${c.stripH}px tall`).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN - SLACK);
  }
  expect(
    await page.getByTestId("hand-window").evaluate((el) => getComputedStyle(el).overflow),
    "the row scrolls, so part of the hand is out of sight"
  ).toBe("visible");
}

/** The hand's share of the screen, and nothing of the table under it. */
async function expectTableSeen(page: Page, phone: { height: number }, minBoxes: number): Promise<void> {
  const hand = await rectsOf(page, `${HAND_ZONE} [data-testid="card-box"]`);
  const top = Math.min(...hand.map((r) => r.t));
  expect((phone.height - top) / phone.height, `the hand reaches up to ${top.toFixed(0)}px`).toBeLessThan(HAND_HEIGHT_SHARE);
  const table = [
    ...(await rectsOf(page, `${TABLE} [data-testid="pile-card"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-ring"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-name"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-back"]`)),
  ];
  expect(table.length, "neither the pile nor the seats were found").toBeGreaterThanOrEqual(minBoxes);
  const covered = table.filter((t) => hand.some((c) => overlap(c, t)));
  expect(covered, "the hand covers part of the pile or a seat").toEqual([]);
}

for (const phone of LANDSCAPE) {
  test(`every card of a full hand is readable, reachable and leaves the table seen, on turn — ${phone.name}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await openSeededGame(page, baseURL!, 4, FULL_HAND, 0, true);
    await atRest(page, HAND_ZONE);
    await expectReadable(page);

    expect(await playAnyLegal(page), "no legal opening play was found").not.toBeNull();
    await expect(page.locator(HAND_CARDS)).toHaveCount(FULL_HAND - 1);
    await atRest(page, TABLE);
    // Three seats' rings, names and fans, and the card just played.
    await expectTableSeen(page, phone, 10);
  });

  // The far hand is the smaller one, and the turn is somebody else's three times in four.
  test(`every card of a full hand is readable and leaves the table seen, off turn — ${phone.name}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await openSeededGame(page, baseURL!, 4, FULL_HAND, 1, true);
    await atRest(page, HAND_ZONE);
    await expectReadable(page);
    await expectTableSeen(page, phone, 9);
  });
}

for (const phone of PORTRAIT) {
  test(`the table asks to be turned rather than fitting a hand — ${phone.name}`, async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await openSeededGame(page, baseURL!, 4, FULL_HAND);
    await expect(page.getByTestId("rotate-overlay")).toBeVisible({ timeout: 30_000 });
  });
}
