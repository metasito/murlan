// tests/e2e/helpers/handFit.ts — a full hand can be read, picked and seen past, on every phone; handFit*.spec.ts split the phones.
//
// Each card is measured by what a finger actually reaches: `elementFromPoint`
// along the row, never a box. The pressables overlap, so their rects say nothing about which card a
// point belongs to; the span where a card wins is its strip. That strip has to hold the card's
// whole index, rank over suit, and be a finger tall. The hand also has to leave the table to the
// table: no seat and no pile card under it, and no card scrolled out of sight that could fit.
import type { Page } from "@playwright/test";
import { INDEX_SUIT_SIZE, INDEX_SUIT_Y, rankInset } from "../../../components/cardFaceModel";
import { MIN_STRIP_PT } from "../../../components/handLayout";
import { TOUCH_TARGET_MIN } from "../../../lib/tokens";
import { test, expect } from "../fixtures";
import { DEAL_SIZE, exchangeSave, openSeededGame } from "./offlineSeed";
import { resumeToExchangePrompt } from "./exchangePrompt";
import { playAnyLegal } from "./bot.ts";
import { PHONES } from "./phones";
import { HAND_CARDS, HAND_ZONE, TABLE, TABLE_SCREEN } from "./selectors";
import { atRest } from "./settle";

export const LANDSCAPE = [...PHONES, { name: "iPhone SE 2nd gen", width: 667, height: 375 }];
const PORTRAIT = [
  { name: "iPhone SE portrait", width: 320, height: 568 },
  { name: "iPhone SE 2nd gen portrait", width: 375, height: 667 },
  { name: "iPhone 12 portrait", width: 390, height: 844 },
];
/** A four-seat deal gives 13 or 14; three seats give 18, the most a hand holds and the one that may scroll. */
const DEALS = [
  { seats: 4, n: 13 },
  { seats: 4, n: 14 },
  { seats: 3, n: 18 },
] as const;
/** The browser rounds each box to a layout unit, and the scan steps half of one. */
const SLACK = 1;
/** The most of the screen's height the hand may take, its arc and crop included. */
const HAND_HEIGHT_SHARE = 0.3;

interface Measured {
  /** The card's whole hit box is inside the hand's window, not panned out of it. */
  inWindow: boolean;
  /** Not choosable now (mid-exchange, a card that cannot be given), so drawn under the ones that are. */
  refused: boolean;
  label: string;
  stripW: number;
  stripH: number;
  indexW: number;
  /** The index column the layout floors a step at, glyph centred in it. */
  columnW: number;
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
      const win = document.querySelector('[data-testid="hand-window"]')!.getBoundingClientRect();
      return [...document.querySelectorAll(cards)].map((pressable) => {
        const wrap = pressable.closest('[data-testid^="hand-card-"]')!;
        const me = wrap.getAttribute("data-testid")!;
        const box = wrap.querySelector<HTMLElement>('[data-testid="card-box"]')!;
        const h = box.offsetHeight;
        // The rank is the topmost drawn text; a screen reader's hint is a 1px box and is not it.
        const ranks = [...box.querySelectorAll<HTMLElement>("div")].filter(
          (el) =>
            el.childElementCount === 0 && (el.textContent ?? "").trim() !== "" && getComputedStyle(el).position === "absolute" && el.offsetWidth > 2
        );
        const rankEl = ranks.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
        // The fan tilts every card, and a tilted box's bounding rect overhangs its corners, so the
        // index is read in the card's own frame and rotated back onto the screen. The rank's own
        // glyphs, not its column: the column is a fixed share of the card with the glyph centred
        // in it, so its corners are paper.
        let tilt = 0;
        for (let el: Element | null = rankEl; el && el !== document.body; el = el.parentElement) {
          const t = getComputedStyle(el).transform;
          if (t !== "none") {
            const m = new DOMMatrix(t);
            tilt += Math.atan2(m.b, m.a);
          }
        }
        const [cos, sin] = [Math.abs(Math.cos(tilt)), Math.abs(Math.sin(tilt))];
        const unrotated = (r: DOMRect) => {
          const d = cos * cos - sin * sin;
          return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, w: (r.width * cos - r.height * sin) / d, h: (r.height * cos - r.width * sin) / d };
        };
        const range = document.createRange();
        range.selectNodeContents(rankEl);
        const glyph = unrotated(range.getBoundingClientRect());
        const column = unrotated(rankEl.getBoundingClientRect());
        const at = (c: { x: number; y: number }, dx: number, dy: number): [number, number] => [
          c.x + dx * Math.cos(tilt) - dy * Math.sin(tilt),
          c.y + dx * Math.sin(tilt) + dy * Math.cos(tilt),
        ];
        // Its two ends, at mid-height: the cards of a row overlap side by side, and a line box's top
        // and bottom are leading that can overhang the paper.
        const ix = glyph.w / 2 - slack;
        const suitDy = -column.h / 2 + (ratios.suitY - ratios.inset) * h;
        const suitHalf = (ratios.suitSize * h) / 2 - slack;
        const points: [string, number, number][] = [
          ["rank left", ...at(glyph, -ix, 0)],
          ["rank right", ...at(glyph, ix, 0)],
          ["suit left", ...at(column, -suitHalf, suitDy)],
          ["suit right", ...at(column, suitHalf, suitDy)],
        ];
        const [midX, midY] = [glyph.x, glyph.y];
        const w = glyph.w;
        const stripW = run((x) => owner(x, midY), 0, window.innerWidth, midX, me);
        const stripH = run((y) => owner(midX, y), 0, window.innerHeight - 1, midY, me);
        const hit = pressable.getBoundingClientRect();
        return {
          inWindow: hit.left >= win.left - slack && hit.right <= win.right + slack,
          refused: pressable.getAttribute("aria-disabled") === "true",
          label: pressable.getAttribute("aria-label") ?? me,
          stripW,
          stripH,
          indexW: w,
          columnW: column.w,
          lostIndex: points.filter(([, x, y]) => owner(x, y) !== me).map(([what]) => what),
        };
      });
    },
    {
      cards: HAND_CARDS,
      slack: SLACK,
      ratios: { inset: rankInset(1), suitY: INDEX_SUIT_Y, suitSize: INDEX_SUIT_SIZE },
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

/**
 * Every card in sight has its whole index in a strip a finger tall, at least `MIN_STRIP_PT` wide. A
 * row may scroll only where it already steps at that floor; then the cards out of its window are
 * the pan's, and the ones inside are measured.
 */
async function expectReadable(page: Page, n: number): Promise<boolean> {
  const all = await measure(page);
  expect(all.length, `the seeded hand holds ${n}`).toBe(n);
  const scrolls = (await page.getByTestId("hand-window").evaluate((el) => getComputedStyle(el).overflow)) !== "visible";
  const cards = all.filter((c) => !c.refused && (!scrolls || c.inWindow));
  expect(cards.length, "no card of the hand is in sight").toBeGreaterThan(n / 2);
  for (const c of cards) {
    expect(c.lostIndex, `${c.label}: its index is covered or taken by another card at`).toEqual([]);
    expect(c.stripW, `${c.label}: its strip is ${c.stripW}px, narrower than its ${c.indexW.toFixed(1)}px index`).toBeGreaterThanOrEqual(c.indexW - SLACK);
    expect(c.stripW, `${c.label}: its strip is ${c.stripW}px`).toBeGreaterThanOrEqual(MIN_STRIP_PT - SLACK);
    expect(c.stripH, `${c.label}: its strip is ${c.stripH}px tall`).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN - SLACK);
  }
  if (scrolls) {
    const floor = Math.max(MIN_STRIP_PT, ...cards.map((c) => c.columnW)) + SLACK;
    const widest = Math.max(...cards.slice(0, -1).map((c) => c.stripW));
    expect(widest, `the row scrolls with strips up to ${widest}px, where it could have stepped narrower`).toBeLessThanOrEqual(floor);
  }
  return scrolls;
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

export function handFitTests(phones: readonly { name: string; width: number; height: number }[]): void {
  for (const phone of phones) {
    for (const { seats, n } of DEALS) {
      const hand = `a ${n}-card hand at ${seats} seats`;
      test(`every card of ${hand} is readable, reachable and leaves the table seen, on turn — ${phone.name}`, async ({ page, baseURL }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.setViewportSize({ width: phone.width, height: phone.height });
        await openSeededGame(page, baseURL!, seats, n, 0, true);
        await atRest(page, HAND_ZONE);
        // A row that scrolls hides the opening card from the helper that plays one; its table is checked as dealt.
        if (await expectReadable(page, n)) return expectTableSeen(page, phone, (seats - 1) * 3);

        expect(await playAnyLegal(page), "no legal opening play was found").not.toBeNull();
        await atRest(page, TABLE);
        // Every other seat's ring, name and fan, and the card just played.
        await expectTableSeen(page, phone, (seats - 1) * 3 + 1);
      });

      // The far hand is the smaller one, and the turn is somebody else's most of the time.
      test(`every card of ${hand} is readable and leaves the table seen, off turn — ${phone.name}`, async ({ page, baseURL }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: phone.width, height: phone.height });
        await openSeededGame(page, baseURL!, seats, n, 1, true);
        await atRest(page, HAND_ZONE);
        await expectReadable(page, n);
        await expectTableSeen(page, phone, (seats - 1) * 3);
      });
    }

    // Mid-exchange the giveable cards are drawn raised over their neighbours.
    test(`every card is readable and reachable mid-exchange — ${phone.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: phone.width, height: phone.height });
      await resumeToExchangePrompt(page, baseURL!, exchangeSave({ seats: 2, hand: DEAL_SIZE[2], winner: 0, loser: 1 }));
      await atRest(page, TABLE_SCREEN);
      await expectReadable(page, await page.locator(HAND_CARDS).count());
    });
  }
}

export function portraitTests(): void {
  for (const phone of PORTRAIT) {
    test(`the table asks to be turned rather than fitting a hand — ${phone.name}`, async ({ page, baseURL }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: phone.width, height: phone.height });
      await openSeededGame(page, baseURL!, 4, 13);
      await expect(page.getByTestId("rotate-overlay")).toBeVisible({ timeout: 30_000 });
    });
  }
}
