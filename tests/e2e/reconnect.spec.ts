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
import { stage } from "./helpers/tableStage";
import { sweepSizes } from "./helpers/tapTargets";
import { openOnlineTable } from "./helpers/onlineTable";
import { driveSeats, toggle } from "./helpers/bot";
import { PAST_HOLD_MS, tap } from "./helpers/press";
import { GIVEBACK_RANK_WORDS } from "./helpers/labels";
import { HAND_CARDS } from "./helpers/selectors";
import { settled } from "./helpers/settle";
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
/** The turn pill's approved paint in each link state. */
const PAINT = {
  lost: { ink: "rgb(255, 207, 198)", dot: "rgb(224, 128, 111)" },
  back: { ink: "rgb(212, 236, 206)", dot: "rgb(143, 191, 138)" },
};
/** How far apart a shade's or an edge's channels stand; a glow's colour is further. */
const NEUTRAL = 24;
/**
 * The turn pill's paint, read whole in the first frame it says `words`: an own turn takes the pill
 * over as soon as the link is back, so a second read may find another pill.
 */
async function expectPlate(page: Page, words: string, want: (typeof PAINT)["lost"], timeout: number) {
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
        text.nodeValue = own;
        const { left, right, top, bottom } = el.getBoundingClientRect();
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

// Apart from the comeback below, whose every second offline comes out of the server's grace window.
test("the retry key holds its words at every size", async ({ page, context, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await sitWithBots(page, baseURL!);
  await context.setOffline(true);
  await expect(page.getByTestId("btn-retry")).toBeVisible({ timeout: 45_000 });
  await expectRetryFits(page);
});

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
    await expect(page.getByTestId("notice-turn").getByText(RECONNECTING)).toBeVisible({ timeout: 45_000 });
    await expect(table).toBeVisible();
    expect(await greyOf(), "the table holds its breath, with no fade under reduced motion").toBe(GREY);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const retry = page.getByRole("button", { name: `${LOST}, ${RETRY}` });
    await expect(retry, "still down past the give-up, the pill offers Riprova").toBeVisible({ timeout: 30_000 });
    expect(await greyOf(), "the table stays grey once it gives up").toBe(GREY);
    await sweepSizes(page, "turn pill, connection lost");
    const key = page.getByTestId("btn-retry");
    await expect(key, "the key rail offers Riprova beside the pill").toBeVisible();
    await expect(page.getByTestId("btn-gioca"), "Riprova takes GIOCA's place").toHaveCount(0);
    const box = (await key.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.min(box.width, box.height), "a thumb-sized key").toBeGreaterThanOrEqual(44);
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, "on screen").toBe(true);
    const hand = (await page.getByTestId("hand-slot").boundingBox())!;
    expect(box.x + box.width <= hand.x || box.x >= hand.x + hand.width, "beside the hand, never over it").toBe(true);
    await expectPlate(page, LOST, PAINT.lost, 5_000);

    await setDeviceOffline(context, page, true);
    await expect(page.getByTestId("notice-turn").getByText(OFFLINE), "the device offline outranks the reconnect").toBeVisible();
    const offTable = await stage(page).plate('[data-testid="notice-offline"]');
    expect(offTable?.opacity, "the pill off the table yields to the table").toBe(0);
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
      expectPlate(page, BACK, PAINT.back, 30_000),
      retry.click().then(() => expect.poll(() => held.length, "Riprova opens a socket of its own").toBe(2)),
    ]);
    await expect(page.getByTestId("notice-turn").getByText(BACK)).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId("btn-retry"), "Riprova goes with the lost link").toHaveCount(0);
    await expect(page.getByTestId("btn-gioca"), "GIOCA returns with the link").toBeVisible();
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
      await expect(page.getByTestId("notice-turn").getByText(RECONNECTING), "the table says that the link is gone").toBeVisible({ timeout: 20_000 });
    },
    mend: async () => {
      down = false;
      for (const ws of waiting.splice(0)) ws.connectToServer();
      await expect(page.getByTestId("notice-turn").getByText(RECONNECTING)).toBeHidden({ timeout: 30_000 });
    },
  };
}

const handOf = (page: Page) => page.locator(HAND_CARDS).evaluateAll((els) => els.map((el) => ({ name: el.getAttribute("aria-label")!, box: el.getBoundingClientRect() })).sort((a, b) => a.box.x - b.box.x).map(({ name, box }) => ({ name, x: box.x + box.width / 2, y: box.y + box.height / 2 })));
const names = async (page: Page) => (await handOf(page)).map((c) => c.name);

test("a link lost in the middle of a drag loses no card, plays none twice, and the hand answers again", async ({ browser, baseURL }) => {
  test.setTimeout(4 * 60_000);
  const links = new Map<Page, Awaited<ReturnType<typeof cuttable>>>();
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 2,
    gameMode: "free_for_all",
    viewport: { width: 844, height: 390 },
    motion: true,
    prepare: async (page) => void links.set(page, await cuttable(page)),
  });
  try {
    const { page, others } = table;
    const link = links.get(page)!;
    const pickUp = async (at: number, dx: number, dy: number) => {
      const card = (await handOf(page))[at];
      await page.mouse.move(card.x, card.y);
      await page.mouse.down();
      await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
      await page.mouse.move(card.x + dx, card.y + dy, { steps: 12 });
      return card.name;
    };
    const before = await names(page);

    // Put back into the hand while the link is down.
    const moved = await pickUp(0, 500, -10);
    await link.cut();
    await page.mouse.up();
    await expect.poll(() => names(page).then((n) => n.toSorted()), "the whole hand, with the link down").toEqual(before.toSorted());
    await link.mend();
    await expect.poll(() => names(page).then((n) => n.toSorted()), "the whole hand, with the link back").toEqual(before.toSorted());
    expect(before).toContain(moved);

    // Let go over the table while the link is down: played once at most, and never lost.
    const lead = (await names(page)).findIndex((n) => n === before[0]);
    const thrown = await pickUp(lead, 0, -170);
    await link.cut();
    await page.mouse.up();
    await link.mend();
    const seen = () => others[0].locator('[data-testid="pile-card"]').count();
    await expect
      .poll(async () => {
        const mine = await names(page);
        const onPile = await seen();
        return mine.length + onPile === before.length && mine.includes(thrown) === (onPile === 0);
      }, { message: "the card is in the hand or on the pile, on both sides of the link", timeout: 20_000 })
      .toBe(true);

    const row = await names(page);
    const last = await pickUp(0, 520, -10);
    await page.mouse.up();
    await expect.poll(() => names(page).then((n) => n.indexOf(last)), "the hand answers a drag again").toBeGreaterThan(row.length / 2);
    expect(table.errors.filter((e) => !/WebSocket/i.test(String(e))), "no console errors").toEqual([]);
  } finally {
    await table.close();
  }
});

test("a link lost at the round's end and in the middle of an exchange comes back to the same podium and the same exchange", async ({ browser, baseURL }) => {
  test.setTimeout(8 * 60_000);
  const links = new Map<Page, Awaited<ReturnType<typeof cuttable>>>();
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 2,
    gameMode: "free_for_all",
    viewport: { width: 844, height: 390 },
    prepare: async (page) => void links.set(page, await cuttable(page)),
  });
  try {
    const pages = [table.page, ...table.others];
    const vote = (page: Page) => page.getByRole("button", { name: "Vai alla prossima smazzata", exact: true });
    const prompt = '[data-testid="exchange-prompt"]:has-text("Scegli da 3 a 10")';
    const loadAgain = async (page: Page) => {
      await page.reload();
      await page.getByRole("button", { name: "Torna al tuo tavolo" }).click({ timeout: 10_000 });
    };
    const finishRound = () => driveSeats(pages, { isFinished: (page) => vote(page).isVisible() });

    await finishRound();
    await links.get(pages[0])!.cut();
    await expect(pages[0].getByTestId("round-podium"), "the podium stays through a lost link").toBeVisible();
    await links.get(pages[0])!.mend();
    await expect(pages[0].getByTestId("podium-portrait")).toHaveCount(2);
    await loadAgain(pages[1]);
    await expect(vote(pages[1]), "a page loaded again at the round's end still asks for the next").toBeVisible({ timeout: 12_000 });

    let winner = -1;
    for (let deal = 0; winner < 0 && deal < 4; deal++) {
      if (deal > 0) await finishRound();
      for (const page of pages) await vote(page).click();
      // A deal whose loser holds both Jokers has no exchange (docs/GAME-RULES.md §10.1).
      await expect
        .poll(async () => {
          await Promise.all(pages.map(dismissStartAnnouncement));
          winner = (await Promise.all(pages.map((page) => page.locator(prompt).isVisible()))).indexOf(true);
          return winner;
        }, { timeout: 25_000 })
        .toBeGreaterThanOrEqual(0)
        .catch(() => undefined);
    }
    expect(winner, "no deal of four had an exchange").toBeGreaterThanOrEqual(0);
    const [giver, taker] = [pages[winner], pages[1 - winner]];
    const held = (await names(giver)).toSorted();
    await links.get(giver)!.cut();
    await links.get(giver)!.mend();
    await expect(giver.locator(prompt), "the exchange still asks").toBeVisible({ timeout: 15_000 });
    expect((await names(giver)).toSorted(), "the same hand").toEqual(held);
    await loadAgain(giver);
    await expect(giver.locator(prompt), "and after the page is loaded again").toBeVisible({ timeout: 15_000 });
    expect((await names(giver)).toSorted(), "the same hand once more").toEqual(held);

    await links.get(taker)!.cut();
    const low = (await names(giver)).find((name) => GIVEBACK_RANK_WORDS.some((rank) => name.startsWith(`${rank} `)))!;
    expect(await toggle(giver, giver.getByRole("button", { name: low, exact: true })), `${low} could not be chosen`).toBe(true);
    await tap(giver, giver.getByTestId("btn-gioca"));
    await links.get(taker)!.mend();
    await expect.poll(() => names(taker), { message: "the card given while they were away is in their hand", timeout: 20_000 }).toContain(low);
    await expect.poll(async () => [(await names(giver)).length, (await names(taker)).length], "both hands are whole").toEqual([held.length - 1, held.length - 1]);
    await finishRound();
    expect(table.errors.filter((e) => !/WebSocket/i.test(String(e))), "no console errors").toEqual([]);
  } finally {
    await table.close();
  }
});
