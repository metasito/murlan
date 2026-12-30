// tests/e2e/tableFitNews.spec.ts — the table's own news, split from tableFit.spec.ts so
// neither file is over one shard's budget.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeOnVirtualClock } from "./helpers/offlineSeed";
import { openOnlineTable } from "./helpers/onlineTable";
import { YOUR_TURN_PREFIX } from "./helpers/labels";
import { playAnyLegal } from "./helpers/bot.ts";
import { seenRects } from "./helpers/drawnRects";
import { TAP_MS } from "./helpers/press";
import { HAND_CARDS, TABLE_STATE } from "./helpers/selectors.ts";
import { installVirtualClock, step, STEP_MS, stepFrames, stepUntil } from "./helpers/virtualClock";
import { tableLayout } from "../../components/tableLayout";
import { crowded } from "../../components/tableRects";

const VIEWPORTS = [
  { name: "small phone landscape", width: 667, height: 375 },
  { name: "large phone landscape", width: 844, height: 390 },
  { name: "tablet landscape", width: 1112, height: 834 },
];

// ─── The table's own news ─────────────────────────────────────────────────────
//
// Online another seat's AFK pass is the table's to say, under its pile: a banner
// over the table covered the turn pill, the countdown and the seat across.
// A property of laid-out boxes, which only a browser can measure.

/** locales/it.ts `server.PLAYER_AFK_AUTO_PASS`, another seat's. */
const OTHER_SEAT_AFK = "non risponde";
/** playwright.config.ts `MURLAN_AFK_TIMEOUT_MS`. */
const SERVER_AFK_MS = 30_000;
const BANNER = '[data-testid="notification-banner"]';
/** Either shape of the table note: title over words, or one row. */
const NOTE = '[data-testid^="notice-tableNote"]';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The element's box once two samples agree: the note rises into place. */
async function settledBox(page: Page, selector: string): Promise<Box> {
  const locator = page.locator(selector);
  let previous = null as Box | null;
  let box = null as Box | null;
  await expect
    .poll(
      async () => {
        [previous, box] = [box, await locator.boundingBox()];
        return !!box && !!previous && box.y === previous.y && box.height === previous.height;
      },
      { message: `${selector} never settled into a stable position`, timeout: 10_000, intervals: [100] }
    )
    .toBe(true);
  return box!;
}

test.describe("the turn called over chosen cards", () => {
  const HOLDING = [
    ["5_clubs", "6_diamonds", "J_hearts", "2_hearts", "2_spades"],
    ["4_spades", "8_spades", "9_hearts", "Q_spades"],
  ];
  const CHOSEN = ["J_hearts", "2_hearts", "2_spades"];
  const REFUSED = "notice-rejectFloat";

  const tapped = async (page: Page, id: string) => {
    const box = (await page.getByTestId(id).boundingBox())!;
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 3);
    await page.mouse.down();
    await step(page, TAP_MS);
    await page.mouse.up();
    await step(page);
  };
  /** The key says why: how strong its words stand. */
  const askedOnTheKey = (page: Page) => page.evaluate(() => Number(getComputedStyle(document.querySelector('[data-testid="btn-gioca-sub"]')!.parentElement!).opacity));

  /** How much of the words is drawn, and the hand cards they touch. */
  const readCalled = () => {
    const strip = document.querySelector('[data-testid="your-turn"]')!;
    const text = [...strip.querySelectorAll("*")].filter((el) => el.children.length === 0 && el.textContent !== "").at(-1)!;
    let shown = 1;
    for (let el: Element | null = text; el; el = el.parentElement) shown *= Number(getComputedStyle(el).opacity);
    const w = text.getBoundingClientRect();
    const under = [...document.querySelectorAll('[data-testid^="hand-card-"]')].filter((card) => {
      const c = card.querySelector('[data-testid="card-box"]')!.getBoundingClientRect();
      return c.left < w.right && c.right > w.left && c.top < w.bottom && c.bottom > w.top;
    });
    return { shown, under: under.map((card) => card.getAttribute("data-testid")) };
  };
  const called = (page: Page) => page.evaluate(readCalled);

  for (const vp of [{ width: 568, height: 320 }, ...VIEWPORTS]) {
    for (const pile of [undefined, { cards: ["3_clubs"], by: 1 }]) {
      test(`${vp.width}x${vp.height}, ${pile ? "under a play they make way" : "with the pile open they stand over them"}`, async ({ page, baseURL }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await installVirtualClock(page, 7);
        await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats: 2, holding: HOLDING, pile }));
        await stepUntil(page, async () => (await page.getByTestId("your-turn").count()) > 0 && (await called(page)).shown > 0.9, "the turn's words");
        expect((await called(page)).under, "with no card chosen").toEqual([]);
        const chosen = pile ? CHOSEN.slice(1) : CHOSEN;
        for (const id of chosen) await tapped(page, `hand-card-${id}`);
        let seen = 0;
        const frames = await stepFrames<ReturnType<typeof readCalled>>(page, 125, `(${String(readCalled)})()`);
        for (const [i, { shown, under }] of frames.entries()) {
          if (shown < 0.5) continue;
          seen++;
          expect(under, `${i * STEP_MS} ms after the last was chosen`).toEqual([]);
        }
        await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`)).toHaveCount(chosen.length);
        if (!pile) expect(seen, "the words were gone before the cards stood").toBeGreaterThan(10);
        await tapped(page, "btn-gioca");
        const said = async () => (pile ? (await askedOnTheKey(page)) > 0.9 : (await page.getByTestId(REFUSED).count()) > 0);
        await stepUntil(page, said, "why the play was refused");
        expect(await page.getByTestId(pile ? REFUSED : "btn-gioca-sub").count(), "it is said once").toBe(0);
        const { rim } = tableLayout({ ...vp, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
        const near = () => seenRects(page).then((drawn) => crowded({ drawn, rim, safe: { x: 0, y: 0, w: vp.width, h: vp.height } }).filter((what) => what.includes("refusal")));
        for (let ms = 0; ms < 600; ms += 100) {
          await step(page, 100);
          const { shown, under } = await called(page);
          expect(shown < 0.5 ? [] : under, `the turn is called over a card, ${ms} ms in`).toEqual([]);
          expect(await near(), `${ms} ms in`).toEqual([]);
        }
      });
    }
  }
});

test.describe("another seat's AFK pass over a live table", () => {
  test("is said under the pile, clear of the top bar and the seat across, with no banner", async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const table = await openOnlineTable(browser, baseURL!, {
      playerCount: 2,
      gameMode: "free_for_all",
      viewport: { width: 844, height: 390 },
    });
    try {
      const { page } = table;
      // The viewer leads once the opening gate lets a card through, so only the other seat, which nobody
      // drives, idles a window into the server's AFK move.
      const tableState = page.locator('[data-testid="game-table"]');
      await expect(async () => {
        // Counted, never read: reading a note that is not there yet waits for one, and the viewer's own window runs out unplayed.
        if ((await page.locator(NOTE, { hasText: OTHER_SEAT_AFK }).count()) > 0) return;
        if (((await tableState.getAttribute(TABLE_STATE)) ?? "").startsWith(YOUR_TURN_PREFIX)) await playAnyLegal(page);
        throw new Error(`no "${OTHER_SEAT_AFK}" note on the table yet`);
      }).toPass({ timeout: 2 * SERVER_AFK_MS + 30_000, intervals: [500] });

      const noteBox = await settledBox(page, NOTE);
      await expect(page.locator(BANNER), "no banner over the table").not.toContainText(OTHER_SEAT_AFK);
      for (const testID of ["game-top-bar", "top-seat"]) {
        const box = await settledBox(page, `[data-testid="${testID}"]`);
        expect(
          noteBox.y,
          `the note (${noteBox.y}…${noteBox.y + noteBox.height}) is not below ${testID} (${box.y}…${box.y + box.height})`
        ).toBeGreaterThanOrEqual(box.y + box.height);
      }
    } finally {
      await table.close();
    }
  });
});
