// tests/e2e/tableMoments.spec.ts — #1102's table moments, sampled live: the
// viewer's cards land one by one, an opponent's hand ramps in as it lands, who
// starts is said whole, a viewer who went out stands where their hand was, and a
// won match closes its room over the table.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";
import { offlineSave, oneCardFromFinishing, resumeSaved, seedSave } from "./helpers/offlineSeed";
import type { Card } from "../../lib/game/gameEngine";
import { expectSelectionLegal } from "./helpers/bot.ts";
import { TABLE, HAND_ZONE } from "./helpers/selectors";
import { tap } from "./helpers/press";
import { settled } from "./helpers/settle";
import { Motion, TABLE_FONT_SCALE_MAX } from "../../lib/tokens";
import { playerLabel } from "../../lib/game/playerLabel";
import { it as copy } from "../../locales/it";
import { paintedFrames, type EachPaint, STEP_MS } from "./helpers/virtualClock";

const VIEWPORT = { width: 874, height: 402 };
const SEAT_HAND = 13;

test.beforeEach(({ page }) => paintedFrames(page));

interface EntryFrame {
  t: number;
  leftCount: string | null;
}

async function watchEntry(page: Page, windowMs: number): Promise<void> {
  await page.evaluate((windowMs) => {
    const state = { frames: [] as EntryFrame[], done: false };
    (window as unknown as { __entry: typeof state }).__entry = state;
    const trace = (window as unknown as { murlanTrace: { start(): void } }).murlanTrace;
    trace.start();
    const started = performance.now();
    const step = () => {
      const count = document.querySelector(
        '[data-testid="side-seat-left"] [data-testid="seat-card-count"]'
      );
      state.frames.push({
        t: performance.now() - started,
        leftCount: count ? count.textContent : null,
      });
      if (performance.now() - started < windowMs) return;
      state.done = true;
      return false;
    };
    (window as unknown as { murlanEachPaint: EachPaint }).murlanEachPaint(step);
  }, windowMs);
}

async function readEntry(page: Page, windowMs: number): Promise<EntryFrame[]> {
  await page.waitForFunction(
    () => (window as unknown as { __entry?: { done: boolean } }).__entry?.done === true,
    undefined,
    { timeout: windowMs * 2 + 15_000 }
  );
  return page.evaluate(() => (window as unknown as { __entry: { frames: EntryFrame[] } }).__entry.frames);
}

/** A fresh, undealt hand — the state `GameTable`'s own `freshDeal` arms on. */
async function openFreshTable(page: Page, baseURL: string): Promise<EntryFrame[]> {
  await seedSave(page, offlineSave({ seats: 4, hand: SEAT_HAND, fresh: true }));
  await openApp(page, baseURL);
  const resume = page.getByRole("button", { name: "Riprendi partita" });
  await resume.waitFor({ state: "visible", timeout: 60_000 });

  const windowMs = 4_500;
  await watchEntry(page, windowMs);
  await resume.click();
  return readEntry(page, windowMs);
}

test.describe("table entry", () => {
  test("the viewer's cards land one after another as the table is dealt", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openFreshTable(page, baseURL!);

    const traced = await page.evaluate(() =>
      (window as unknown as { murlanTrace: { frames: { t: number; onsets: string[] }[] } }).murlanTrace.frames
    );
    const dealt = traced.flatMap((f) => f.onsets.filter((o) => o === "moment:dealt").map(() => f.t));
    expect(dealt, "one landing per card in your hand").toHaveLength(SEAT_HAND);
    expect(dealt.at(-1)! - dealt[0], "your cards land one after another, a deal step apart on the whole").toBeGreaterThanOrEqual(
      (SEAT_HAND - 1) * Motion.stagger.deal - 2 * STEP_MS
    );

    await test.info().attach("table-entry-settled.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});

test.describe("opponent deal", () => {
  test("the left seat's hand count ramps up to the dealt count as it arrives", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    const frames = await openFreshTable(page, baseURL!);

    const opening = frames.find((f) => f.leftCount !== null)!;
    expect(opening, "the left seat's badge never rendered").toBeTruthy();
    expect(
      Number(opening.leftCount),
      "the opponent's hand is already full on the first frame"
    ).toBeLessThan(SEAT_HAND);

    const dealt = frames[frames.length - 1];
    expect(dealt.leftCount, "the opponent's hand never finishes arriving").toBe(String(SEAT_HAND));

    await test.info().attach("opponent-deal-arrived.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});

// ─── A match won on the felt ────────────────────────────────────────────────

const PILE_CARD: Card = { id: "3_clubs", rank: "3", suit: "clubs", isJoker: false };
const BEATER: Card = { id: "8_hearts", rank: "8", suit: "hearts", isJoker: false };
const BEATER_LABEL = "8 di Cuori";

test.describe("a match won on the felt", () => {
  test("winning the match closes its room over the table and stands the winner in it", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await resumeSaved(page, baseURL!, oneCardFromFinishing({ seats: 2, length: "match", last: BEATER, pile: [PILE_CARD] }));
    await settled(page, 1_500, TABLE);

    await tap(page, page.locator(HAND_ZONE).getByRole("button", { name: BEATER_LABEL, exact: true }));
    const gioca = page.getByTestId("btn-gioca");
    await expectSelectionLegal(page, "the seeded beater over the seeded pile is a legal play");
    await tap(page, gioca);

    await expect(page.getByTestId("btn-new-match")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/game/);
    await expect(page.getByTestId("match-winner-name")).toHaveText(playerLabel(true, "Ana", (key) => copy[key]));
    await expect(page.getByTestId("match-won-word")).toBeVisible();

    await test.info().attach("match-board.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});

// ─── What the cloth says ────────────────────────────────────────────────────

test.describe("on the cloth", () => {
  test("who starts stands whole on the cloth and clear of the hand, its words at the font-scale cap", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const three: Card = { id: "3_clubs", rank: "3", suit: "clubs", isJoker: false };
    await resumeSaved(
      page,
      baseURL!,
      offlineSave({
        seats: 2,
        holding: [["3_clubs", "5_hearts", "K_spades"], ["J_hearts", "Q_diamonds"]],
        fresh: true,
        state: { openingCard: three, startReason: { type: "start_card", card: three, playerIdx: 0 } },
      })
    );
    await expect(page.getByTestId("who-starts")).toBeVisible({ timeout: 15_000 });

    const said = await page.evaluate((factor) => {
      const words = document.querySelector('[data-testid="who-starts"]') as HTMLElement;
      const texts = [...words.querySelectorAll<HTMLElement>("*")].filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
      for (const el of texts) el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * factor}px`;
      const cloth = document.querySelector('[data-testid="table-cloth"]')!.getBoundingClientRect();
      const hand = Math.min(...[...document.querySelectorAll('[data-testid="card-box"]')].map((el) => el.getBoundingClientRect().top));
      const drawn = texts.map((el) => ({ text: el.textContent, r: el.getBoundingClientRect(), cut: el.scrollWidth > el.clientWidth + 1 }));
      return {
        texts: drawn.length,
        cut: drawn.filter((d) => d.cut).map((d) => d.text),
        off: drawn.filter(({ r }) => r.left < cloth.left || r.right > cloth.right || r.top < cloth.top || r.bottom > hand + 1).map((d) => d.text),
      };
    }, TABLE_FONT_SCALE_MAX);
    expect(said.texts, "there are no words to scale").toBeGreaterThan(1);
    expect(said.cut, "these are cut").toEqual([]);
    expect(said.off, "these leave the cloth or run into the hand").toEqual([]);
  });

  test("a viewer who went out stands in the middle of where their hand was, under the pile", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    const save = offlineSave({
      seats: 4,
      turn: 1,
      holding: [[], ["J_hearts", "Q_hearts"], ["7_clubs"], ["4_diamonds"]],
      state: { finishingOrder: ["player_0"] },
    });
    save.gameState.players[0].finishPosition = 1;
    await resumeSaved(page, baseURL!, save, { holdTurn: true });
    const stand = page.getByTestId("finish-stand");
    await expect.poll(() => stand.evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 30_000 }).toBe(1);
    const [got, zone, pile] = await Promise.all([stand, page.getByTestId("hand-zone"), page.getByTestId("pile-area")].map(async (l) => (await l.boundingBox())!));
    expect.soft(Math.abs(got.x + got.width / 2 - (zone.x + zone.width / 2)), "its middle off the row's").toBeLessThanOrEqual(1);
    expect.soft(got.y + got.height, "its foot over the window's edge").toBeLessThanOrEqual(zone.y + zone.height);
    expect.soft(got.y - (pile.y + pile.height), "the gap under the pile").toBeGreaterThan(0);
  });
});
