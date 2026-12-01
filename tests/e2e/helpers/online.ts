// Navigation through the online multiplayer chrome: registering an account,
// creating/joining a room, and starting the server-authoritative game.

import type { Page } from "@playwright/test";
import { it } from "../../../locales/it.ts";

/**
 * From an already-authenticated home screen, opens the online room lobby.
 * Expo Router strips a parenthesised route group like `(online)` from the
 * URL entirely, so nothing about the resulting path names it — waiting for
 * the create-room button is the reliable signal that the screen mounted.
 */
export async function goToOnlineLobby(page: Page): Promise<void> {
  await page.getByRole("button", { name: it["onlineLobby.title"] }).click();
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).waitFor();
}

export interface RoomSetup {
  playerCount: 2 | 3 | 4;
  gameMode: "free_for_all" | "teams";
}

/** Creates a room and returns its 6-character join code. */
export async function createRoom(page: Page, setup: RoomSetup): Promise<string> {
  if (setup.gameMode === "teams") {
    // The lobby names a mode in full or short as its width allows; either is the same chip.
    await page
      .getByRole("radio", { name: new RegExp(`^(${it["term.mode.teams"]}|${it["term.mode.teamsShort"]})$`) })
      .click();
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

/** Host-only: fills every empty seat with bots and starts immediately. */
export async function fillWithBotsAndStart(page: Page): Promise<void> {
  // react-native-web's Switch renders both a wrapping div and an inner
  // checkbox input under the same role/label.
  await page.getByRole("switch", { name: "Riempi i posti liberi con bot" }).first().click();
  await page.getByRole("button", { name: it["room.startGame"] }).click();
  await page.waitForURL(/\/game/);
}

export async function startRoom(page: Page): Promise<void> {
  await page.getByRole("button", { name: it["room.startGame"] }).click();
  await page.waitForURL(/\/game/);
}
