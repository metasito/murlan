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
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { stage } from "./helpers/tableStage";
import { sweepSizes } from "./helpers/tapTargets";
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
  lost: { edge: "rgb(208, 87, 75)", ink: "rgb(255, 207, 198)", dot: "rgb(224, 128, 111)" },
  back: { edge: "rgba(143, 191, 138, 0.7)", ink: "rgb(212, 236, 206)", dot: "rgb(143, 191, 138)" },
};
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
      const { borderTopColor: edge, boxShadow: shadow } = getComputedStyle(plate);
      return { shadow, paint: { edge, ink: getComputedStyle(run).color, dot: getComputedStyle(dot).backgroundColor } };
    },
    [TURN, words] as const,
    { timeout }
  );
  const { paint, shadow } = (await read.jsonValue())!;
  expect.soft(paint, "the turn pill's paint").toEqual(want);
  expect.soft(shadow, "the turn pill casts no glow").toBe("none");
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
    const sampleDot = () =>
      page
        .getByTestId("notice-turn")
        .getByTestId("turn-chip-dot")
        .evaluate(async (dot) => {
          const seen: number[] = [];
          for (let i = 0; i < 9; i++) {
            seen.push(Number(getComputedStyle(dot).opacity));
            // fixed wait on purpose: nine samples 125 ms apart span one 900 ms blink
            await new Promise((r) => setTimeout(r, 125));
          }
          return seen;
        });
    const still = await sampleDot();
    expect(Math.min(...still), `the dot holds still under reduced motion: ${still}`).toBe(1);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Every frame, since the dim end of a blink is no wider than the gap between two spaced samples:
    // the opacities of the first window, one blink and a quarter long, that holds both ends of one.
    const blink = await page.evaluate(async ({ turn, words }) => {
      let seen: { at: number; opacity: number }[] = [];
      for (;;) {
        const at = await new Promise<number>(requestAnimationFrame);
        // Looked up again each frame: a pill taken off the page still has its dot, whose opacity reads "", so 0.
        const pill = document.querySelector(turn);
        const dot = pill?.querySelector('[data-testid="turn-chip-dot"]');
        const over = !dot || !pill!.textContent!.includes(words);
        if (!over) seen = [...seen.filter((s) => at - s.at <= 1125), { at, opacity: Number(getComputedStyle(dot).opacity) }];
        const opacities = seen.map((s) => s.opacity);
        if (over || (Math.min(...opacities) <= 0.4 && Math.max(...opacities) >= 0.9)) return opacities;
      }
    }, { turn: TURN, words: RECONNECTING });
    expect(Math.min(...blink), `the reconnecting dot blinks: ${blink}`).toBeLessThanOrEqual(0.4);
    expect(Math.max(...blink), `the reconnecting dot blinks: ${blink}`).toBeGreaterThanOrEqual(0.9);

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
