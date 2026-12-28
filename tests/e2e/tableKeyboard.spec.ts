// tests/e2e/tableKeyboard.spec.ts — a round played from the keyboard: one tab stop for the hand, a key
// for each act, focus that is never dropped by the act it made, and the device handed over in between.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, oneCardFromFinishing, cards, resumeSaved, type SaveOptions } from "./helpers/offlineSeed";
import { YOUR_TURN_PREFIX } from "./helpers/labels";
import { tap } from "./helpers/press";
import { HAND_CARDS, HAND_ZONE, TABLE, TABLE_STATE } from "./helpers/selectors";
import { atRest } from "./helpers/settle";
import type { OfflineSave } from "../../lib/offlineSave";
import { it as copy } from "../../locales/it";

const HAND = `${TABLE} ${HAND_ZONE}`;
const MINE = ["4_hearts", "6_clubs", "9_spades", "J_hearts", "K_clubs"];
const THEIRS = ["5_hearts", "7_clubs", "10_spades", "Q_hearts", "A_clubs"];
const YOUR_TURN = new RegExp(`^${YOUR_TURN_PREFIX}`);

test.use({ viewport: { width: 844, height: 390 } });
test.beforeEach(() => test.setTimeout(120_000));

const held = { holdTurn: true };
const seats = (over: Partial<SaveOptions> = {}) => offlineSave({ seats: 2, holding: [MINE, THEIRS], ...over });
/** On move over a 2, which only a pass or a bomb answers. */
const mustPass = () => seats({ pile: { cards: ["2_spades"], by: 1 } });

async function open(page: Page, baseURL: string, save: OfflineSave) {
  await resumeSaved(page, baseURL, save, held);
  await atRest(page, HAND);
}

/** What holds focus: a hand card's id, another control's testID, or the page itself. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body) return "BODY";
    if (at.closest("[inert]")) return "INERT";
    const card = at.closest<HTMLElement>('[data-testid^="hand-card-"]');
    return (card?.dataset.testid ?? (at as HTMLElement).dataset.testid ?? at.tagName).replace("hand-card-", "");
  });
const chosen = (page: Page) => page.locator(`${HAND_CARDS}[aria-pressed="true"]`);
const handCards = (page: Page) => page.locator(HAND_CARDS);
const inHand = async (page: Page) => MINE.includes(await focused(page));
const tableState = (page: Page) => page.locator(TABLE).getAttribute(TABLE_STATE);

async function tabToHand(page: Page) {
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    if (await inHand(page)) return;
  }
  throw new Error(`Tab never reached the hand; focus is on ${await focused(page)}`);
}

test("the hand is one tab stop, walked by the arrows, and the focused card stands clear of its neighbour", async ({ page, baseURL }) => {
  await open(page, baseURL!, seats());
  await expect(handCards(page)).toHaveCount(MINE.length);
  await expect(page.locator(`${HAND_CARDS}[tabindex="0"]`)).toHaveCount(1);
  await tabToHand(page);
  const first = await focused(page);
  await page.keyboard.press("ArrowRight");
  const second = await focused(page);
  expect(MINE.indexOf(second)).toBe(MINE.indexOf(first) + 1);
  await expect(page.locator(`${HAND_CARDS}[tabindex="0"]`)).toHaveCount(1);

  const drawn = await page.evaluate((id) => {
    const wrap = (el: Element) => Number(getComputedStyle(el).zIndex);
    const card = document.querySelector(`[data-testid="hand-card-${id}"]`)!;
    const others = [...document.querySelectorAll('[data-testid^="hand-card-"]')].filter((el) => el !== card);
    const box = getComputedStyle(card.querySelector('[data-testid="card-box"]')!);
    return { ring: box.outlineStyle, width: parseFloat(box.outlineWidth), over: others.every((el) => wrap(card) > wrap(el)), others: others.length };
  }, second);
  expect(drawn).toEqual({ ring: "solid", width: 3, over: true, others: MINE.length - 1 });

  await page.keyboard.press("Tab");
  expect(MINE).not.toContain(await focused(page));
  await page.keyboard.press("Shift+Tab");
  expect(await focused(page), "the hand forgot where its cursor was").toBe(second);
});

test("Space chooses, Escape puts back, Enter plays, and focus stays in the hand", async ({ page, baseURL }) => {
  await open(page, baseURL!, seats());
  await tabToHand(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(chosen(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(chosen(page)).toHaveCount(0);

  await page.keyboard.press("Space");
  await expect(chosen(page)).toHaveCount(1);
  const played = await focused(page);
  await page.keyboard.press("Enter");
  await expect(handCards(page)).toHaveCount(MINE.length - 1);
  await expect.poll(() => focused(page)).toBe(MINE[MINE.indexOf(played) + 1]);
});

test("passing on its button leaves focus in the hand", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  await page.getByTestId("btn-passa").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => tableState(page)).not.toMatch(YOUR_TURN);
  await expect.poll(() => inHand(page)).toBe(true);
});

test("P passes from the hand, and off turn neither P nor Enter does anything", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  await tabToHand(page);
  await page.keyboard.press("p");
  await expect.poll(() => tableState(page)).not.toMatch(YOUR_TURN);
  await atRest(page, HAND);
  const after = await tableState(page);

  await page.keyboard.press("Space");
  await expect(chosen(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.press("p");
  await atRest(page, HAND);
  await expect(chosen(page), "off turn, Enter took the card back").toHaveCount(1);
  expect(await tableState(page)).toBe(after);
});

test("P does nothing away from the hand, nor from it while a dialog is fading in", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  expect(await focused(page)).toBe("BODY");
  await page.keyboard.type("stop");
  await tabToHand(page);
  await page.evaluate(() => {
    const card = document.activeElement as HTMLElement;
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("aria-modal", "true");
    card.focus();
  });
  await page.keyboard.press("p");
  await atRest(page, HAND);
  expect(await tableState(page)).toMatch(YOUR_TURN);
});

test("an open settings sheet keeps the table's keys from the table", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  await page.getByRole("button", { name: copy["gameTable.settingsA11yLabel"] }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const before = await tableState(page);
  await page.keyboard.press("p");
  await page.keyboard.press("ArrowRight");
  await atRest(page, HAND);
  expect(await tableState(page)).toBe(before);
  expect(await inHand(page)).toBe(false);
});

test("the menu, closed or left by the question it asks, gives focus back to its key", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  const menu = page.getByRole("button", { name: copy["gameTable.settingsA11yLabel"] });
  await page.keyboard.press("Tab");
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();

  await page.keyboard.press("Enter");
  await page.getByTestId("settings-exit").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("confirm-cancel");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test("a round finished from the keyboard puts focus on its result", async ({ page, baseURL }) => {
  await open(page, baseURL!, seats({ holding: [["K_clubs"], THEIRS] }));
  for (const key of ["ArrowRight", "Space", "Enter"]) await page.keyboard.press(key);
  await expect.poll(() => focused(page), { timeout: 20_000 }).toBe("round-result-continue");
});

test("a match finished from the keyboard puts focus on its board", async ({ page, baseURL }) => {
  await open(page, baseURL!, oneCardFromFinishing({ seats: 2, length: "single", last: cards(["K_clubs"])[0] }));
  for (const key of ["ArrowRight", "Space", "Enter"]) await page.keyboard.press(key);
  await expect.poll(() => focused(page), { timeout: 20_000 }).toBe("btn-new-match");
});

test("a mouse moves no focus and draws no ring", async ({ page, baseURL }) => {
  await open(page, baseURL!, mustPass());
  await tap(page, page.getByTestId("btn-passa"));
  await expect.poll(() => tableState(page)).not.toMatch(YOUR_TURN);
  await atRest(page, HAND);
  expect(await inHand(page)).toBe(false);
  await expect(page.locator(`${TABLE} :focus-visible`)).toHaveCount(0);
});

test("two players at one device: a named dialog hides both hands until the next one takes it", async ({ page, baseURL }) => {
  const save = seats({ names: ["Ana", "Besi"] });
  save.gameState.players[1] = { ...save.gameState.players[1], type: "human" };
  await resumeSaved(page, baseURL!, save, held);
  const dialogFor = (name: string) => page.getByRole("dialog", { name: copy["offlineGame.handOffTitle"].replace("{{name}}", name) });
  const faces = page.locator('[data-testid^="hand-card-"]:not([data-testid^="hand-card-hidden-"])');

  await expect(dialogFor("Ana")).toBeVisible();
  await expect(faces).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe("confirm-accept");
  await page.keyboard.press("Escape");
  await expect(dialogFor("Ana")).toBeVisible();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(faces).toHaveCount(MINE.length);
  await expect.poll(() => inHand(page)).toBe(true);

  await page.keyboard.press("Space");
  // Held: each further `down` is the keyboard's own repeat.
  await page.keyboard.down("Enter");
  await expect(dialogFor("Besi")).toBeVisible();
  await expect.poll(() => focused(page)).toBe("confirm-accept");
  for (let i = 0; i < 5; i++) await page.keyboard.down("Enter");
  await expect(dialogFor("Besi")).toBeVisible();
  await expect(faces).toHaveCount(0);
  await page.keyboard.up("Enter");
  await page.keyboard.press("Enter");
  await expect(faces).toHaveCount(THEIRS.length);
  await expect(page.getByTestId(`hand-card-${THEIRS[0]}`)).toBeVisible();
});
