// Losing the connection mid-game, and getting it back.
//
// The server half of this — the grace timer, the seat takeover when it expires
// — is covered by tests/integration/gameplay.test.ts ("a vacated seat does not
// deadlock the table"). What only a real browser can show is the half the
// player actually experiences: that the table says so instead of silently
// freezing, and that it clears itself once the socket is back.
//
// Going offline necessarily fails the socket's reconnects. The fixture watches
// this spec's own context too, and matches what going offline raises exactly
// (`isExpectedNoise`); the collector below skips the whole offline window.

import type { Page, WebSocketRoute } from "@playwright/test";
import { test, expect, isExpectedNoise } from "./fixtures";
import { dismissStartAnnouncement, openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { sweepSizes } from "./helpers/tapTargets";
import { openOnlineTable } from "./helpers/onlineTable";
import { driveSeats, tableDescription, toggle } from "./helpers/bot";
import { PAST_HOLD_MS, tap } from "./helpers/press";
import { EXCHANGE_PREFIX, GIVEBACK_RANK_WORDS, YOUR_TURN_PREFIX } from "./helpers/labels";
import { HAND_CARD_BOXES, HAND_CARDS } from "./helpers/selectors";
import { settled } from "./helpers/settle";
import { createDeck } from "../../lib/game/gameEngine";
import { Reconnect } from "../../lib/tokens";
import { en } from "../../locales/en";
import { it } from "../../locales/it";
import { sq } from "../../locales/sq";

const RECONNECTING = "Riconnessione…";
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

/** The retry key holds its words in every language, set in turn on the one key the lost link draws. */
async function expectRetryFits(page: Page) {
  const was = page.viewportSize()!;
  const failures: string[] = [];
  for (const size of KEY_SIZES) {
    await page.setViewportSize(size);
    await settled(page, 2_000);
    for (const words of [en, it, sq].map((l) => l["common.retry"])) {
      const { key, lines, broken } = await page.getByTestId("btn-retry").evaluate((el, words) => {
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
        text.nodeValue = own;
        return { key: { left, right, top, bottom }, lines: Object.values(lines), broken };
      }, words);
      const at = `"${words}" at ${size.width}x${size.height}`;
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

async function sitWithBots(page: Page, baseURL: string) {
  await openApp(page, baseURL);
  await registerNewAccount(page, uniqueUsername("e2erec"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await fillWithBotsAndStart(page);
  await expect(page.getByTestId("game-table")).toBeVisible();
}

test("online — a dropped connection says so, and the table comes back", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(4 * 60_000);

  const context = await browser.newContext({ locale: "it-IT" });
  const page: Page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Everything the browser reports while the network is up. The offline window
  // is excluded on purpose — a failed socket connection is the thing under
  // test, not a defect.
  let networkDown = false;
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (networkDown) return;
    if (msg.type() !== "error" && msg.type() !== "warning") return;
    if (isExpectedNoise(msg.text(), msg.location().url)) return;
    errors.push(`console.${msg.type()}: ${msg.text()}`);
  });
  page.on("pageerror", (err) => {
    if (networkDown) return;
    errors.push(`pageerror: ${err.message}`);
  });

  // Routed from the first document: the route is installed by an init script,
  // and engine.io-client keeps the WebSocket it found when it loaded.
  const held: WebSocketRoute[] = [];
  let holding = false;
  let pressed = false;

  try {
    await page.routeWebSocket(/socket\.io/, (ws) => {
      if (holding) held.push(ws);
      if (!holding || pressed) ws.connectToServer();
    });
    await sitWithBots(page, baseURL!);
    const table = page.locator('[data-testid="game-table"]');

    const greyOf = () =>
      page.evaluate((ids) => {
        const seen = ids.map((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          return el ? getComputedStyle(el).filter : "missing";
        });
        return new Set(seen).size === 1 ? seen[0] : ids.map((id, i) => `${id}: ${seen[i]}`).join("; ");
      }, ["table-felt", "game-top-bar", "score-pill-layer", "control-rail-layer", "game-table"]);
    expect(await greyOf(), "a live table is not grey").toBe("none");

    networkDown = true;
    await context.setOffline(true);

    // The whole point: a disconnect is a speed bump, not a cliff. The
    // player is told, and the table stays on screen rather than being replaced
    // by an error or left silently frozen.
    await expect(page.getByTestId("link-down").getByText(RECONNECTING)).toBeVisible({ timeout: 45_000 });
    await expect(table).toBeVisible();
    expect(await greyOf(), "the table holds its breath, with no fade under reduced motion").toBe(GREY);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const retry = page.getByRole("button", { name: `${LOST}, ${RETRY}` });
    await expect(retry, "still down past the give-up, the slab offers Riprova").toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("link-down").getByText(LOST)).toBeVisible();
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

    await setDeviceOffline(context, page, true);
    await expect(page.getByTestId("link-down").getByText(OFFLINE), "the device offline outranks the reconnect").toBeVisible();
    const seen = await page.getByTestId("notice-offline").evaluate((el) => {
      let k = 1;
      for (let at: Element | null = el; at; at = at.parentElement) k *= Number(getComputedStyle(at).opacity);
      return k;
    });
    expect(seen, "the banner off the table yields to the table").toBe(0);
    // The app keeps its own retry going under the give-up, one every 5 s at most, and an attempt of
    // its own reaching the server would bring the table back before Riprova is pressed, taking the
    // button with it. An attempt starts no other until it fails, and a socket left unconnected here
    // fails only at socket.io's 20 s `timeout`, so the press waits for the app's attempt to be held:
    // what reaches the server after the press is Riprova's. Held before the network is back, or one
    // let through a moment earlier could still open once it is.
    holding = true;
    await expect.poll(() => held.length, { message: "the app's own attempt, held", timeout: 10_000 }).toBe(1);
    await setDeviceOffline(context, page, false);
    networkDown = false;

    // Back inside the server's grace window, so the seat was never vacated: the
    // table says so, lets go of the grey and is the same table.
    pressed = true;
    await Promise.all([
      // Watched from before the press: the pill may say it for a few frames only.
      expectPlate(page, BACK, BACK_PAINT, 30_000),
      retry.click().then(() => expect.poll(() => held.length, "Riprova opens a socket of its own").toBe(2)),
    ]);
    await expect(page.getByTestId("notice-turn").getByText(BACK)).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId("btn-retry"), "Riprova goes with the lost link").toHaveCount(0);
    await expect(page.getByTestId("btn-gioca"), "GIOCA is there with the link").toBeVisible();
    expect(await greyOf(), "the colour comes back").toBe("none");
    await expect(table).toBeVisible();

    expect(errors, "no console errors/warnings outside the offline window").toEqual([]);
  } finally {
    await context.close();
  }
});

/** The link of one page to the server: cut and let back at once, not at the pace a ping times out. */
async function cuttable(page: Page): Promise<{ cut: () => Promise<void>; mend: () => Promise<void> }> {
  const open = new Set<WebSocketRoute>();
  // Held rather than refused: an attempt left alone fails only at socket.io's own `timeout`, longer than a vote is open.
  const waiting: WebSocketRoute[] = [];
  let down = false;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    open.add(ws);
    if (down) waiting.push(ws);
    else ws.connectToServer();
  });
  return {
    cut: async () => {
      down = true;
      for (const ws of open) await ws.close();
      open.clear();
      await expect(page.getByTestId("link-down").getByText(RECONNECTING), "the table says that the link is gone").toBeVisible({ timeout: 20_000 });
    },
    mend: async () => {
      down = false;
      for (const ws of waiting.splice(0)) ws.connectToServer();
      await expect(page.getByTestId("link-down").getByText(RECONNECTING)).toBeHidden({ timeout: 30_000 });
    },
  };
}

const handOf = (page: Page) => page.locator(HAND_CARDS).evaluateAll((els) => els.map((el) => ({ name: el.getAttribute("aria-label")!, box: el.getBoundingClientRect() })).sort((a, b) => a.box.x - b.box.x).map(({ name, box }) => ({ name, x: box.x + box.width / 2, y: box.y + box.height / 2 })));
const names = async (page: Page) => (await handOf(page)).map((c) => c.name);

/** Held still over the row, as a finger that has not let go. */
async function pickUpFrom(page: Page, at: number, dx: number, dy: number) {
  await dismissStartAnnouncement(page);
  const card = (await handOf(page))[at];
  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
  await page.mouse.move(card.x + dx, card.y + dy, { steps: 12 });
  await expect(page.getByTestId("held-shadow"), "the card is up").toHaveCount(1);
  return card.name;
}

const nextRound = (page: Page) => page.getByRole("button", { name: it["roundOverOverlay.nextRoundA11yLabel"], exact: true });
const EXCHANGE = '[data-testid="exchange-prompt"]:has-text("Scegli da 3 a 10")';

async function loadAgain(page: Page) {
  await page.reload();
  await page.getByRole("button", { name: it["home.returnToTable"] }).click({ timeout: 15_000 });
  await page.getByTestId("game-table").waitFor({ timeout: 30_000 });
}

async function handAnswers(page: Page) {
  const row = await names(page);
  const card = await pickUpFrom(page, 0, 520, -10);
  await page.mouse.up();
  await expect.poll(() => names(page).then((n) => n.indexOf(card)), "the hand answers a drag").toBeGreaterThan((row.length - 1) / 2);
}

const motion = (pages: Page[], reducedMotion: "reduce" | "no-preference") => Promise.all(pages.map((page) => page.emulateMedia({ reducedMotion })));

// One match, because a match is what costs the time here. Four accounts: two links are lost over the same half minute, and one player left ends the match.
test("a match keeps every hand whole through a lost link, a page loaded again and a bot at the seat, from a drag to the next round's exchange, and the retry key holds its words", async ({ browser, baseURL }) => {
  test.setTimeout(4 * 60_000);
  const links = new Map<Page, Awaited<ReturnType<typeof cuttable>>>();
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 4,
    gameMode: "free_for_all",
    viewport: { width: 844, height: 390 },
    motion: true,
    prepare: async (page) => void links.set(page, await cuttable(page)),
  });
  try {
    const [away, others] = [table.page, table.others];
    const [stays, gone] = others;
    const pages = [away, ...others];
    const link = links.get(away)!;
    const goneLink = links.get(gone)!;
    const vacated = stays.getByTestId("seat-vacated-chip");
    const takenBack = async (page: Page, left: number) => {
      await links.get(page)!.mend();
      const reclaim = page.getByRole("button", { name: it["onlineGame.leftTableReclaim"], exact: true });
      // The way back is offered once the server has answered the page that its seat is a bot's.
      await expect(async () => {
        if (await reclaim.isEnabled({ timeout: 100 }).catch(() => false)) await reclaim.click();
        await expect(vacated, "the seat is its player's again").toHaveCount(left, { timeout: 1_000 });
      }).toPass({ timeout: 25_000 });
    };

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
          await loadAgain(stays);
          await stays.mouse.up();
          await expect.poll(() => names(stays).then((n) => n.toSorted()), { message: "the hand it had, after the page was loaded again", timeout: 15_000 }).toEqual(theirs.toSorted());
        })(),
      ]);
    });

    await test.step("a card thrown while the link is down is played once at most, and never lost", async () => {
      const mine = await names(away);
      const thrown = await pickUpFrom(away, 0, 0, -170);
      await link.cut();
      await away.mouse.up();
      await link.mend();
      await expect
        .poll(async () => {
          const now = await names(away);
          const onPile = await stays.locator('[data-testid="pile-card"]').count();
          return now.length + onPile === mine.length && now.includes(thrown) === (onPile === 0);
        }, { message: "the card is in the hand or on the pile, on both sides of the link", timeout: 20_000 })
        .toBe(true);
      // Back to who led: a turn that runs out under one of the others would play from the hand it is about to hold.
      if (!(await names(away)).includes(thrown)) await Promise.all(others.map((page) => tap(page, page.getByTestId("btn-passa"))));
    });

    await test.step("a bot takes the seat in the middle of a drag, and gives it back", async () => {
      const [mine, theirs] = await Promise.all([away, stays].map(names));
      await pickUpFrom(away, 2, 160, -120);
      const card = await pickUpFrom(stays, 0, 520, -10);
      await Promise.all([link.cut(), goneLink.cut()]);
      await Promise.all([
        expect(vacated, "a bot has each seat").toHaveCount(2, { timeout: 60_000 }),
        expect(gone.getByTestId("btn-retry")).toBeVisible({ timeout: 45_000 }).then(() => expectRetryFits(gone)),
      ]);
      await stays.mouse.up();
      await expect.poll(() => names(stays).then((n) => [n.length, n.indexOf(card) > n.length / 2]), "a card held while a seat changes hands goes where it is let go").toEqual([theirs.length, true]);
      await away.mouse.up();
      await takenBack(away, 1);
      await expect
        .poll(async () => {
          const now = await names(away);
          return now.length > 0 && now.every((name) => mine.includes(name)) && new Set(now).size === now.length;
        }, { message: "what is left of the hand they held, no card twice", timeout: 15_000 })
        .toBe(true);
      await handAnswers(away);
    });

    await test.step("a bot at the seat when the round ends, and the podium through a lost link and a page loaded again", async () => {
      await motion(pages, "reduce");
      await driveSeats(pages.filter((page) => page !== gone), { isFinished: (page) => nextRound(page).isVisible() });
      await expect(stays.getByTestId("round-podium").getByTestId("seat-vacated-chip"), "the podium says whose seat a bot has").toHaveCount(1);
      await takenBack(gone, 0);
      await expect(gone.getByTestId("round-podium"), "who sees the same podium").toBeVisible();
      await goneLink.cut();
      await expect(gone.getByTestId("round-podium"), "the podium stays through a lost link").toBeVisible();
      await Promise.all([goneLink.mend(), loadAgain(stays)]);
      await expect(gone.getByTestId("podium-portrait")).toHaveCount(pages.length);
      await expect(nextRound(stays), "a page loaded again at the round's end still asks for the next").toBeVisible({ timeout: 12_000 });
    });

    let winner = -1;
    for (let deal = 0; winner < 0 && deal < 4; deal++) {
      await test.step("a deal, with the link lost under one and the page loaded again under the other", async () => {
        if (deal > 0) await driveSeats(pages, { isFinished: (page) => nextRound(page).isVisible() });
        await motion(pages, "no-preference");
        for (const page of pages) await nextRound(page).click();
        await Promise.all(pages.map((page) => page.locator(HAND_CARDS).first().waitFor({ timeout: 25_000 })));
        await Promise.all([link.cut(), loadAgain(stays)]);
        await link.mend();
        // An exchange may already have moved a card from one hand to another.
        await expect.poll(async () => (await Promise.all(pages.map(names))).flat().length, { message: "every card dealt is in one of the hands", timeout: 20_000 }).toBe(createDeck().length);
        const dealt = (await Promise.all(pages.map(names))).flat();
        expect(new Set(dealt).size, "and none of them twice").toBe(dealt.length);
        await motion(pages, "reduce");
        // A deal whose loser holds both Jokers has no exchange (docs/GAME-RULES.md §10.1).
        await expect
          .poll(async () => {
            await Promise.all(pages.map(dismissStartAnnouncement));
            const said = await Promise.all(pages.map(tableDescription));
            const open = said.some((s) => s?.startsWith(EXCHANGE_PREFIX));
            winner = (await Promise.all(pages.map((page) => page.locator(EXCHANGE).isVisible()))).indexOf(true);
            return winner >= 0 || (!open && said.some((s) => s?.startsWith(YOUR_TURN_PREFIX)));
          }, { message: "the exchange asks, or the round has begun without one", timeout: 25_000 })
          .toBe(true);
      });
    }
    expect(winner, "no deal of four had an exchange").toBeGreaterThanOrEqual(0);

    await test.step("an exchange, with the link lost and the page loaded again under who gives, and the link lost under who takes", async () => {
      const giver = pages[winner];
      const asked = await Promise.all(pages.map(async (page) => page !== giver && (await tableDescription(page))?.startsWith(EXCHANGE_PREFIX)));
      const taker = pages[asked.indexOf(true)];
      const short = (await names(taker)).length;
      const held = (await names(giver)).toSorted();
      const same = async (when: string) => {
        await expect(giver.locator(EXCHANGE), `the exchange still asks ${when}`).toBeVisible({ timeout: 15_000 });
        expect((await names(giver)).toSorted(), `the same hand ${when}`).toEqual(held);
      };
      await links.get(giver)!.cut();
      await links.get(giver)!.mend();
      await same("with the link back");
      await loadAgain(giver);
      await same("after the page is loaded again");

      await links.get(taker)!.cut();
      const low = (await names(giver)).find((name) => GIVEBACK_RANK_WORDS.some((rank) => name.startsWith(`${rank} `)))!;
      expect(await toggle(giver, giver.getByRole("button", { name: low, exact: true })), `${low} could not be chosen`).toBe(true);
      await tap(giver, giver.getByTestId("btn-gioca"));
      await links.get(taker)!.mend();
      await expect.poll(() => names(taker), { message: "the card given while they were away is in their hand", timeout: 20_000 }).toContain(low);
      await expect.poll(async () => [(await names(giver)).length, (await names(taker)).length], "both hands are whole").toEqual([held.length - 1, short + 1]);
    });

    await driveSeats(pages, { isFinished: async (page) => (await page.locator('[data-testid="pile-card"]').count()) > 0 });
    expect(table.errors.filter((e) => !/WebSocket/i.test(String(e))), "no console errors").toEqual([]);
  } finally {
    await table.close();
  }
});
