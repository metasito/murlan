// Navigation through the online multiplayer chrome: registering an account,
// creating/joining a room, and starting the server-authoritative game.

import type { Page } from "@playwright/test";
import { it } from "../../../locales/it.ts";
import { openWay } from "./navigation.ts";

/**
 * From an already-authenticated home screen, opens the online room lobby.
 * Expo Router strips a parenthesised route group like `(online)` from the
 * URL entirely, so nothing about the resulting path names it — waiting for
 * the create-room button is the reliable signal that the screen mounted.
 */
export async function goToOnlineLobby(page: Page): Promise<void> {
  await openWay(page, it["onlineLobby.title"]);
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).waitFor();
}

export interface RoomSetup {
  playerCount: 2 | 3 | 4;
  gameMode: "free_for_all" | "teams";
}

/** Creates a room and returns its 6-character join code. */
export async function createRoom(page: Page, setup: RoomSetup): Promise<string> {
  if (setup.gameMode === "teams") {
    await page.getByRole("radio", { name: it["term.mode.teams"] }).click();
  }
  await page.getByRole("radio", { name: `${setup.playerCount} giocatori`, exact: true }).click();
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);

  // The code itself carries no label or testid of its own; it is the next
  // sibling of the "Codice stanza" caption (app/(online)/room.tsx), which
  // renders exactly once — confirmed on both a first room visit and a
  // revisited one, from the browser's own accessibility tree, not by reading
  // the component (#793).
  //
  // `getByText` without `exact` matches by case-insensitive substring, which
  // also catches "Inserisci codice stanza" (the lobby's join-by-code button)
  // — a false positive, not a second caption. React Navigation's Stack
  // (`app/(online)/_layout.tsx`) keeps a screen it navigated away from
  // mounted rather than tearing it down, so the lobby the room was pushed
  // from is still in the DOM underneath, `aria-hidden="true"`; the CDP
  // accessibility tree carries no node for it at all. `exact` sidesteps the
  // collision outright, with no need to reason about which copy is visible.
  const codeLocator = page
    .getByText("Codice stanza", { exact: true })
    .locator("xpath=following-sibling::*[1]");
  await codeLocator.waitFor();
  return (await codeLocator.textContent())!.trim();
}

export async function joinRoom(page: Page, code: string): Promise<void> {
  await page.getByRole("button", { name: "Inserisci codice stanza" }).click();
  await page.getByRole("textbox", { name: "Codice stanza" }).fill(code);
  await page.getByRole("button", { name: "Entra", exact: true }).click();
  await page.waitForURL(/\/room/);
}

/**
 * The room offers bots once its host has waited, and counts that wait down on `Date.now()`
 * (`BotsComingHint`, app/(online)/room.tsx). Sends the date on by the seconds the room says are left,
 * and puts it back once the offer stands: a page left ahead would misread every deadline the server
 * gives it. The wait itself is tests/native/roomMatchmakingToggle.test.tsx's.
 */
async function waitOutBotOffer(page: Page): Promise<void> {
  const [before, after] = it["room.botsComingIn"].split("{{seconds}}");
  const countdown = page.getByText(before);
  const left = Number((await countdown.textContent())!.slice(before.length, -after.length));
  if (!(left > 0)) throw new Error(`the room counts down no wait: "${await countdown.textContent()}"`);
  await page.evaluate((ms) => {
    const now = Date.now;
    Object.assign(window, { murlanNow: now });
    Date.now = () => now() + ms;
  }, left * 1000);
  await countdown.waitFor({ state: "detached", timeout: 10_000 });
  await page.evaluate(() => void (Date.now = (window as unknown as { murlanNow: typeof Date.now }).murlanNow));
}

/** Host-only: fills every empty seat with bots and starts immediately. */
export async function fillWithBotsAndStart(page: Page): Promise<void> {
  await waitOutBotOffer(page);
  // react-native-web's Switch renders both a wrapping div and an inner
  // checkbox input under the same role/label.
  await page.getByRole("switch", { name: it["room.fillWithBotsA11yLabel"] }).first().click();
  await page.getByRole("button", { name: it["room.startGame"] }).click();
  await page.waitForURL(/\/game/);
}

export async function startRoom(page: Page): Promise<void> {
  await page.getByRole("button", { name: it["room.startGame"] }).click();
  await page.waitForURL(/\/game/);
}
