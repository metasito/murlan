// A chip whose word is cut to an ellipsis names nothing: every lobby's mode chips, and the format
// chips of the offline lobby and the host's room, and the turn clock's chips in the settings menu
// and an offline table's sheet, show their whole word, in each locale whose words are long, at both
// orientations of the smallest handset.

import { test, expect } from "./fixtures";
import type { Locator, Page } from "@playwright/test";
import { chipName, openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { en } from "../../locales/en.ts";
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

/**
 * Each chip's label, whether any text inside the chip is cut short of its own width, and whether
 * the chip, scrolled to, lies whole inside the window and every ancestor that clips it.
 */
async function chipFit(page: Page, words: string[]) {
  const found: { word: string; textWidth: number; cut: boolean; outside: string | null }[] = [];
  for (const word of words) {
    const chip = page.getByRole("radio", { name: chipName(word) });
    await chip.waitFor();
    found.push({
      word,
      ...(await chip.evaluate((el) => {
        const texts = [...el.querySelectorAll("div")].filter((d) => d.childElementCount === 0 && d.textContent);
        const clipping: HTMLElement[] = [];
        for (let a = el.parentElement; a; a = a.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(a);
          if (overflowX !== "visible" || overflowY !== "visible") clipping.push(a);
        }
        // scrollIntoView also scrolls an overflow-hidden box, which no player can: put every such
        // axis back where a player sees it, and measure across before scrolling, down after.
        const unscrollable = () =>
          clipping.flatMap((a) => {
            const { overflowX, overflowY } = getComputedStyle(a);
            return [
              ...(/hidden|clip/.test(overflowX) ? [{ a, axis: "scrollLeft" as const }] : []),
              ...(/hidden|clip/.test(overflowY) ? [{ a, axis: "scrollTop" as const }] : []),
            ];
          });
        for (const { a, axis } of unscrollable()) a[axis] = 0;
        const boxes = () => [
          { name: "the window", left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
          ...clipping.map((a) => ({ name: "a clipping ancestor", ...a.getBoundingClientRect().toJSON() })),
        ];
        const across = el.getBoundingClientRect();
        const wide = boxes().find((b) => across.left < b.left - 1 || across.right > b.right + 1);
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        const down = el.getBoundingClientRect();
        const tall = boxes().find((b) => down.top < b.top - 1 || down.bottom > b.bottom + 1);
        const hiddenScrolled = unscrollable().some(({ a, axis }) => a[axis] > 0);
        return {
          textWidth: Math.max(0, ...texts.map((d) => d.scrollWidth)),
          cut: texts.some((d) => d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1),
          outside: wide ? `across ${wide.name}` : tall ? `down ${tall.name}` : hiddenScrolled ? "a box no player can scroll" : null,
        };
      })),
    });
  }
  return found;
}

/** Whether any text inside the control is cut short of its own width or height. */
function labelCut(target: Locator) {
  return target.evaluate((el) =>
    [...el.querySelectorAll("div")]
      .filter((d) => d.childElementCount === 0 && d.textContent)
      .some((d) => d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1)
  );
}

/** Whether the element, scrolled to nowhere, lies partly outside the window or a box that clips it. */
function outsideFirstView(target: Locator, across = false) {
  return target.evaluate((el, across) => {
    const r = el.getBoundingClientRect();
    const boxes = [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
    for (let a = el.parentElement; a; a = a.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(a);
      if (overflowX !== "visible" || overflowY !== "visible") boxes.push(a.getBoundingClientRect().toJSON());
    }
    return boxes.some((b) => r.left < b.left - 1 || r.right > b.right + 1 || (!across && (r.top < b.top - 1 || r.bottom > b.bottom + 1)));
  }, across);
}

async function expectWholeWords(page: Page, words: string[], where: string, orientations = Object.keys(ORIENTATIONS) as (keyof typeof ORIENTATIONS)[]) {
  for (const orientation of orientations) {
    await page.setViewportSize(ORIENTATIONS[orientation]);
    // Read until it settles: turning the window rebuilds the lobby, leaving a detached chip with no
    // size, and a slow runner has read a just-opened table's sheet chip past the window's edge.
    await expect(async () => {
      const chips = await chipFit(page, words);
      expect(chips, `${where} ${orientation}: every chip measured`).toHaveLength(words.length);
      for (const chip of chips) {
        expect(chip.textWidth, `${where} ${orientation}: "${chip.word}" has a label`).toBeGreaterThan(0);
        expect(chip.cut, `${where} ${orientation}: "${chip.word}" is cut short`).toBe(false);
        expect(chip.outside, `${where} ${orientation}: "${chip.word}" lies partly outside`).toBeNull();
      }
    }).toPass({ timeout: 10_000 });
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

test("the turn clock chips show their whole word inside the offline table's settings sheet and the settings menu, in en, it and sq", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(4 * 60_000);
  await seedSave(page, offlineSave({ seats: 4 }), { holdTurn: true });
  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    const clocks = [L["settings.turnClockStandard"], L["settings.turnClockRelaxed"], L["settings.turnClockOff"]];
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);

    await page.setViewportSize(ORIENTATIONS.portrait);
    await openApp(page, baseURL!);
    await page.getByRole("button", { name: L["home.settingsA11yLabel"], exact: true }).click();
    await expectWholeWords(page, clocks, `${name} settings menu`);

    // The table turns a portrait window away behind its rotate notice, so its sheet is read landscape.
    await page.setViewportSize(ORIENTATIONS.landscape);
    await page.goto(baseURL!);
    await page.getByRole("button", { name: L["home.resumeGame"] }).click();
    await page.locator('[data-testid="game-table"]').waitFor();
    await page.getByRole("button", { name: L["gameTable.settingsA11yLabel"] }).click();
    const sheet = page.locator('[data-testid="settings-sheet"]');
    await sheet.waitFor();
    await expectWholeWords(page, clocks, `${name} table sheet`, ["landscape"]);
    for (const word of clocks) {
      const chip = page.getByRole("radio", { name: chipName(word) });
      await chip.scrollIntoViewIfNeeded();
      const box = (await chip.boundingBox())!;
      const within = (await sheet.boundingBox())!;
      expect(
        box.x >= within.x - 1 && box.x + box.width <= within.x + within.width + 1 && box.y >= within.y - 1 && box.y + box.height <= within.y + within.height + 1,
        `${name} table sheet: "${word}" lies outside the sheet`
      ).toBe(true);
    }
  }
});

test("the vs-bot lobby's mode and format chips all lie in the first view, with no scroll, in en, it and sq", async ({ page, baseURL }) => {
  test.setTimeout(4 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("firstview"));
  const clips: string[] = [];

  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    const words = [
      L["term.mode.freeForAll"],
      L["term.mode.teams"],
      ...MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]),
    ];
    for (const [orientation, size] of PHONES.flatMap((p) => [
      ["landscape", { width: p.width, height: p.height }] as const,
      ["portrait", { width: p.height, height: p.width }] as const,
    ])) {
      await page.setViewportSize(size);
      await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
      await page.goto(baseURL!);
      await page.getByRole("button", { name: L["lobby.titleVsBot"], exact: true }).click();
      for (const word of words) await page.getByRole("radio", { name: chipName(word) }).waitFor();
      // Nothing is scrolled to. A 320 pt-high landscape window cannot hold the config, the player list and the start bar at
      // once (the lists scroll by design, with a visible bar), so there only the width is held.
      const short = orientation === "landscape" && size.height < 390;
      const where = `${name} ${size.width}x${size.height}`;
      const measure = async () => {
        const found: string[] = [];
        const check = async (target: Locator, label: string, across: boolean) => {
          if (await outsideFirstView(target, across)) found.push(`${where}: "${label}" is not whole in the first view`);
          if (await labelCut(target)) found.push(`${where}: "${label}" has a truncated label`);
        };
        for (const word of words) await check(page.getByRole("radio", { name: chipName(word) }), word, short);
        if (orientation === "landscape") {
          // The right column was narrowed to make room: its player rows' controls and the start button must still fit.
          const controls = page.locator('[data-testid="lobby-right-col"]').locator('[role="radio"], [role="button"], button, input');
          await controls.first().waitFor();
          for (let i = 0; i < (await controls.count()); i++) {
            const label = (await controls.nth(i).getAttribute("aria-label")) ?? `control ${i}`;
            await check(controls.nth(i), `right column ${label}`, short && label !== L["lobby.start"]);
          }
        }
        if (orientation === "portrait") {
          const lefts = await Promise.all(
            MATCH_LENGTHS.map(async (length) => (await page.getByRole("radio", { name: chipName(L[MATCH_LENGTH_TITLE[length]]) }).boundingBox())!.x)
          );
          if (Math.abs(lefts[2] - lefts[0]) >= 2) found.push(`${where}: the third format chip is not under the first`);
        }
        return found;
      };
      let found: string[] = [];
      await expect(async () => {
        found = await measure();
        expect(found).toEqual([]);
      })
        .toPass({ timeout: 10_000 })
        .catch(() => clips.push(...found));
    }
  }
  expect(clips, "every clip across the phones and locales").toEqual([]);
});
