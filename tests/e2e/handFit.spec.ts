// tests/e2e/handFit.spec.ts — a full hand can be read, picked and seen past, on every phone.
//
// Each card is measured by what a finger actually reaches: `elementFromPoint`
// along the row, never a box. The pressables overlap, so their rects say nothing about which card a
// point belongs to; the span where a card wins is its strip. That strip has to hold the card's
// whole index, rank over suit, and be a finger tall. The hand also has to leave the table to the
// table: no seat and no pile card under it, and no card scrolled out of sight that could fit.
import type { Page } from "@playwright/test";
import { CARD_H, CARD_W, INDEX_SUIT_SIZE, INDEX_SUIT_Y, INDEX_W, jokerIndex, rankMark } from "../../components/cardFaceModel";
import { RANK_GLYPHS } from "../../components/rankGlyphs.generated";
import { MIN_STRIP_PT } from "../../components/handLayout";
import { createDeck } from "../../lib/game/gameEngine";
import { TOUCH_TARGET_MIN } from "../../lib/tokens";
import { test, expect } from "./fixtures";
import { DEAL_SIZE, exchangeSave, openSeededGame } from "./helpers/offlineSeed";
import { resumeToExchangePrompt } from "./helpers/exchangePrompt";
import { playAnyLegal } from "./helpers/bot.ts";
import { PHONES } from "./helpers/phones";
import { HAND_CARDS, HAND_ZONE, TABLE, TABLE_SCREEN } from "./helpers/selectors";
import { atRest } from "./helpers/settle";

type Phone = { name: string; width: number; height: number };
const LANDSCAPE: Phone[] = [...PHONES, { name: "iPhone SE 2nd gen", width: 667, height: 375 }];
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
/** One failure leaves the other phones of its hand still judged. */
const soft = expect.configure({ soft: true });
/** The browser rounds each box to a layout unit, and the scan steps half of one. */
const SLACK = 1;
/** The most of the screen's height the hand may take, its arc and crop included. */
const HAND_HEIGHT_SHARE = 0.3;

/** Where each card's index stands on a card one point wide: its rank's middle and half its width, and its suit's. A Joker's word turns down the column, and has no suit. */
const INDEXES = Object.fromEntries(
  createDeck().map((card) => {
    const [w, h] = [1, CARD_H(1) / CARD_W(1)];
    if (!card.suit) {
      const { word } = jokerIndex(w, h);
      return [card.id, { x: word.x, rankY: word.y, rankHalf: word.size / 2, suitY: word.y, suitHalf: word.size / 2 }];
    }
    const { x, y, size } = rankMark(w, h);
    return [card.id, { x, rankY: y, rankHalf: (RANK_GLYPHS[card.rank].across * size) / 20, suitY: h * INDEX_SUIT_Y, suitHalf: (h * INDEX_SUIT_SIZE) / 2 }];
  })
);

interface Measured {
  /** The card's whole hit box is inside the hand's window, not panned out of it. */
  inWindow: boolean;
  /** Not choosable now (mid-exchange, a card that cannot be given), so drawn under the ones that are. */
  refused: boolean;
  label: string;
  stripW: number;
  stripH: number;
  indexW: number;
  /** The index column the layout floors a step at. */
  columnW: number;
  /** Points of the index a tap there gives to another card, or to none. */
  lostIndex: string[];
}

async function measure(page: Page): Promise<Measured[]> {
  return page.evaluate(
    ({ cards, slack, indexes, column }) => {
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
        const index = indexes[me.replace("hand-card-", "")];
        // The fan tilts every card, and a tilted box's bounding rect overhangs its corners, so the
        // index is placed in the card's own frame and rotated onto the screen about its middle.
        let tilt = 0;
        let by = 1;
        for (let el: Element | null = box; el && el !== document.body; el = el.parentElement) {
          const t = getComputedStyle(el).transform;
          if (t !== "none") {
            const m = new DOMMatrix(t);
            tilt += Math.atan2(m.b, m.a);
            by *= Math.hypot(m.a, m.b);
          }
        }
        const w = box.offsetWidth * by;
        const drawn = box.getBoundingClientRect();
        const at = (x: number, y: number): [number, number] => {
          const [dx, dy] = [x * w - w / 2, y * w - (box.offsetHeight * by) / 2];
          return [
            (drawn.left + drawn.right) / 2 + dx * Math.cos(tilt) - dy * Math.sin(tilt),
            (drawn.top + drawn.bottom) / 2 + dx * Math.sin(tilt) + dy * Math.cos(tilt),
          ];
        };
        const give = slack / w;
        const points: [string, number, number][] = [
          ["rank left", ...at(index.x - index.rankHalf + give, index.rankY)],
          ["rank right", ...at(index.x + index.rankHalf - give, index.rankY)],
          ["suit left", ...at(index.x - index.suitHalf + give, index.suitY)],
          ["suit right", ...at(index.x + index.suitHalf - give, index.suitY)],
        ];
        const [midX, midY] = at(index.x, index.rankY);
        const stripW = run((x) => owner(x, midY), 0, window.innerWidth, midX, me);
        const stripH = run((y) => owner(midX, y), 0, window.innerHeight - 1, midY, me);
        const hit = pressable.getBoundingClientRect();
        return {
          inWindow: hit.left >= win.left - slack && hit.right <= win.right + slack,
          refused: pressable.getAttribute("aria-disabled") === "true",
          label: pressable.getAttribute("aria-label") ?? me,
          stripW,
          stripH,
          indexW: 2 * index.rankHalf * w,
          columnW: column * w,
          lostIndex: points.filter(([, x, y]) => owner(x, y) !== me).map(([what]) => what),
        };
      });
    },
    {
      cards: HAND_CARDS,
      slack: SLACK,
      indexes: INDEXES,
      column: INDEX_W,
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
async function expectReadable(page: Page, n: number, where: string): Promise<boolean> {
  const all = await measure(page);
  soft(all.length, `${where}: the seeded hand holds ${n}`).toBe(n);
  const scrolls = (await page.getByTestId("hand-window").evaluate((el) => getComputedStyle(el).overflow)) !== "visible";
  const cards = all.filter((c) => !c.refused && (!scrolls || c.inWindow));
  soft(cards.length, `${where}: no card of the hand is in sight`).toBeGreaterThan(n / 2);
  for (const c of cards) {
    const card = `${where}, ${c.label}`;
    soft(c.lostIndex, `${card}: its index is covered or taken by another card at`).toEqual([]);
    soft(c.stripW, `${card}: its strip is ${c.stripW}px, narrower than its ${c.indexW.toFixed(1)}px index`).toBeGreaterThanOrEqual(c.indexW - SLACK);
    soft(c.stripW, `${card}: its strip is ${c.stripW}px`).toBeGreaterThanOrEqual(MIN_STRIP_PT - SLACK);
    soft(c.stripH, `${card}: its strip is ${c.stripH}px tall`).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN - SLACK);
  }
  if (scrolls) {
    const floor = Math.max(MIN_STRIP_PT, ...cards.map((c) => c.columnW)) + SLACK;
    const widest = Math.max(...cards.slice(0, -1).map((c) => c.stripW));
    soft(widest, `${where}: the row scrolls with strips up to ${widest}px, where it could have stepped narrower`).toBeLessThanOrEqual(floor);
  }
  return scrolls;
}

/** The hand's share of the screen, and nothing of the table under it. */
async function expectTableSeen(page: Page, phone: Phone, minBoxes: number, where: string): Promise<void> {
  const hand = await rectsOf(page, `${HAND_ZONE} [data-testid="card-box"]`);
  const top = Math.min(...hand.map((r) => r.t));
  soft((phone.height - top) / phone.height, `${where}: the hand reaches up to ${top.toFixed(0)}px`).toBeLessThan(HAND_HEIGHT_SHARE);
  const table = [
    ...(await rectsOf(page, `${TABLE} [data-testid="pile-card"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-ring"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-name"]`)),
    ...(await rectsOf(page, `${TABLE} [data-testid="seat-back"]`)),
  ];
  soft(table.length, `${where}: neither the pile nor the seats were found`).toBeGreaterThanOrEqual(minBoxes);
  const covered = table.filter((t) => hand.some((c) => overlap(c, t)));
  soft(covered, `${where}: the hand covers part of the pile or a seat`).toEqual([]);
}

/** The table laid out again at `phone`'s size, and still. */
async function turnTo(page: Page, phone: Phone): Promise<void> {
  await page.setViewportSize({ width: phone.width, height: phone.height });
  await atRest(page, TABLE_SCREEN);
}

for (const { seats, n } of DEALS) {
  const hand = `a ${n}-card hand at ${seats} seats`;
  /** Every other seat's ring, name and fan. */
  const others = (seats - 1) * 3;

  test(`every card of ${hand} is readable, reachable and leaves the table seen, on turn, on every phone`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: LANDSCAPE[0].width, height: LANDSCAPE[0].height });
    await openSeededGame(page, baseURL!, seats, n, 0, true);
    const whole: Phone[] = [];
    for (const phone of LANDSCAPE) {
      await turnTo(page, phone);
      const where = `${phone.name}, ${hand}, on turn`;
      if (!(await expectReadable(page, n, where))) whole.push(phone);
      await expectTableSeen(page, phone, others, where);
    }

    // A row that scrolls hides the opening card from the helper that plays one, so only a phone that shows the whole hand plays.
    if (whole.length === 0) return;
    await turnTo(page, whole[0]);
    expect(await playAnyLegal(page), "no legal opening play was found").not.toBeNull();
    for (const phone of whole) {
      await turnTo(page, phone);
      await expectTableSeen(page, phone, others + 1, `${phone.name}, ${hand}, a card played`);
    }
  });

  // The far hand is the smaller one, and the turn is somebody else's most of the time.
  test(`every card of ${hand} is readable and leaves the table seen, off turn, on every phone`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: LANDSCAPE[0].width, height: LANDSCAPE[0].height });
    await openSeededGame(page, baseURL!, seats, n, 1, true);
    for (const phone of LANDSCAPE) {
      await turnTo(page, phone);
      const where = `${phone.name}, ${hand}, off turn`;
      await expectReadable(page, n, where);
      await expectTableSeen(page, phone, others, where);
    }
  });
}

// Mid-exchange the giveable cards are drawn raised over their neighbours.
test("every card is readable and reachable mid-exchange, on every phone", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: LANDSCAPE[0].width, height: LANDSCAPE[0].height });
  await resumeToExchangePrompt(page, baseURL!, exchangeSave({ seats: 2, hand: DEAL_SIZE[2], winner: 0, loser: 1 }));
  const n = await page.locator(HAND_CARDS).count();
  for (const phone of LANDSCAPE) {
    await turnTo(page, phone);
    await expectReadable(page, n, `${phone.name}, mid-exchange`);
  }
});

test("the table asks to be widened rather than fitting a hand, in every upright window of a mouse", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: LANDSCAPE[0].width, height: LANDSCAPE[0].height });
  await openSeededGame(page, baseURL!, 4, 13);
  const overlay = page.getByTestId("rotate-overlay");
  for (const phone of PORTRAIT) {
    await page.setViewportSize({ width: LANDSCAPE[0].width, height: LANDSCAPE[0].height });
    await expect(overlay, `before ${phone.name}`).toBeHidden();
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await soft(overlay, phone.name).toBeVisible();
  }
});

test("a table opened upright asks to be turned from its first picture, and is there once it is", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const [upright, lying] = [PORTRAIT[2], LANDSCAPE[0]];
  await page.setViewportSize({ width: upright.width, height: upright.height });
  await openSeededGame(page, baseURL!, 4, 13);
  const overlay = page.getByTestId("rotate-overlay");
  await expect(overlay).toBeVisible();
  const box = (await overlay.boundingBox())!;
  expect([box.x, box.y, box.width, box.height], "the table shows beside it").toEqual([0, 0, upright.width, upright.height]);
  await page.setViewportSize({ width: lying.width, height: lying.height });
  await expect(overlay).toBeHidden();
  await expectReadable(page, 13, `${lying.name}, opened upright`);
});
