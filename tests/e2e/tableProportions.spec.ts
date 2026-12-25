// tests/e2e/tableProportions.spec.ts — the table on each phone, at each seat count, is drawn where
// `tableRects` solved it and the solved table keeps its rules; beside that, what the solver's rects
// do not name, measured on the page: the seat count badges and the HUD stack off the cards, a side
// seat's middle above the pile's and its medal off the table, the turn pill at the top left with nothing between the two pills but the top
// seat, the pile between the two hands, and no seat name ellipsised.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { DEAL_SIZE, offlineSave } from "./helpers/offlineSeed";
import { HAND_ZONE } from "./helpers/selectors";
import { PHONES } from "./helpers/phones";
import { check, open, turnTo } from "./helpers/tableRectsCheck";
import { INSETS } from "../helpers/phoneTable";
import { gameTable } from "../helpers/tableScenes";

/** `toBeCloseTo` precision: 0 admits half a point, which is sub-pixel rounding. */
const SUB_PIXEL = 0;
/** How far off halfway, as a share of the height, the pile may stand: up onto the suit carved in the table, down hardly at all. */
const PILE_OFF = { up: 0.055, down: 0.03 };

interface Box { x: number; y: number; w: number; h: number }

async function boxes(page: Page) {
  return page.evaluate((handZone) => {
    const one = (sel: string): Box | null => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    };
    const many = (sel: string): Box[] =>
      Array.from(document.querySelectorAll(sel))
        .map((el) => el.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.height > 0)
        .map((b) => ({ x: b.left, y: b.top, w: b.width, h: b.height }));

    return {
      scorePill: one('[data-testid="score-pill"]'),
      menu: one('[data-testid="control-rail"] > div:first-child [role="button"]'),
      topMedal: one('[data-testid="top-seat"] [data-testid="seat-ring"]'),
      topName: one('[data-testid="top-seat"] [data-testid="seat-name"]'),
      topBacks: many('[data-testid="top-seat"] [data-testid="seat-back"]'),
      ownCards: many('[data-testid="hand-row"] [data-testid="card-box"]'),
      pile: one('[data-testid="pile-area"]'),
      hand: one(handZone),
      cloth: one('[data-testid="table-cloth"]'),
      sideSeats: [
        one('[data-testid="side-seat-left"] [data-testid="seat-ring"]'),
        one('[data-testid="side-seat-right"] [data-testid="seat-ring"]'),
      ].filter((b): b is Box => b !== null),
      chrome: [
        ...many('[data-testid="seat-ring"]').map((r) => ({ what: "a seat ring", r })),
        ...many('[data-testid="seat-name"]').map((r) => ({ what: "a seat name", r })),
        ...many('[data-testid="seat-card-count"]').map((r) => ({ what: "a seat badge", r })),
        ...many('[data-testid="game-hud-stack"]').map((r) => ({ what: "the HUD stack", r })),
        ...many('[data-testid="score-pill"]').map((r) => ({ what: "the score pill", r })),
        ...many('[data-testid="btn-gioca"]').map((r) => ({ what: "GIOCA", r })),
        ...many('[data-testid="btn-passa"]').map((r) => ({ what: "PASSA", r })),
      ],
      clippedNames: Array.from(document.querySelectorAll('[data-testid="seat-name"]'))
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent ?? ""),
    };
  }, HAND_ZONE);
}

/** One failure leaves the other phones of its table still judged. */
const soft = expect.configure({ soft: true });

for (const seats of [4, 3, 2] as const)
  test(`the table is drawn in the solver's rects and keeps clear of the cards, on every phone — ${seats} players`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const insets = INSETS["0/0"];
    const save = offlineSave({ seats, hand: DEAL_SIZE[seats] });
    await page.setViewportSize({ width: PHONES[0].width, height: PHONES[0].height });
    await open(page, baseURL!, save, "it", insets);
    for (const phone of PHONES) {
      const where = `${phone.name}, ${seats} players`;
      await turnTo(page, phone, insets);
      await check(page, where, phone, insets, "it", gameTable(save.gameState), { keepsRules: true });

      const b = await boxes(page);
      if (!b.pile || !b.hand) throw new Error(`${where}: the table never rendered`);
      soft(b.sideSeats.length, `${where}: the wrong number of side seats rendered`).toBe(seats === 4 ? 2 : seats === 3 ? 1 : 0);
      soft(b.clippedNames, `${where}: these seat names are ellipsised at their own plate's width: ${b.clippedNames.join(", ")}`).toEqual([]);

      if (seats === 4) {
        if (!b.scorePill) throw new Error(`${where}: a match's table drew no score pill`);
        if (!b.menu || !b.topName || !b.topMedal) throw new Error(`${where}: the table drew no menu button or no top seat`);
        soft(b.scorePill.x, `${where}: the score pill starts right of the menu key`).toBeGreaterThan(b.menu.x + b.menu.w);
        soft(b.scorePill.x + b.scorePill.w, `${where}: the score pill ends short of the top seat`).toBeLessThan(b.topMedal.x);
        soft(b.scorePill.y + b.scorePill.h / 2, `${where}: the score pill stands level with the menu key`).toBeCloseTo(b.menu.y + b.menu.h / 2, SUB_PIXEL);
        soft(b.topName.y, `${where}: the top seat stands level with the score, not under it`).toBeLessThan(b.scorePill.y + b.scorePill.h);
        soft(b.topMedal.x + b.topMedal.w / 2, `${where}: the top seat's medal is centred over the pile`).toBeCloseTo(b.pile.x + b.pile.w / 2, SUB_PIXEL);
        soft(b.scorePill.y + b.scorePill.h, `${where}: the score pill sits above the pile`).toBeLessThan(b.pile.y);
      }
      const between = (Math.max(...b.topBacks.map((r) => r.y + r.h)) + Math.min(...b.ownCards.map((r) => r.y))) / 2;
      const off = b.pile.y + b.pile.h / 2 - between;
      soft(off, `${where}: the pile's middle stands under halfway between the top hand and the viewer's`).toBeLessThanOrEqual(PILE_OFF.down * phone.height);
      soft(-off, `${where}: the pile's middle stands far over halfway between the top hand and the viewer's`).toBeLessThanOrEqual(PILE_OFF.up * phone.height);

      if (!b.cloth) throw new Error(`${where}: the table drew no cloth`);
      for (const seat of b.sideSeats) {
        soft(seat.y + seat.h / 2, `${where}: a side seat's middle stands under the pile's`).toBeLessThan(b.pile.y + b.pile.h / 2);
        soft(Math.min(b.cloth.x + b.cloth.w, seat.x + seat.w) - Math.max(b.cloth.x, seat.x), `${where}: a side seat's medal stands on the table, not outside its rim`).toBeLessThanOrEqual(1);
      }

      const hits = (target: Box) =>
        b.chrome
          .filter((c) => c.r.x < target.x + target.w && target.x < c.r.x + c.r.w && c.r.y < target.y + target.h && target.y < c.r.y + c.r.h)
          .map((c) => c.what);
      soft(hits(b.pile), `${where}: these are drawn over the played cards: ${hits(b.pile).join(", ")}`).toEqual([]);
      soft(hits(b.hand), `${where}: these are drawn over the viewer's hand: ${hits(b.hand).join(", ")}`).toEqual([]);
    }
  });
