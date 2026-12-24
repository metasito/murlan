// tests/e2e/tutorialSkip.spec.ts — Skip leaves the tutorial, in a browser.
//
// #619 reports the control doing nothing on Android. Every other test in this
// suite seeds `TUTORIAL_SEEN_KEY` before loading the app (helpers/
// navigation.ts) precisely so the tutorial never appears, which is why nothing
// has ever driven this control end to end. Whatever the device turns out to be
// doing, the browser's answer has to be on record first: it is the difference
// between a defect and a platform difference.

import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { countDrawnCards } from "./helpers/drawnCards";
import { settled } from "./helpers/settle";
import { TUTORIAL_SEEN_KEY as SEEN_KEY } from "../../lib/storageKeys";
import { it as copy } from "../../locales/it";
import { tableLayout } from "../../components/tableLayout";

// iPhone 12, the handset the layout suite runs on.
const VIEWPORT = { width: 390, height: 844 };
const SETTLE_CEILING_MS = 2_000;

test("skipping the first-run tutorial lands on the home screen", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(VIEWPORT);

  // Deliberately not `openApp`: its whole job is to seed the flag this test
  // needs unset, so the tutorial is offered the way a first launch offers it.
  await page.goto(baseURL!);

  const skip = page.getByRole("button", { name: "Salta il tutorial" });
  await skip.waitFor({ state: "visible", timeout: 30_000 });

  await skip.click();

  await expect(page.getByRole("button", { name: "Gioca contro i bot" })).toBeVisible({ timeout: 15_000 });
  await expect(skip).toHaveCount(0);

  // And it stays gone. The title screen re-offers the tutorial on every mount
  // while this key is unset, and `router.replace("/")` is a mount — so a Skip
  // that navigated but did not record itself looks, one frame later, exactly
  // like a Skip that did nothing at all.
  const seen = await page.evaluate((key) => window.localStorage.getItem(key), SEEN_KEY);
  expect(seen, "leaving the tutorial did not record that it had been offered").toBe("1");
  await page.waitForTimeout(1_000);
  await expect(skip).toHaveCount(0);
});

// A tutorial card is one button, reached by its role and name, and a tap on it selects it: the
// play button, disabled until something is selected, comes alive.
test("a tutorial card is tapped by role and name and selects", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(VIEWPORT);
  await page.goto(baseURL!);

  await page.getByRole("button", { name: "Inizia", exact: true }).click({ timeout: 30_000 });

  const play = page.getByRole("button", { name: "Gioca la combinazione" });
  await expect(play).toBeDisabled();

  const card = page.getByRole("button", { name: "3 di Picche" });
  await expect(card).toHaveCount(1);
  await card.click();

  await expect(play).toBeEnabled();
});

type Step = { select: string[]; act: string; oneIsRefused?: true } | { next: string };
const PLAY = copy["tutorial.playCombination"];
/** Each beat's answer, in the order the lesson gives them. */
const STEPS: Step[] = [
  { next: copy["tutorial.beat.welcome.cta"] },
  { select: ["3_spades"], act: PLAY },
  { select: ["9_clubs"], act: PLAY },
  { select: [], act: copy["tutorial.pass"] },
  { next: copy["tutorial.beat.clock.cta"] },
  { select: ["8_hearts", "8_diamonds"], act: PLAY },
  { select: ["9_diamonds", "9_spades"], act: PLAY },
  { select: ["J_clubs", "J_diamonds", "J_hearts"], act: PLAY },
  { select: ["5_spades", "6_diamonds", "7_clubs", "8_clubs", "9_diamonds"], act: PLAY, oneIsRefused: true },
  { select: ["K_spades", "K_hearts", "K_diamonds", "K_clubs"], act: PLAY },
  { select: ["8_spades", "9_spades", "10_spades", "J_spades", "Q_spades"], act: PLAY, oneIsRefused: true },
  { select: ["3_hearts"], act: copy["tutorial.giveback"] },
];

type Clear = { width: number; height: number; side: number; bottom: number };
/** The tightest phone lying down that shows every button at once: tighter both ways than the notched ones, insets taken off. */
const TIGHT: Clear = { width: 667, height: 375, side: 0, bottom: 0 };
/** The shortest phone. */
const SHORTEST: Clear = { width: 568, height: 320, side: 0, bottom: 0 };
/** A browser's window on it with its bars out: the first step is whole on the phone itself, and scrolls here. */
const SCROLLING: Clear = { width: 568, height: 240, side: 0, bottom: 0 };
/** What an island and a home bar leave clear. */
const NOTCHED: Clear = { width: 874, height: 402, side: 62, bottom: 21 };

/** How far down whatever scrolls the step stands; a step at the table does not scroll. */
const scrolledBy = (page: Page) =>
  page.getByTestId("menu-content").evaluate((content) => {
    let down = 0;
    for (let at: Element | null = content; at; at = at.parentElement) down += at.scrollTop;
    return Math.round(down);
  });

/** Where the game's own table has its pile. */
const PILE = tableLayout({ width: TIGHT.width, height: TIGHT.height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, reactions: false }).anchors.pile;

const middles = (cards: Locator) =>
  cards.evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y };
    })
  );

async function outsideWindow(targets: Locator[], { width, height, side, bottom }: Clear): Promise<string[]> {
  const out: string[] = [];
  for (const target of targets) {
    const b = (await target.boundingBox())!;
    if (b.x < side || b.y < 0 || b.x + b.width > width - side || b.y + b.height > height - bottom) {
      out.push(`${(await target.getAttribute("aria-label")) ?? "?"}: y ${Math.round(b.y)}–${Math.round(b.y + b.height)}`);
    }
  }
  return out;
}

test("lying down, every step's hand, buttons and answer are on screen, and the keyboard keeps its place", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(TIGHT);
  await page.goto(baseURL!);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const failures: string[] = [];
  const onScreen = async (step: number, what: string, targets: Locator[], size = TIGHT) => {
    for (const miss of await outsideWindow(targets, size)) failures.push(`step ${step}, ${what}: ${miss}`);
  };

  for (const [i, step] of STEPS.entries()) {
    const at = page.getByText(copy["tutorial.progressText"].replace("{{current}}", String(i + 1)).replace("{{total}}", "13"));
    await at.waitFor({ timeout: 30_000 });
    let next = "next" in step ? step.next : step.act;
    await button(next).waitFor();
    await settled(page, SETTLE_CEILING_MS);
    const down = await scrolledBy(page);
    if (down !== 0) failures.push(`step ${i + 1}: opens ${down} px down`);
    if (i > 0 && (await page.evaluate(() => document.activeElement === document.body))) {
      failures.push(`step ${i + 1}: the keyboard's place fell back to the page`);
    }
    if ("act" in step) {
      const act = button(step.act);
      const cards = await page.locator('[data-testid^="tutorial-card-"]').all();
      expect(cards.length, `step ${i + 1} draws its hand`).toBeGreaterThan(2);
      await onScreen(i + 1, "asked", [...cards, act]);
      const answer = page.getByTestId("tutorial-answer");
      if (step.oneIsRefused) {
        const first = page.getByTestId(`tutorial-card-${step.select[0]}`);
        await first.click();
        await act.click();
        await answer.waitFor();
        await onScreen(i + 1, "refused", [answer, act]);
        await page.setViewportSize(SHORTEST);
        await settled(page, SETTLE_CEILING_MS);
        await onScreen(i + 1, "refused on the shortest", [answer], SHORTEST);
        await page.setViewportSize(TIGHT);
        await settled(page, SETTLE_CEILING_MS);
        await first.click();
      }
      for (const id of step.select) await page.getByTestId(`tutorial-card-${id}`).click();
      const drawn = await countDrawnCards(page, "menu-content");
      await act.click();
      next = copy["tutorial.continue"];
      await button(next).waitFor();
      await onScreen(i + 1, "answered", [answer]);
      if (step.select.length > 0 && step.act === PLAY) {
        const { before, fewest } = await drawn();
        if (fewest < before) failures.push(`step ${i + 1}: ${before - fewest} of the cards gone, or without their picture, on the way to the pile`);
        const said = (await answer.boundingBox())!;
        const pile = await middles(page.locator('[data-testid="pile-area"] [data-testid="pile-card"]:visible'));
        const top = pile.slice(-step.select.length);
        const at = { x: (top[0].x + top[top.length - 1].x) / 2, y: top[Math.floor(top.length / 2)].y };
        if (Math.hypot(at.x - PILE.x, at.y - PILE.y) > 2) failures.push(`step ${i + 1}: the answer lies at ${Math.round(at.x)}, ${Math.round(at.y)}, off the table's own pile`);
        if (pile.some(({ top }) => top < said.y + said.height)) failures.push(`step ${i + 1}: what is said covers the pile`);
        const left = await middles(page.locator('[data-testid^="tutorial-card-"]'));
        const middle = (left[0].x + left[left.length - 1].x) / 2;
        if (Math.abs(middle - TIGHT.width / 2) > 1) failures.push(`step ${i + 1}: the hand is left open, its middle at ${Math.round(middle)}`);
      }
    }
    await onScreen(i + 1, "way on", [button(next)]);
    await button(next).focus();
    await page.keyboard.press("Enter");
  }
  expect(failures).toEqual([]);
});

test("a step opens at its top after a scrolled one, and the keyboard's place moves with it", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(SCROLLING);
  await page.goto(baseURL!);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const start = button(copy["tutorial.beat.welcome.cta"]);
  await start.waitFor({ timeout: 30_000 });
  const content = (await page.getByTestId("menu-content").boundingBox())!;
  await page.mouse.move(content.x + content.width / 2, SCROLLING.height / 2);
  await page.mouse.wheel(0, SCROLLING.height);
  await expect.poll(() => scrolledBy(page), "the first step scrolls").toBeGreaterThan(0);
  await start.click();
  await page.getByTestId("tutorial-card-3_spades").waitFor();
  await settled(page, SETTLE_CEILING_MS);
  expect(await scrolledBy(page), "the step opens at its top").toBe(0);
  expect(await page.evaluate(() => document.activeElement?.querySelector('[data-testid="tutorial-card-3_spades"]') !== null && document.activeElement !== document.body), "the step's box holds the focus").toBe(true);
  await page.setViewportSize(SHORTEST);
  await settled(page, SETTLE_CEILING_MS);
  const cards = await page.locator('[data-testid^="tutorial-card-"]').all();
  expect(await outsideWindow([button("Indietro"), button(copy["tutorial.skipA11yLabel"]), ...cards, button(PLAY)], SHORTEST)).toEqual([]);
  await page.setViewportSize(SCROLLING);
  await button("Indietro").click();
  await start.waitFor();
  await settled(page, SETTLE_CEILING_MS);
  expect(await scrolledBy(page), "and so does the first, gone back to").toBe(0);
});

test("lying down, a step keeps clear of the island and the home bar", async ({ page, baseURL }) => {
  await page.setViewportSize(NOTCHED);
  await page.addInitScript(({ side, bottom }) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `div[style*="safe-area-inset-left"] { padding: 0 ${side}px ${bottom}px !important; }`;
      document.head.appendChild(style);
    });
  }, NOTCHED);
  await page.goto(baseURL!);
  await page.getByRole("button", { name: copy["tutorial.beat.welcome.cta"], exact: true }).click({ timeout: 30_000 });
  const act = page.getByRole("button", { name: PLAY, exact: true });
  await act.waitFor();
  await settled(page, SETTLE_CEILING_MS);
  const cards = await page.locator('[data-testid^="tutorial-card-"]').all();
  expect(cards.length).toBeGreaterThan(2);
  expect(await outsideWindow([...cards, act], NOTCHED)).toEqual([]);
});
