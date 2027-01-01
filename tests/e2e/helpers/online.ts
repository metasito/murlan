// Navigation through the online multiplayer chrome: registering an account,
// creating/joining a room, and starting the server-authoritative game.

import type { Page } from "@playwright/test";
import { it } from "../../../locales/it.ts";
import { MATCH_LENGTH_START } from "../../../lib/matchLengthLabel.ts";
import { openWay } from "./navigation.ts";

/** The host's key, whatever length the room was set to: which word goes with which is `tests/native/matchLengthChoice.test.tsx`'s. */
const STARTS = new RegExp(`^(${[...new Set(Object.values(MATCH_LENGTH_START))].map((key) => it[key]).join("|")})$`);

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
  const table = setup.gameMode === "teams" ? it["quickmatch.mode2v2Label"] : `${setup.playerCount} giocatori`;
  await page.getByRole("radio", { name: table, exact: true }).click();
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);

  const code = page.getByTestId("room-code");
  await code.waitFor();
  return (await code.textContent())!.replace(/\s/g, "");
}

/** The field a room's code is typed into, on the hub itself. */
export const codeField = (page: Page) => page.getByRole("textbox", { name: it["onlineLobby.roomCodeA11yLabel"] }).locator("visible=true");

export async function joinRoom(page: Page, code: string): Promise<void> {
  await codeField(page).fill(code);
  await page.getByRole("button", { name: it["onlineLobby.enter"], exact: true }).click();
  await page.waitForURL(/\/room/);
}

/** Host-only: fills every empty seat with bots and starts immediately. */
export async function fillWithBotsAndStart(page: Page): Promise<void> {
  await page.getByRole("radio", { name: it["room.fill.bots"], exact: true }).click();
  await page.getByRole("button", { name: STARTS }).click();
  await page.waitForURL(/\/game/);
}

export async function startRoom(page: Page): Promise<void> {
  await page.getByRole("button", { name: STARTS }).click();
  await page.waitForURL(/\/game/);
}
