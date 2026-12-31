// Losing the connection mid-game, and getting it back.
//
// The server half of this — the grace timer, the seat takeover when it expires
// — is covered by tests/integration/gameplay.test.ts ("a vacated seat does not
// deadlock the table"). What only a real browser can show is the half the
// player actually experiences: that the table says so instead of silently
// freezing, and that it clears itself once the socket is back.
//
// What a match does with it at a round's end and in the exchange is `reconnectRoundEnd.spec.ts`.
//
// Going offline necessarily fails the socket's reconnects; `isExpectedNoise` matches exactly what that raises.

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { dismissStartAnnouncement } from "./helpers/navigation";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { sweepSizes } from "./helpers/tapTargets";
import { openOnlineTable } from "./helpers/onlineTable";
import { tableDescription } from "./helpers/bot";
import { cuttable, handOf, names, takenBack, type Link } from "./helpers/link";
import { PAST_HOLD_MS, tap } from "./helpers/press";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { settled } from "./helpers/settle";
import { Reconnect } from "../../lib/tokens";
import { en } from "../../locales/en";
import { it } from "../../locales/it";
import { sq } from "../../locales/sq";

const LOST = "Connessione persa";
const RETRY = "Riprova";
const BACK = "Di nuovo online";
const OFFLINE = "Senza Internet";
const GREY = `grayscale(${Reconnect.grey}) brightness(${1 - Reconnect.darken * Reconnect.grey})`;
const TURN = '[data-testid="notice-turn"]';
/** The paint of the table's sentence once the link is back. */
const BACK_PAINT = { ink: "rgb(212, 236, 206)", dot: "rgb(143, 191, 138)" };
/** How far apart a shade's or an edge's channels stand; a glow's colour is further. */
const NEUTRAL = 24;
/**
 * The turn pill's paint, read whole in the first frame it says `words`: an own turn takes the pill
 * over as soon as the link is back, so a second read may find another pill.
 */
async function expectPlate(page: Page, words: string, want: typeof BACK_PAINT, timeout: number) {
  const read = await page.waitForFunction(
    ([pill, words]) => {
      const plate = document.querySelector(pill);
      const dot = plate?.querySelector('[data-testid="turn-chip-dot"]');
      const run = [...(plate?.querySelectorAll("*") ?? [])].find((n) => n.childElementCount === 0 && n.textContent === words);
      if (!plate || !dot || !run?.checkVisibility()) return null;
      return { shadow: getComputedStyle(plate).boxShadow, paint: { ink: getComputedStyle(run).color, dot: getComputedStyle(dot).backgroundColor } };
    },
    [TURN, words] as const,
    { timeout }
  );
  const { paint, shadow } = (await read.jsonValue())!;
  expect.soft(paint, "the turn pill's paint").toEqual(want);
  const casts = [...shadow.matchAll(/rgba?\((\d+), (\d+), (\d+)[^)]*\)/g)].map((m) => m.slice(1, 4).map(Number));
  expect.soft(casts.filter((c) => Math.max(...c) - Math.min(...c) > NEUTRAL), `the turn pill casts no glow, only its dark shade and its edge: ${shadow}`).toEqual([]);
}

const KEY_SIZES = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 740, height: 360 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
];
/** The least air each side of the retry key's word, border included. */
const KEY_AIR = 4;

/** The retry key holds its words in every language, set in turn on the one key the lost link draws, and its slab leaves the play over it to be read. */
async function expectRetryFits(page: Page) {
  const was = page.viewportSize()!;
  const failures: string[] = [];
  for (const size of KEY_SIZES) {
    await page.setViewportSize(size);
    await settled(page, 2_000);
    for (const words of [en, it, sq].map((l) => l["common.retry"])) {
      const { key, lines, broken, past } = await page.getByTestId("btn-retry").evaluate((el, words) => {
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
        const own = text.nodeValue;
        text.nodeValue = words;
        const range = document.createRange();
        const lines: Record<number, { left: number; right: number; top: number; bottom: number }> = {};
        const broken: string[] = [];
        for (const { 0: word, index } of words.matchAll(/\S+/g)) {
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          const rects = [...range.getClientRects()];
          if (rects.length > 1) broken.push(word);
          for (const { left, right, top, bottom } of rects) {
            const line = (lines[Math.round(top)] ??= { left, right, top, bottom });
            line.right = right;
          }
        }
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const slab = document.querySelector('[data-testid="link-down"] > div')!.getBoundingClientRect();
        const pile = document.querySelector('[data-testid="pile-area"]')!.getBoundingClientRect();
        const past = Math.max(-slab.left, slab.right - innerWidth, (pile.top + pile.bottom) / 2 - slab.top);
        text.nodeValue = own;
        return { key: { left, right, top, bottom }, lines: Object.values(lines), broken, past };
      }, words);
      const at = `"${words}" at ${size.width}x${size.height}`;
      if (past > 0) failures.push(`${at}: the slab is ${past.toFixed(1)} px over the upper half of the pile, or off the screen`);
      if (broken.length > 0) failures.push(`${at}: breaks inside ${broken.join(", ")}`);
      for (const line of lines) {
        const [left, right] = [line.left - key.left, key.right - line.right];
        if (Math.min(left, right, line.top - key.top, key.bottom - line.bottom) < KEY_AIR || Math.abs(left - right) > 2) {
          failures.push(`${at}: ${left.toFixed(1)} px left of it, ${right.toFixed(1)} right`);
        }
      }
    }
  }
  expect(failures).toEqual([]);
  await page.setViewportSize(was);
  await settled(page, 2_000);
}

/** The table while its link is down, past the give-up and back by Riprova, all inside the server's grace. */
async function lostAndRetried(page: Page, link: Link) {
  const table = page.locator('[data-testid="game-table"]');
  const down = page.getByTestId("link-down");
  const greyOf = () =>
    page.evaluate((ids) => {
      const seen = ids.map((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return el ? getComputedStyle(el).filter : "missing";
      });
      return new Set(seen).size === 1 ? seen[0] : ids.map((id, i) => `${id}: ${seen[i]}`).join("; ");
    }, ["table-felt", "game-top-bar", "score-pill-layer", "control-rail-layer", "game-table"]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await greyOf(), "a live table is not grey").toBe("none");
  await link.cut();
  await expect(table).toBeVisible();
  expect(await greyOf(), "the table holds its breath, with no fade under reduced motion").toBe(GREY);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const retry = page.getByRole("button", { name: `${LOST}, ${RETRY}` });
  await expect(retry, "still down past the give-up, the slab offers Riprova").toBeVisible({ timeout: 30_000 });
  await expect(down.getByText(LOST)).toBeVisible();
  // The slab lands at a scale of its own.
  await settled(page, 2_000);
  expect(await greyOf(), "the table stays grey once it gives up").toBe(GREY);
  await sweepSizes(page, "the lost link's slab", [], [`${LOST}, ${RETRY}`]);
  await expect(page.getByTestId("btn-gioca"), "GIOCA keeps its place").toBeVisible();
  const box = (await page.getByTestId("btn-retry").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.min(box.width, box.height), "a thumb-sized key").toBeGreaterThanOrEqual(44);
  expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, "on screen").toBe(true);
  const cards = await page.locator(HAND_CARD_BOXES).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(cards.length, "a hand to stand clear of").toBeGreaterThan(0);
  expect(cards.filter((c) => box.x < c.x + c.width && c.x < box.x + box.width && box.y < c.y + c.height && c.y < box.y + box.height), "over the cloth, never over the hand").toEqual([]);

  await setDeviceOffline(page.context(), page, true);
  await expect(down.getByText(OFFLINE), "the device offline outranks the reconnect").toBeVisible();
  await expect(page.getByTestId("offline-banner"), "the slab off the table yields to the table").toHaveCSS("opacity", "0");
  await setDeviceOffline(page.context(), page, false);
  await expect(retry, "the key is back, alone").toHaveCount(1);

  // The app keeps its own retry going under the give-up, and an attempt of its own reaching the server would take
  // Riprova away before it is pressed. It opens no other while one hangs, so with one held what gets through is Riprova's.
  await expect.poll(link.held, { message: "the app's own attempt, held", timeout: 10_000 }).toBeGreaterThan(0);
  const before = link.opened();
  link.letNew();
  await Promise.all([
    // Watched from before the press: the pill may say it for a few frames only.
    expectPlate(page, BACK, BACK_PAINT, 30_000),
    retry.click().then(() => expect.poll(link.opened, "Riprova opens a socket of its own").toBe(before + 1)),
  ]);
  await expect(page.getByTestId("notice-turn").getByText(BACK)).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId("btn-retry"), "Riprova goes with the lost link").toHaveCount(0);
  await expect(page.getByTestId("btn-gioca"), "GIOCA is there with the link").toBeVisible();
  expect(await greyOf(), "the colour comes back").toBe("none");
  await expect(table).toBeVisible();
}

/** Held still over the row, as a finger that has not let go. */
async function pickUpFrom(page: Page, at: number, dx: number, dy: number) {
  await dismissStartAnnouncement(page);
  // A seat just given back lays its hand out again: a press aimed at where a card was picks nothing up.
  let was = "";
  await expect.poll(async () => was === (was = JSON.stringify(await handOf(page))), { message: "the hand is still", intervals: [100] }).toBe(true);
  const card = (await handOf(page))[at];
  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  // Waited in the page, behind the hold's own timer: a busy page runs both late and in order, where a wait out here
  // ends on time and the drag overtakes the hold.
  await page.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
  await page.mouse.move(card.x + dx, card.y + dy, { steps: 12 });
  await expect(page.getByTestId("held-shadow"), "the card is up").toHaveCount(1);
  return card.name;
}

async function handAnswers(page: Page) {
  const row = await names(page);
  const card = await pickUpFrom(page, 0, 520, -10);
  await page.mouse.up();
  await expect.poll(() => names(page).then((n) => n.indexOf(card)), "the hand answers a drag").toBeGreaterThan((row.length - 1) / 2);
}

// One match, because a match is what costs the time here. Four accounts: three links are lost over the same half minute, and one player left ends the match.
test("a round keeps every hand whole through a lost link, a page loaded again and a bot at the seat, and a lost link says so and comes back by its key", async ({ browser, baseURL }) => {
  test.setTimeout(4 * 60_000);
  const links = new Map<Page, Link>();
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 4,
    gameMode: "free_for_all",
    viewport: { width: 844, height: 390 },
    motion: true,
    prepare: async (page) => void links.set(page, await cuttable(page)),
  });
  try {
    const [away, others] = [table.page, table.others];
    const [stays, gone, back] = others;
    const link = links.get(away)!;
    const goneLink = links.get(gone)!;
    const vacated = stays.getByTestId("seat-vacated-chip");
    await test.step("a drag, with the link lost under one and the page loaded again under the other", async () => {
      const [mine, theirs] = await Promise.all([away, stays].map(names));
      await Promise.all([
        (async () => {
          await pickUpFrom(away, 0, 500, -10);
          await link.cut();
          await away.mouse.up();
          await expect.poll(() => names(away).then((n) => n.toSorted()), "the whole hand, with the link down").toEqual(mine.toSorted());
          await link.mend();
          await expect.poll(() => names(away).then((n) => n.toSorted()), "the whole hand, with the link back").toEqual(mine.toSorted());
        })(),
        (async () => {
          await pickUpFrom(stays, 1, 200, -120);
          // Let go after the old page is gone and before the new one listens: react-native-web
          // warns of a release whose press it never saw, and a cached bundle can be listening
          // by the time a plain reload commits. Holding the new page's scripts puts the
          // release in between, every time; routing also turns the HTTP cache off, so no
          // script slips past the hold from there.
          let letScriptsGo!: () => void;
          const scriptsHeld = new Promise<void>((resolve) => (letScriptsGo = resolve));
          await stays.route("**/*", async (route) => {
            if (route.request().resourceType() === "script") await scriptsHeld;
            await route.continue();
          });
          try {
            await stays.reload({ waitUntil: "commit" });
            await stays.mouse.up();
          } finally {
            letScriptsGo();
          }
          await stays.getByTestId("game-table").waitFor({ timeout: 30_000 });
          await stays.unrouteAll();
          await expect.poll(() => names(stays).then((n) => n.toSorted()), { message: "the hand it had, after the page was loaded again", timeout: 15_000 }).toEqual(theirs.toSorted());
        })(),
      ]);
    });

    await test.step("a card thrown while the link is down is played once at most, and never lost", async () => {
      const mine = await names(away);
      await pickUpFrom(away, 0, 0, -170);
      await link.cut();
      await away.mouse.up();
      await link.mend();
      await expect
        .poll(async () => {
          const now = await names(away);
          // Named by what left the hand: a turn that ran out meanwhile plays a card of its own choosing.
          const left = mine.filter((name) => !now.includes(name));
          const onPile = await stays.locator('[data-testid="pile-card"]').count();
          const said = (await tableDescription(stays)) ?? "";
          return now.length + left.length === mine.length && left.length <= 1 && onPile === left.length && left.every((name) => said.includes(name));
        }, { message: "the card is in the hand or on the pile, on both sides of the link", timeout: 20_000 })
        .toBe(true);
      // Back to who led: a turn that runs out under one of the others would play from the hand it is about to hold.
      if ((await names(away)).length < mine.length) await Promise.all(others.map((page) => tap(page, page.getByTestId("btn-passa"))));
    });

    await test.step("a bot takes the seat in the middle of a drag, and gives it back", async () => {
      const [mine, theirs] = await Promise.all([away, stays].map(names));
      await pickUpFrom(away, 2, 160, -120);
      const card = await pickUpFrom(stays, 0, 520, -10);
      await Promise.all([link.cut(), goneLink.cut()]);
      await Promise.all([
        expect(vacated, "a bot has each seat").toHaveCount(2, { timeout: 60_000 }),
        expect(gone.getByTestId("btn-retry")).toBeVisible({ timeout: 45_000 }).then(() => expectRetryFits(gone)),
        // The grace is what the bots are waited for: a third link lost with them is back before it runs out.
        lostAndRetried(back, links.get(back)!),
      ]);
      await stays.mouse.up();
      await expect.poll(() => names(stays).then((n) => [n.length, n.indexOf(card) > n.length / 2]), "a card held while a seat changes hands goes where it is let go").toEqual([theirs.length, true]);
      await away.mouse.up();
      await takenBack(away, link, vacated, 1);
      await expect
        .poll(async () => {
          const now = await names(away);
          return now.length > 0 && now.every((name) => mine.includes(name)) && new Set(now).size === now.length;
        }, { message: "what is left of the hand they held, no card twice", timeout: 15_000 })
        .toBe(true);
      await handAnswers(away);
    });

    expect(table.errors.filter((e) => !/WebSocket/i.test(String(e))), "no console errors").toEqual([]);
  } finally {
    await table.close();
  }
});
