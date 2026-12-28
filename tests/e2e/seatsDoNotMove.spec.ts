// tests/e2e/seatsDoNotMove.spec.ts — no seat ring and not the pile moves as hands shrink or a seat goes out (#1259, #13),
// no name moves or is cut while its cards are dealt, and the turn's light stands by the seat on move, whose side of the
// cloth is the brightest.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { PNG } from "pngjs";
import { offlineSave, openCaptureState, resumeOnVirtualClock, resumeSaved } from "./helpers/offlineSeed";
import { PHONES } from "./helpers/phones";
import { SEAT_LIT } from "./helpers/selectors";
import { installVirtualClock, jump, jumpingUnder, stepFrames, stepUntil, waitOnHeldClock } from "./helpers/virtualClock";
import { CAPTURE_VIEWER_SEAT, SEAT_COUNT_STATES, captureGameState, type CaptureState } from "../../lib/captureStates";
import { seatDirection, type OpponentSide } from "../../components/seatLayout";

const TOLERANCE_PT = 0.5;
const SEATS: readonly (readonly [OpponentSide, string])[] = [
  ["top", "top-seat"],
  ["left", "side-seat-left"],
  ["right", "side-seat-right"],
];

type Point = { x: number; y: number };
type Places = Record<OpponentSide | "pile", Point | null>;

function seeded(state: CaptureState): Record<OpponentSide, { backs: number; out: boolean }> {
  const game = captureGameState(state);
  const out = {} as Record<OpponentSide, { backs: number; out: boolean }>;
  game.players.forEach((p, seat) => {
    const dir = seatDirection(seat, CAPTURE_VIEWER_SEAT, game.players.length);
    if (dir === "bottom") return;
    const done = p.finishPosition !== undefined && p.hand.length === 0;
    out[dir] = { backs: done ? 0 : p.hand.length, out: done };
  });
  return out;
}

function places(page: Page): Promise<Places> {
  return page.evaluate((seats) => {
    const centre = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const out: Record<string, { x: number; y: number } | null> = {
      pile: centre(document.querySelector('[data-testid="pile-area"]')),
    };
    for (const [side, id] of seats) out[side] = centre(document.querySelector(`[data-testid="${id}"] [data-testid="seat-ring"]`));
    return out as Places;
  }, SEATS);
}

async function settledPlaces(page: Page): Promise<Places> {
  let previous = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await places(page));
        const still = now === previous;
        previous = now;
        return still;
      },
      { message: "the rings and the pile never came to rest", timeout: 15_000, intervals: [150] }
    )
    .toBe(true);
  return places(page);
}

async function openSeeded(page: Page, baseURL: string, state: CaptureState): Promise<Places> {
  await openCaptureState(page, baseURL, state);
  for (const [side, id] of SEATS) {
    const want = seeded(state)[side];
    await expect(page.locator(`[data-testid="${id}"] [data-testid="seat-back"]`), `${state.id}: the ${side} seat's drawn backs`).toHaveCount(
      want.backs,
      { timeout: 15_000 }
    );
    await expect(page.locator(`[data-testid="${id}"] [data-testid="seat-finish-trophy"]`), `${state.id}: the ${side} seat's trophy`).toHaveCount(
      want.out ? 1 : 0
    );
  }
  return settledPlaces(page);
}

for (const phone of PHONES) {
  test(`every ring and the pile stay where the deal put them: ${phone.name}`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: phone.width, height: phone.height });
    const [deal, ...rest] = SEAT_COUNT_STATES;
    const at = await openSeeded(page, baseURL!, deal);
    for (const state of rest) {
      const now = await openSeeded(page, baseURL!, state);
      for (const what of ["top", "left", "right", "pile"] as const) {
        const [was, is] = [at[what], now[what]];
        const name = what === "pile" ? "the pile" : `the ${what} ring`;
        expect(was, `${deal.id}: ${name} is not drawn`).not.toBeNull();
        expect(is, `${state.id}: ${name} is not drawn`).not.toBeNull();
        for (const axis of ["x", "y"] as const) {
          expect(Math.abs(is![axis] - was![axis]), `${state.id}: ${name} moved along ${axis}`).toBeLessThanOrEqual(TOLERANCE_PT);
        }
      }
    }
  });
}

/** Each opponent's name as drawn, and the count beside it: null before its first card. */
const NAMES = `[...document.querySelectorAll('[data-testid="seat-name"]')].map((name) => {
  const count = name.closest('[data-testid="seat-line"]').querySelector('[data-testid="seat-card-count"]');
  const words = document.createRange();
  words.selectNodeContents(name);
  const { left, width } = name.getBoundingClientRect();
  return { name: name.textContent, x: left, cut: words.getBoundingClientRect().width - width, count: count && Number(count.textContent) };
})`;
/** Under what a browser rounds a line's box by, over which it draws an ellipsis. */
const CUT_PT = 0.1;
/** Past the last card of a deal. */
const DEAL_FRAMES = 300;

for (const phone of [PHONES[0], PHONES.at(-1)!])
  test(`every name has its place and its whole room from the first card of a deal: ${phone.name}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await installVirtualClock(page, 1255);
    await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats: 4, fresh: true }));
    await stepUntil(page, () => page.getByTestId("seat-name").first().isVisible(), "the opponents' names", { chunkMs: 16 });
    const frames = await stepFrames<{ name: string; x: number; cut: number; count: number | null }[]>(page, DEAL_FRAMES, NAMES);
    const last = frames.at(-1)!;
    expect(last.map((n) => n.count), "every seat's hand as dealt").toEqual([13, 13, 13]);
    for (const [i, { name, x }] of last.entries()) {
      const seen = frames.map((f) => f[i]);
      expect(new Set(seen.map((n) => n.count)), `${name}: the deal was watched from before its first card`).toEqual(new Set([null, ...Array.from({ length: 13 }, (_, k) => k + 1)]));
      expect(seen.filter((n) => n.cut > CUT_PT).map((n) => n.count), `${name}: the counts beside which it was cut`).toEqual([]);
      expect(seen.filter((n) => Math.abs(n.x - x) > TOLERANCE_PT).map((n) => n.count), `${name}: the counts beside which it stood elsewhere`).toEqual([]);
    }
  });

type Side = OpponentSide | "bottom";
type Lit = { seats: Record<Side, Point>; pile: Point; lights: Point[]; lit: string[] };

/** The seats, the viewer's by the hand as it lies unlifted, with the lights that shine and the rings that say the turn is theirs. */
async function litTable(page: Page): Promise<Lit> {
  await jump(page, 96);
  const { pile, ...rings } = await places(page);
  const rest = await page.evaluate(({ seats, seatLit }) => {
    const middle = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const zone = document.querySelector('[data-testid="hand-zone"]')!;
    const bottom = middle(zone);
    for (let n: Element | null = zone; n; n = n.parentElement) {
      const { e, f } = new DOMMatrix(getComputedStyle(n).transform);
      bottom.x -= e;
      bottom.y -= f;
    }
    const lights = [...document.querySelectorAll('[data-testid="turn-light"], [data-testid="hand-light"]')].filter((l) => Number(getComputedStyle(l).opacity) > 0.99).map(middle);
    const lit = seats.filter(([, id]) => document.querySelector(`[data-testid="${id}"] [data-testid="seat-ring"]`)?.getAttribute(seatLit) === "true").map(([side]) => side);
    return { bottom, lights, lit };
  }, { seats: SEATS, seatLit: SEAT_LIT });
  return { seats: { ...rings, bottom: rest.bottom } as Record<Side, Point>, pile: pile!, lights: rest.lights, lit: rest.lit };
}

/** What is wrong with the light for `side` on move, or null: the same room lampSeats.spec.ts gives it. */
function astray({ seats, pile, lights, lit }: Lit, side: Side, height: number): string | null {
  if (lights.length !== 1) return `${lights.length} of the table's turn lights shine`;
  const [seat, [light]] = [seats[side], lights];
  const across = side === "left" || side === "right";
  const [way, aside] = across ? [(light.x - seat.x) / (pile.x - seat.x), light.y - seat.y] : [(light.y - seat.y) / (pile.y - seat.y), light.x - seat.x];
  return lit.join() === (side === "bottom" ? "" : side) && way > 0 && way <= 0.25 && Math.abs(aside) <= (across ? height * 0.02 : TOLERANCE_PT)
    ? null
    : `the ${side} seat is on move; lit: "${lit}", its light ${way.toFixed(3)} of the way to the pile and ${aside.toFixed(1)} pt aside`;
}

/** How bright the cloth lies just inside the rim by each seat, clear of what stands on it. */
async function clothBySide(page: Page): Promise<Record<Side, number>> {
  const { seats, pile } = await litTable(page);
  const { width, data } = PNG.sync.read(await page.screenshot({ type: "png" }));
  const unit = width / page.viewportSize()!.width;
  const bright = (x: number, y: number) => {
    const [left, top, size] = [Math.round((x - 4) * unit), Math.round((y - 4) * unit), Math.round(8 * unit)];
    let sum = 0;
    for (let row = top; row < top + size; row++)
      for (let i = 4 * (row * width + left); i < 4 * (row * width + left + size); i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    return sum / size ** 2;
  };
  const across = ({ x }: Point) => bright(x + (pile.x - x) * 0.24, pile.y);
  return { left: across(seats.left), right: across(seats.right), top: bright(pile.x + 75, seats.top.y + (pile.y - seats.top.y) * 0.55), bottom: bright(pile.x + 75, pile.y + (seats.bottom.y - pile.y) * 0.55) };
}

test("the seat on move is the brightest side of the cloth, whoever is down to one card", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await installVirtualClock(page, 1);
  waitOnHeldClock(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 852, height: 393 });
  const soft = expect.configure({ soft: true });
  const SIDES = ["bottom", "right", "top", "left"] as const;
  const MANY = [["4_clubs", "5_hearts", "6_spades"], ["4_hearts", "5_clubs", "6_hearts"], ["4_spades", "5_spades", "6_clubs"], ["4_diamonds", "5_diamonds", "6_diamonds"]];
  for (const [turn, side] of SIDES.entries()) {
    for (const own of side === "bottom" ? [3] : [3, 1]) {
      const holding = MANY.map((ids, seat) => ids.slice(0, seat === 0 ? 3 : seat === turn ? own : 1));
      await jumpingUnder(page, () => resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn, holding }), { holdTurn: true }), { navigates: true });
      const where = `${side} moves with ${own} left and every other seat with one`;
      await soft.poll(async () => astray(await litTable(page), side, 393), { message: where, timeout: 10_000 }).toBeNull();
      await jump(page, 800);
      const by = await clothBySide(page);
      const others = SIDES.filter((s) => s !== side).map((s) => by[s]);
      soft(by[side], `${where}: ${JSON.stringify(by)}`).toBeGreaterThan(1.15 * Math.max(...others));
    }
  }
});
