// tests/e2e/a11yOverlays.spec.ts — the accessibility properties of the game
// table that only a real browser can settle.
//
// The exchange used to be a blocking overlay, and what kept the table behind it
// out of reach was React Native's Modal focus trap. It is the table itself now
// (#533), which turns that question inside out: what has to be true is that
// every control the moment needs is reachable and every card the rules refuse
// is not. Either way it is only observable in a document that has focus in it.
// What a large text setting does to the table's fixed card geometry is the
// other question no renderer can answer: it needs real font metrics. The menus are
// walked by keyboard here too: where focus is, and whether a player can see it.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, openWay, registerNewAccount, startOfflineGame, uniqueUsername } from "./helpers/navigation";
import { exchangeSave, offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { resumeToExchangePrompt } from "./helpers/exchangePrompt";
import { atRest } from "./helpers/settle";

import { HAND_CARDS, TABLE } from "./helpers/selectors.ts";
import { it as copy } from "../../locales/it";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens";

// ── A11Y-02 ──────────────────────────────────────────────────────────────────

// The names the browser reads out, which is what a tab tour sees. The app runs
// in Italian, so the rank a save file spells `K` answers to `Re` — a filter
// written in the save's own alphabet matches nothing and passes on everything.
const GIVEABLE_SPOKEN = ["4 di Cuori", "9 di Fiori"];
/** The King, and the 2 the loser has just handed over. */
const UNGIVEABLE_SPOKEN = ["Re di Picche", "2 di Picche"];

/**
 * A round mid-exchange, with the viewer as the winner who owes a card back.
 *
 * Two cards in the 3-10 range, a King that is not and the loser's 2, so "every
 * card" and "the ones the rules allow" are different answers.
 *
 * Seeded rather than played: driving an offline round to its end takes minutes
 * and repeatedly did not finish at all, and none of that is what this test is
 * about. `lib/offlineSave.ts` is the app's own restore path — AsyncStorage is
 * plain localStorage on web — so this arrives at the exchange through the same
 * code a player's interrupted match does.
 */
const midExchangeSave = () =>
  exchangeSave({
    seats: 2,
    winner: 0,
    loser: 1,
    cardFromLoser: "2_spades",
    holding: [["4_hearts", "9_clubs", "K_spades", "2_spades"], ["5_diamonds", "J_hearts"]],
  });

/** Every name focus lands on as `keys` are pressed, in order. */
async function focusTour(page: Page, keys: string[]): Promise<string[]> {
  const seen: string[] = [];
  for (const key of keys) {
    await page.keyboard.press(key);
    seen.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return "body";
        return el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24) ?? el.tagName;
      })
    );
  }
  return seen;
}

test("the exchange leaves reachable exactly the cards the rules allow", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await resumeToExchangePrompt(page, baseURL!, midExchangeSave());

  // The whole hand is on screen, which is the point of the rebuild.
  expect(await page.locator(HAND_CARDS).count(), "the whole hand is drawn").toBe(4);

  // More presses than the table has controls, so the tour wraps and every stop
  // is seen. A keyboard has no way to know a card is unpickable except by being
  // told, so a King that answers Tab and then silently does nothing is the
  // defect this looks for.
  const tour = await focusTour(page, Array<string>(24).fill("Tab"));
  // The hand is one of those stops, and the arrows walk it from end to end.
  const inHand = page.locator(`${HAND_CARDS} [role="button"]:focus`);
  for (let i = 0; i < 24 && (await inHand.count()) === 0; i++) await page.keyboard.press("Tab");
  tour.push(...(await focusTour(page, ["ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight"])));
  expect(
    tour.filter((stop) => UNGIVEABLE_SPOKEN.includes(stop)),
    `an ungiveable card must take no focus while the exchange is open — the tour was [${tour.join(", ")}]`
  ).toEqual([]);
  expect(
    new Set(tour.filter((stop) => GIVEABLE_SPOKEN.includes(stop))).size,
    `both giveable cards have to be reachable — the tour was [${tour.join(", ")}]`
  ).toBe(GIVEABLE_SPOKEN.length);
  expect(
    tour.some((stop) => stop.startsWith("Dai ")),
    `the confirm has to be reachable — the tour was [${tour.join(", ")}]`
  ).toBe(true);
});

// ── A11Y-13 ──────────────────────────────────────────────────────────────────

// The table is built from fixed boxes (components/cardFaceModel.ts CARD_W /
// CARD_H) while a text setting scales `fontSize` and leaves `lineHeight`,
// `width` and `height` alone, so every Text inside it declares
// maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}. tests/ui-rules/fontScaling.test.ts pins
// that the cap is declared; whether the cap is *enough* is a question about
// glyph metrics inside a card that clips (CardView styles.card is
// `overflow: hidden`), which only a real text engine can answer.

// What iOS goes up to with no cap at all — the state the prop exists to refuse.
const IOS_MAX_TEXT_SCALE = 3.1;
/** The pass key's label, the widest a key reads in Italian. */
const PASSA = "Passa";

interface Clipped {
  label: string;
  text: string;
  outsideBy: string;
}

/**
 * Every text in the table whose glyphs would be cut off by a clipping ancestor
 * once `fontSize` is multiplied by `scale`.
 *
 * Ink, not line box: a Text taller than its own `lineHeight` still draws in
 * full — what removes a glyph is an ancestor with `overflow: hidden`, which is
 * what a card is.
 */
async function clippedGlyphs(page: Page, scale: number): Promise<Clipped[]> {
  return page.evaluate((factor) => {
    const table = document.querySelector('[data-testid="game-table"]');
    if (!table) return [];
    // A screen-reader-only node (lib/a11y.tsx `srOnly`) is a 1px box that
    // clips its own sentence on purpose, so size is what tells the two apart.
    const SR_ONLY_MAX = 2;
    const leaves = Array.from(table.querySelectorAll<HTMLElement>("*")).filter(
      (el) =>
        el.children.length === 0 &&
        (el.textContent ?? "").trim().length > 0 &&
        el.clientWidth > SR_ONLY_MAX &&
        el.clientHeight > SR_ONLY_MAX
    );
    for (const el of leaves) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(size)) el.style.fontSize = `${size * factor}px`;
    }

    const clipperOf = (el: HTMLElement): HTMLElement | null => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflow !== "visible" || s.overflowX !== "visible" || s.overflowY !== "visible") {
          return p;
        }
      }
      return null;
    };

    const out: { label: string; text: string; outsideBy: string }[] = [];
    for (const el of leaves) {
      const clipper = clipperOf(el);
      if (!clipper) continue;
      const box = el.getBoundingClientRect();
      // The glyphs can draw outside the line box in either direction, so the
      // ink extent is the box grown by the overflow on every side.
      const padX = Math.max(0, el.scrollWidth - el.clientWidth);
      const padY = Math.max(0, el.scrollHeight - el.clientHeight);
      const limit = clipper.getBoundingClientRect();
      const outside = Math.max(
        limit.top - (box.top - padY),
        limit.left - (box.left - padX),
        box.bottom + padY - limit.bottom,
        box.right + padX - limit.right
      );
      // Sub-pixel differences are rounding, not a lost glyph.
      if (outside > 1) {
        out.push({
          label: el.closest("[aria-label]")?.getAttribute("aria-label") ?? "",
          text: (el.textContent ?? "").trim().slice(0, 24),
          outsideBy: outside.toFixed(1),
        });
      }
    }
    return out;
  }, scale);
}

test("no word on the table clips at its font-scale cap", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await openApp(page, baseURL!);
  await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all" });
  await page.locator(TABLE).waitFor({ timeout: 60_000 });
  // Settled, not merely rendered. This measures a glyph's ink against the box
  // that clips it, and a card still under a transform — the deal's own drop and
  // rotate, or the hand changing size as the turn arrives (#344) — reports
  // clipping the glyph does not actually have. The table is on screen well
  // before any of that has finished.
  await page.waitForTimeout(2_500);

  const atCap = await clippedGlyphs(page, TABLE_FONT_SCALE_MAX);
  expect(
    atCap,
    `clipped at the declared cap of ${TABLE_FONT_SCALE_MAX}x:
${JSON.stringify(atCap, null, 2)}`
  ).toEqual([]);

  // The other half, and the reason the cap is not a no-op: uncapped, the same
  // measurement finds glyphs the card cuts off. Without this the check above
  // would pass just as happily against a table that never clips anything.
  const uncapped = await clippedGlyphs(page, IOS_MAX_TEXT_SCALE / TABLE_FONT_SCALE_MAX);
  expect(
    uncapped.length,
    `at ${IOS_MAX_TEXT_SCALE}x the cap has to be what saves the glyphs`
  ).toBeGreaterThan(0);
});

/** On top of the cap: the label at this size is wider than its key. */
const PASSA_TOO_LARGE = 3;

/** A straight to the Jack on the pile and a hand with nothing to beat it, so PASSA is the only move and wears its ring. */
const passOnlySave = () =>
  offlineSave({
    seats: 4,
    holding: [
      ["4_clubs", "4_hearts", "5_clubs", "5_diamonds", "9_diamonds", "9_hearts", "10_hearts", "10_spades", "J_hearts", "J_spades", "A_clubs", "A_diamonds", "2_hearts"],
      ["3_spades", "Q_hearts", "K_clubs", "6_hearts", "8_hearts"],
      ["3_hearts", "Q_spades", "K_spades", "6_spades", "8_spades"],
      ["3_clubs", "Q_clubs", "K_hearts", "6_clubs", "8_diamonds"],
    ],
    pile: { cards: ["6_diamonds", "7_diamonds", "8_clubs", "9_spades", "10_diamonds", "J_clubs"], by: 3 },
  });

test("PASSA's label fits at the font-scale cap when it is the only move", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await resumeSaved(page, baseURL!, passOnlySave());
  await expect(page.getByTestId("btn-passa-surface"), "PASSA wears the only-move ring").toHaveCSS("border-top-width", "3px", { timeout: 15_000 });
  await atRest(page, TABLE);

  const atCap = await clippedGlyphs(page, TABLE_FONT_SCALE_MAX);
  expect(atCap, `clipped at the declared cap of ${TABLE_FONT_SCALE_MAX}x:\n${JSON.stringify(atCap, null, 2)}`).toEqual([]);

  const tooLarge = await clippedGlyphs(page, PASSA_TOO_LARGE);
  expect(
    tooLarge.map((c) => c.text),
    "the measurement reaches PASSA's label, which clips where its key cannot hold it"
  ).toContain(PASSA);
});

/** The dialog on top: its name, and what holds focus, once focus has gone in. */
async function openDialog(page: Page, name: string) {
  const dialog = page.locator('[role="dialog"][aria-modal="true"]').last();
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement)), `focus goes into "${name}"`).toBe(true);
  return dialog.evaluate((el) => ({
    name: el.getAttribute("aria-label") ?? "",
    focusHidden: document.activeElement?.closest('[aria-hidden="true"]') !== null,
  }));
}

test("every menu dialog has a name, takes focus onto something a reader can see, and closes on its backdrop, or on its own way back where it is a whole page", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("dialog"));
  await page.route("**/api/ratings/leaderboard", (route) =>
    route.fulfill({ json: [{ rank: 1, userId: "someone-else", username: "Ana", rating: 1200, rounds: 40 }] })
  );
  const press = (name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first().click();
  const opened: [string, string, () => Promise<unknown>][] = [
    ["/", copy["settings.title"], () => press(copy["home.settingsA11yLabel"])],
    ["/", copy["profile.changePasswordModalTitle"], async () => {
      await press(copy["home.settingsA11yLabel"]);
      await page.getByRole("tab", { name: copy["settings.viewAccount"], exact: true }).click();
      await press(copy["profile.changePasswordAction"]);
    }],
    ["/leaderboard", "Ana", () => press(copy["playerMenu.openA11yLabel"].replace("{{username}}", "Ana"))],
    ["/", copy["room.inviteFriendsTitle"], async () => {
      await openWay(page, copy["onlineLobby.title"]);
      await press(copy["onlineLobby.createRoom"]);
      await press(copy["room.invite"]);
    }],
  ];
  const found: Record<string, unknown> = {};
  const owed: Record<string, unknown> = {};
  /** A whole page leaves nothing of the screen under it to press. */
  const pages = new Map([[copy["settings.title"], copy["settings.closeA11yLabel"]]]);
  for (const [path, name, open] of opened) {
    await page.goto(`${baseURL}${path}`);
    await open();
    found[name] = await openDialog(page, name);
    owed[name] = { name, focusHidden: false };
    const back = pages.get(name);
    if (back) {
      await press(back);
      await expect(page.locator('[role="dialog"][aria-modal="true"]'), `${name} closes on its way back`).toHaveCount(0);
      continue;
    }
    await page.mouse.move(4, 4);
    await page.mouse.down();
    // A screen still arriving scrolls the document under the press, on its own time.
    await page.evaluate(() => document.dispatchEvent(new Event("scroll")));
    await page.mouse.up();
    // The page it was opened from may be a dialog itself, and stays.
    await expect(page.getByRole("dialog", { name, exact: true }), `${name} closes on its backdrop`).toHaveCount(0);
  }
  expect(found).toEqual(owed);
});

/** Tabs until focus comes round: how many controls it stopped at, and those that show the browser's own ring or none. A field is ringed by its row. */
async function tabStops(page: Page): Promise<{ stops: number; bare: string[] }> {
  const bare: string[] = [];
  let stops = 0;
  await page.evaluate(() => Object.assign(window, { murlanStops: new Set() }));
  for (;;) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const seen = (window as unknown as { murlanStops: Set<Element> }).murlanStops;
      const at = document.activeElement!;
      if (seen.has(at)) return null;
      seen.add(at);
      if (at === document.body) return { name: "body", ringed: true };
      const drawn = [at];
      if (at.matches("input,textarea")) for (let up = at.parentElement; up && drawn.length < 4; up = up.parentElement) drawn.push(up);
      // A zoomed page says less than the two pixels it draws.
      const ringed = drawn.some((el) => getComputedStyle(el).outlineStyle === "solid" && parseFloat(getComputedStyle(el).outlineWidth) >= 1);
      return { name: at.getAttribute("aria-label") ?? at.tagName, ringed };
    });
    if (!stop) return { stops, bare };
    if (stop.name !== "body") stops++;
    if (!stop.ringed) bare.push(stop.name);
  }
}

test("by keyboard every stop on the menus is ringed, a screen takes focus as it opens, and one Escape goes back once, to what opened it", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await openApp(page, baseURL!);
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  const ringed = async (where: string, least: number) => {
    const { stops, bare } = await tabStops(page);
    expect(bare, `${where}: stops with no ring of the app's`).toEqual([]);
    expect(stops, `${where}: controls Tab reaches`).toBeGreaterThanOrEqual(least);
  };
  const enter = async (name: string) => {
    await page.getByRole("button", { name, exact: true }).locator("visible=true").first().focus();
    await page.keyboard.press("Enter");
  };
  await page.keyboard.press("Tab");
  await ringed("home", 5);
  for (const [name, path, back, least] of [
    [copy["lobby.titleVsBot"], "/lobby", copy["common.back"], 5],
    [copy["home.customize"], "/profile", copy["common.back"], 3],
    [copy["home.settingsA11yLabel"], "/", copy["settings.closeA11yLabel"], 5],
  ] as const) {
    await enter(name);
    await expect.poll(focused, `${name} takes focus`).toBe(back);
    expect(new URL(page.url()).pathname).toBe(path);
    await ringed(name, least);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect.poll(focused, `home has its place back after ${name}`).toBe(name);
    expect(new URL(page.url()).pathname, "and is still there after a second Escape").toBe("/");
  }
  await enter(copy["home.settingsA11yLabel"]);
  await page.getByRole("tab", { name: copy["settings.viewHelp"] }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: copy["home.howToPlay"] }).press("Enter");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/rules");
  await expect.poll(focused, "the rules take focus").toBe(copy["common.back"]);
  await page.keyboard.press("Escape");
  await expect.poll(focused, "the settings stand again").toBe(copy["settings.closeA11yLabel"]);
  await page.keyboard.press("Escape");
  await expect.poll(focused, "home has its place back after the settings and a page out of them").toBe(copy["home.settingsA11yLabel"]);
  for (const [path, least] of [["/rules", 3], ["/auth", 5]] as const) {
    await page.goto(`${baseURL}${path}`);
    await page.getByRole("button", { name: copy["common.back"], exact: true }).waitFor();
    await ringed(path, least);
  }
});
