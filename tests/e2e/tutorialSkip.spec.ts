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
import { openApp } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { TUTORIAL_SEEN_KEY as SEEN_KEY } from "../../lib/storageKeys";
import { it as copy } from "../../locales/it";
import { tableLayout } from "../../components/tableLayout";

// iPhone 12, the handset the layout suite runs on.
const VIEWPORT = { width: 844, height: 390 };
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
  await page.reload();
  await expect(page.getByRole("button", { name: "Gioca contro i bot" })).toBeVisible({ timeout: 15_000 });
  await expect(skip).toHaveCount(0);
});

test("the tutorial, the rules and signing in lead back to the settings they were opened from", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(VIEWPORT);
  await openApp(page, baseURL!);
  await page.getByRole("button", { name: "Impostazioni" }).first().click();
  const help = page.getByRole("tab", { name: "Aiuto" });
  await help.click();
  await page.getByTestId("settings-tutorial").click();
  await page.getByRole("button", { name: "Salta il tutorial" }).click();
  await expect(help).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
  await expect(page.getByTestId("settings-tutorial")).toBeVisible();

  const inView = (name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").last();
  await page.getByTestId("home-how-to-play").click();
  await expect(page).toHaveURL(/\/rules$/);
  await inView("Indietro").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(help).toHaveAttribute("aria-selected", "true");

  const account = page.getByRole("tab", { name: "Account" });
  await account.click();
  await inView("Accedi o registrati").click();
  await expect(page).toHaveURL(/\/auth$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(account).toHaveAttribute("aria-selected", "true");
});

// A tutorial card is one button, reached by its role and name, and a tap on it selects it: the
// play button, disabled until something is selected, comes alive.
test("a tutorial card is tapped by role and name and selects", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(VIEWPORT);
  await page.goto(baseURL!);

  const play = page.getByRole("button", { name: "Gioca la combinazione" });
  await play.waitFor({ timeout: 30_000 });
  await expect(play).toBeDisabled();

  const card = page.getByRole("button", { name: "3 di Picche" });
  await expect(card).toHaveCount(1);
  await card.click({ position: { x: 20, y: 24 } });

  await expect(play).toBeEnabled();
});

type Step = { select: string[]; act: string; oneIsRefused?: true };
const PLAY = copy["tutorial.playCombination"];
/** Each beat's answer, in the order the lesson gives them. */
const STEPS: Step[] = [
  { select: ["3_spades"], act: PLAY },
  { select: ["10_clubs"], act: PLAY },
  { select: [], act: copy["tutorial.pass"] },
  { select: ["Q_diamonds", "Q_spades"], act: PLAY },
  { select: ["J_clubs", "J_diamonds", "J_hearts"], act: PLAY },
  { select: ["5_clubs", "6_diamonds", "7_clubs", "8_diamonds", "9_spades"], act: PLAY, oneIsRefused: true },
  { select: ["4_hearts", "5_hearts", "6_hearts", "7_hearts", "8_hearts", "9_hearts"], act: PLAY, oneIsRefused: true },
  { select: ["5_diamonds"], act: copy["tutorial.giveback"] },
];

type Clear = { width: number; height: number; side: number; bottom: number };
/** The tightest phone lying down that shows every button at once: tighter both ways than the notched ones, insets taken off. */
const TIGHT: Clear = { width: 667, height: 375, side: 0, bottom: 0 };
/** The shortest phone. */
const SHORTEST: Clear = { width: 568, height: 320, side: 0, bottom: 0 };
/** What an island and a home bar leave clear. */
const NOTCHED: Clear = { width: 874, height: 402, side: 62, bottom: 21 };

/** In a held fan the next card lies over a card's middle: a finger takes it by the corner it shows. */
const CORNER = { x: 13, y: 24 };
const held = (page: Page, id: string) => page.getByTestId(`tutorial-card-${id}`);
const atStep = (page: Page, step: number) =>
  page.getByLabel(copy["tutorial.progressText"].replace("{{current}}", String(step)).replace("{{total}}", String(STEPS.length)), { exact: true });

/** Well under what the lesson waits before it goes on. */
const LANDED_CEILING_MS = 900;
/** Stops the lesson once an answer has landed: it goes on by itself, and nothing is to be measured while it does. */
async function hold(page: Page): Promise<void> {
  await settled(page, LANDED_CEILING_MS, '[data-testid="menu-content"]');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
}

/** Where the game's own table has its pile. */
const PILE = tableLayout({ width: TIGHT.width, height: TIGHT.height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, reactions: false }).anchors.pile;

/** How many cards are drawn on the pile. */
const onPile = (page: Page) => page.getByTestId("pile-area").getByTestId("pile-card").evaluateAll((all) => all.filter((e) => e.checkVisibility({ opacityProperty: true })).length);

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
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(TIGHT);
  await page.goto(baseURL!);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const failures: string[] = [];
  const onScreen = async (step: number, what: string, targets: Locator[], size = TIGHT) => {
    for (const miss of await outsideWindow(targets, size)) failures.push(`step ${step}, ${what}: ${miss}`);
  };

  for (const [i, step] of STEPS.entries()) {
    await atStep(page, i + 1).waitFor({ timeout: 30_000 });
    const act = button(step.act);
    await act.waitFor();
    await settled(page, SETTLE_CEILING_MS);
    if (i > 0 && (await page.evaluate(() => document.activeElement === document.body))) {
      failures.push(`step ${i + 1}: the keyboard's place fell back to the page`);
    }
    const cards = await page.locator('[data-testid^="tutorial-card-"]').all();
    expect(cards.length, `step ${i + 1} draws its hand`).toBeGreaterThan(2);
    await onScreen(i + 1, "asked", [page.getByTestId("tutorial-asks"), act]);
    const answer = page.getByTestId("tutorial-answer");
    if (step.oneIsRefused) {
      const first = held(page, step.select[0]);
      await first.click({ position: CORNER });
      await act.click();
      await answer.waitFor();
      await onScreen(i + 1, "refused", [answer, act]);
      await page.setViewportSize(SHORTEST);
      await settled(page, SETTLE_CEILING_MS);
      await onScreen(i + 1, "refused on the shortest", [answer], SHORTEST);
      await page.setViewportSize(TIGHT);
      await settled(page, SETTLE_CEILING_MS);
      await first.click({ position: CORNER });
    }
    for (const id of step.select) await held(page, id).click({ position: CORNER });
    const drawn = await countDrawnCards(page, "menu-content");
    const lay = await onPile(page);
    await act.focus();
    await page.keyboard.press("Enter");
    await answer.waitFor();
    await hold(page);
    await onScreen(i + 1, "answered", [answer]);
    if (step.select.length > 0 && step.act === PLAY) {
      const { before, fewest } = await drawn();
      // The play under the one that is beaten now is covered, and no longer drawn.
      const buried = lay - ((await onPile(page)) - step.select.length);
      if (lay > 0 && buried >= lay) failures.push(`step ${i + 1}: what was beaten is not under what beat it`);
      if (fewest < before - buried) failures.push(`step ${i + 1}: ${before - buried - fewest} of the cards gone, or without their picture, on the way to the pile`);
      const said = (await answer.boundingBox())!;
      const pile = await middles(page.locator('[data-testid="pile-area"] [data-testid="pile-card"]:visible'));
      const top = pile.slice(-step.select.length);
      const at = { x: (top[0].x + top[top.length - 1].x) / 2, y: top[Math.floor(top.length / 2)].y };
      if (Math.hypot(at.x - PILE.x, at.y - PILE.y) > 2) failures.push(`step ${i + 1}: the answer lies at ${Math.round(at.x)}, ${Math.round(at.y)}, off the table's own pile`);
      if (pile.some(({ top }) => top < said.y + said.height)) failures.push(`step ${i + 1}: what is said covers the pile`);
      const left = await middles(page.locator('[data-testid^="tutorial-card-"]'));
      if (left.length > 0) {
        const middle = (left[0].x + left[left.length - 1].x) / 2;
        if (Math.abs(middle - TIGHT.width / 2) > 1) failures.push(`step ${i + 1}: the hand is left open, its middle at ${Math.round(middle)}`);
      }
    }
    await page.clock.resume();
  }
  await button(copy["tutorial.beat.exchange.cta"]).click();
  await expect(button(copy["lobby.start"]), "the last key opens a real match's room").toBeVisible({ timeout: 15_000 });
  expect(failures).toEqual([]);
});

test("a touch goes on at once, and the way back lays the step anew, with the keyboard's place", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(SHORTEST);
  await page.goto(baseURL!);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await atStep(page, 1).waitFor({ timeout: 30_000 });
  await settled(page, SETTLE_CEILING_MS);
  expect(await outsideWindow([button("Indietro"), button(copy["tutorial.skipA11yLabel"]), button(copy["gameTable.passA11yLabel"]), button(PLAY)], SHORTEST)).toEqual([]);
  await held(page, "3_spades").click({ position: CORNER });
  await button(PLAY).click();
  await page.getByTestId("tutorial-answer").waitFor();
  await page.getByTestId("menu-content").click({ position: { x: SHORTEST.width / 2, y: SHORTEST.height / 2 } });
  await expect(atStep(page, 2), "without waiting for the lesson").toBeVisible({ timeout: 500 });
  await expect(held(page, "3_spades")).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement !== document.body), "the step's box holds the focus").toBe(true);
  await button("Indietro").click();
  await atStep(page, 1).waitFor();
  await expect(held(page, "3_spades"), "the card played is in the hand again").toBeVisible();
  await expect(button(PLAY)).toBeDisabled();
});

test("the card the keyboard is on is ringed and stands clear of its neighbours", async ({ page, baseURL }) => {
  await page.setViewportSize(SHORTEST);
  await page.goto(baseURL!);
  await atStep(page, 1).waitFor({ timeout: 30_000 });
  await settled(page, SETTLE_CEILING_MS);
  const drawn = () =>
    page.evaluate(() => {
      const card = document.activeElement?.closest<HTMLElement>('[data-testid^="hand-card-"]');
      if (!card) return null;
      const z = (el: Element) => Number(getComputedStyle(el).zIndex) || 0;
      const box = getComputedStyle(card.querySelector('[data-testid="card-box"]')!);
      const others = [...document.querySelectorAll('[data-testid^="hand-card-"]')].filter((el) => el !== card);
      return { ring: box.outlineStyle, width: parseFloat(box.outlineWidth), over: others.every((el) => z(card) > z(el)) };
    });
  for (let i = 0; i < 12 && (await drawn()) === null; i++) await page.keyboard.press("Tab");
  expect(await drawn()).toEqual({ ring: "solid", width: 3, over: true });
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
  await atStep(page, 1).waitFor({ timeout: 30_000 });
  await settled(page, SETTLE_CEILING_MS);
  const cards = await page.locator('[data-testid^="tutorial-card-"]').all();
  expect(cards.length).toBeGreaterThan(2);
  const sides = { ...NOTCHED, bottom: -Infinity };
  expect(await outsideWindow(cards, sides), "held at the lower edge, clear of the island").toEqual([]);
  expect(await outsideWindow([page.getByRole("button", { name: PLAY, exact: true }), page.getByRole("button", { name: copy["gameTable.passA11yLabel"], exact: true })], NOTCHED)).toEqual([]);
});
