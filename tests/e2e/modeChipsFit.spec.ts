// A chip whose word is cut to an ellipsis names nothing: every lobby's mode chips, and the format
// chips of the offline lobby and the host's room, show their whole word, in each locale whose
// words are long, at both orientations of the smallest handset.

import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { chipName, openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { MATCH_LENGTHS } from "../../lib/game/gameEngine.ts";
import { MATCH_LENGTH_TITLE } from "../../lib/matchLengthLabel.ts";

const SMALLEST = PHONES.reduce((a, b) => (a.width * a.height <= b.width * b.height ? a : b));
const ORIENTATIONS = {
  landscape: { width: SMALLEST.width, height: SMALLEST.height },
  portrait: { width: SMALLEST.height, height: SMALLEST.width },
};
const LOCALES = { it, sq };

type Catalogue = typeof it;

/** Each chip's label, and whether any text inside the chip is cut short of its own width. */
async function chipFit(page: Page, words: string[]) {
  const found: { word: string; textWidth: number; cut: boolean }[] = [];
  for (const word of words) {
    const chip = page.getByRole("radio", { name: chipName(word) });
    await chip.waitFor();
    found.push({
      word,
      ...(await chip.evaluate((el) => {
        const texts = [...el.querySelectorAll("div")].filter((d) => d.childElementCount === 0 && d.textContent);
        return {
          textWidth: Math.max(0, ...texts.map((d) => d.scrollWidth)),
          cut: texts.some((d) => d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1),
        };
      })),
    });
  }
  return found;
}

async function expectWholeWords(page: Page, words: string[], where: string) {
  for (const orientation of Object.keys(ORIENTATIONS) as (keyof typeof ORIENTATIONS)[]) {
    await page.setViewportSize(ORIENTATIONS[orientation]);
    // Turning the window rebuilds the lobby, so a chip read mid-turn is a detached one with no size.
    await expect.poll(async () => (await chipFit(page, words)).every((c) => c.textWidth > 0)).toBe(true);
    const chips = await chipFit(page, words);
    expect(chips, `${where} ${orientation}: every chip measured`).toHaveLength(words.length);
    for (const chip of chips) {
      expect(chip.textWidth, `${where} ${orientation}: "${chip.word}" has a label`).toBeGreaterThan(0);
      expect(chip.cut, `${where} ${orientation}: "${chip.word}" is cut short`).toBe(false);
    }
  }
}

test("every lobby's mode and format chips show their whole word, in it and sq, portrait and landscape", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(4 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("chips"));

  for (const [name, L] of Object.entries(LOCALES) as [string, Catalogue][]) {
    const modes = [L["term.mode.freeForAll"], L["term.mode.teams"]];
    const formats = MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]);

    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(baseURL!);
    await page.getByRole("button", { name: L["lobby.titleVsBot"], exact: true }).click();
    await expectWholeWords(page, modes, `${name} /lobby modes`);
    await expectWholeWords(page, formats, `${name} /lobby formats`);

    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.goto(baseURL!);
    await page.getByRole("button", { name: L["onlineLobby.title"] }).click();
    await expectWholeWords(page, modes, `${name} /(online)`);
  }

  // One room, read in each locale: its host is sent back to it from the online lobby until they leave.
  await page.setViewportSize(ORIENTATIONS.portrait);
  await page.getByRole("button", { name: sq["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const room = page.url();
  for (const [name, L] of Object.entries(LOCALES) as [string, Catalogue][]) {
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(room);
    await page.getByRole("heading", { name: L["room.formatLabel"] }).waitFor();
    await expectWholeWords(page, MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]), `${name} /(online)/room formats`);
  }
});
