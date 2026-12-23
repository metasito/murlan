// A chip whose word is cut to an ellipsis names nothing: every lobby's mode chips, and the format
// chips of the offline lobby and the host's room, and the turn clock's chips in the settings menu
// and an offline table's sheet, show their whole word, in each locale whose words are long, at both
// orientations of the smallest handset.

import { test, expect } from "./fixtures";
import type { Locator, Page } from "@playwright/test";
import { chipName, openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { resized } from "./helpers/resized";
import { settled } from "./helpers/settle";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { CARD_BACK_IDS, TABLE_FELT_IDS, cardBackNameKey, tableFeltNameKey } from "../../lib/cosmetics.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { MATCH_LENGTHS } from "../../lib/game/gameEngine.ts";
import { MATCH_LENGTH_TITLE } from "../../lib/matchLengthLabel.ts";

test.use({ reducedMotion: "reduce" });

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

/**
 * Whether the element, where it now is, lies partly outside the window or a box that clips it, or
 * was only brought in by scrolling a box no player can: focus moves an overflow-hidden one too.
 */
function outsideFirstView(target: Locator, across = false) {
  return target.evaluate((el, across) => {
    const r = el.getBoundingClientRect();
    const boxes = [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
    for (let a = el.parentElement; a; a = a.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(a);
      if (/hidden|clip/.test(overflowY) && a.scrollTop > 0) return true;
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
    let opened = "";
    for (const [orientation, size] of [
      ...PHONES.map((p) => ["landscape", { width: p.width, height: p.height }] as const),
      ...PHONES.map((p) => ["portrait", { width: p.height, height: p.width }] as const),
    ]) {
      await page.setViewportSize(size);
      if (opened !== orientation) {
        opened = orientation;
        await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
        await page.goto(baseURL!);
        await page.getByRole("button", { name: L["lobby.titleVsBot"], exact: true }).click();
      }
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

const DESKTOP = { width: 1440, height: 900 };

/** Its width in the menu's own points, which a wide window draws larger (`windowZoom`), and how far its middle is from the window's. */
async function placed(target: Locator) {
  const box = (await target.boundingBox())!;
  const width = await target.evaluate((el) => (el as HTMLElement).offsetWidth);
  return { width, offCentre: Math.abs(box.x + box.width / 2 - DESKTOP.width / 2) };
}

test("quick match and the room keep to one centred column on a desktop window, and the host's format chips are even", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("desk"));
  await page.setViewportSize(DESKTOP);
  await page.goto(`${baseURL!}/quickmatch`);
  const check = async (name: string, body: Locator) => {
    await body.waitFor();
    const { width, offCentre } = await placed(body);
    expect(width, `${name} is wider than its cap`).toBeLessThanOrEqual(960);
    expect(width, `${name} is narrower than a two-column body`).toBeGreaterThan(800);
    expect(offCentre, `${name} is off centre`).toBeLessThanOrEqual(1);
  };
  await check("quick match", page.getByTestId("quickmatch-modes"));

  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const chips = MATCH_LENGTHS.map((length) => page.getByRole("radio", { name: chipName(it[MATCH_LENGTH_TITLE[length]]) }));
  await chips[0]!.waitFor();
  await check("the room", page.getByTestId("room-body"));

  for (const size of [DESKTOP, { width: 667, height: 375 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await expect(async () => {
      const boxes = await Promise.all(chips.map(async (chip) => (await chip.boundingBox())!));
      const rows = new Map<number, number[]>();
      for (const box of boxes) rows.set(Math.round(box.y), [...(rows.get(Math.round(box.y)) ?? []), box.width]);
      const right = Math.max(...boxes.map((b) => b.x + b.width));
      for (const [y, widths] of rows) {
        expect(Math.max(...widths) - Math.min(...widths), `${size.width}: the chips at ${y} differ in width`).toBeLessThanOrEqual(1);
        const row = boxes.filter((b) => Math.round(b.y) === y);
        expect(right - Math.max(...row.map((b) => b.x + b.width)), `${size.width}: the row at ${y} ends short of the others`).toBeLessThanOrEqual(1);
      }
      expect(rows.size, `${size.width}: rows of chips`).toBe(size.width === 390 ? 2 : 1);
    }).toPass({ timeout: 10_000 });
  }
});

test("the seat-elsewhere dialog shows its three buttons whole, in en, it and sq", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const create = /^42(\d+)\["room:create"/.exec(String(message));
      if (!create) return server.send(message);
      ws.send('42["room:error",{"code":"SEATED_ELSEWHERE","params":{"roomId":"R1","roomCode":"ABC234"},"message":"seated"}]');
      ws.send(`43${create[1]}[{"ok":false,"code":"SEATED_ELSEWHERE"}]`);
    });
  });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("elsewhere"));
  const found: string[] = [];
  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(`${baseURL!}/(online)`);
    await page.getByRole("button", { name: L["onlineLobby.createRoom"] }).click();
    await page.getByTestId("confirm-alternative").waitFor();
    for (const size of [{ width: 568, height: 320 }, { width: 667, height: 375 }, { width: 844, height: 390 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      const shown = [
        page.getByRole("heading", { name: L["onlineGame.seatElsewhereTitle"] }),
        ...["confirm-accept", "confirm-cancel", "confirm-alternative"].map((id) => page.getByTestId(id)),
      ];
      for (const [i, target] of shown.entries()) {
        const where = `${name} ${size.width}x${size.height} ${["title", "return", "cancel", "leave"][i]}`;
        if (await outsideFirstView(target)) found.push(`${where} is outside the window`);
        if (await labelCut(target)) found.push(`${where} is cut short`);
      }
    }
  }
  expect(found).toEqual([]);
});

test("the landscape host sees every match length without scrolling, whatever kind of room, in en, it and sq", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.clock.install();
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("length"));
  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const room = page.url();
  const found: string[] = [];
  // The shortest phone has room for the choice's head alone, running into the fade.
  const read = async (L: Catalogue, where: string) => {
    for (const [width, height] of [[667, 375], [844, 390], [568, 320]] as const) {
      await resized(page, width, height);
      await page.getByTestId("room-body").waitFor();
      const chips = MATCH_LENGTHS.map((length) => page.getByRole("radio", { name: chipName(L[MATCH_LENGTH_TITLE[length]]) }));
      const fade = page.getByTestId("room-seats-more-below");
      if (width === 667) await settled(page, 3_000, '[data-testid="room-body"]');
      if (height === 320) await expect(fade, `${where} ${width}: no fade over what is below`).toBeVisible();
      const veil = (await fade.count()) ? (await fade.boundingBox())!.y : height;
      for (const [i, chip] of chips.entries()) {
        const at = `${where} ${width}x${height}: ${MATCH_LENGTHS[i]}`;
        if (await labelCut(chip)) found.push(`${at} is cut short`);
        const box = (await chip.boundingBox())!;
        const shown = Math.min(box.y + box.height, veil) - box.y;
        if (height === 320 ? shown <= 0 : (await outsideFirstView(chip)) || shown < box.height - 1) found.push(`${at} shows ${Math.round(shown)} of ${Math.round(box.height)}`);
      }
    }
  };
  for (const [name, L] of Object.entries({ en, it, sq }) as [string, Catalogue][]) {
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(room);
    const matchmaking = page.getByRole("switch", { name: L["room.fillWithMatchmakingA11yLabel"] });
    await matchmaking.waitFor();
    if (await matchmaking.isChecked()) await matchmaking.click();
    await read(L, `${name} private`);
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.clock.fastForward("01:00");
    await page.getByRole("switch", { name: L["room.fillWithBotsA11yLabel"] }).click();
    await matchmaking.click();
    await read(L, `${name} public with bots`);
  }
  expect(found).toEqual([]);
});

test("a room whose column goes on past its fold fades into it, and the fade goes at the end", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("fade"));
  await page.evaluate((key) => window.localStorage.setItem(key, "sq"), LOCALE_KEY);
  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: sq["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const fade = page.getByTestId("room-more-below");
  const last = page.getByRole("switch", { name: sq["room.fillWithMatchmakingA11yLabel"] });
  await last.waitFor();
  // Asked again until it lands: a turn swaps the column, and the one found can be gone before it is scrolled.
  const scrollTo = (end: "top" | "foot") =>
    expect(() =>
      last.evaluate((el, end) => {
        let scroller = el.parentElement;
        while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        scroller!.scrollTop = end === "top" ? 0 : scroller!.scrollHeight;
      }, end)
    ).toPass();
  for (const size of [{ width: 667, height: 375 }, { width: 1000, height: 360 }, { width: 390, height: 600 }]) {
    await page.setViewportSize(size);
    await scrollTo("top");
    await expect(fade, `${size.width}x${size.height}: content cut at the fold with no fade`).toBeVisible();
    await scrollTo("foot");
    await expect(fade, `${size.width}x${size.height}: the fade covers the end`).toHaveCount(0);
  }
  await page.setViewportSize(DESKTOP);
  await expect(fade, "nothing is below the fold on a desktop window").toHaveCount(0);
});

test("the keyboard reaches every online friend in the room, each row whole, at every size", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  const friends = Array.from({ length: 8 }, (_, i) => ({ id: `f${i}`, username: `Miku${i}`, lastSeen: null }));
  await page.route(/\/api\/friends(\?|$)/, (route) => route.fulfill({ json: friends }));
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) =>
      ws.send(
        String(message).startsWith('42["friend:online_list"')
          ? `42${JSON.stringify(["friend:online_list", { onlineIds: friends.map((f) => f.id) }])}`
          : message
      )
    );
  });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("invites"));
  await page.evaluate((key) => window.localStorage.setItem(key, "sq"), LOCALE_KEY);
  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: sq["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const row = (username: string) =>
    page.getByRole("button", { name: sq["room.inviteA11yLabel"].replace("{{username}}", username), exact: true });
  const found: string[] = [];
  for (const { width, height } of [ORIENTATIONS.landscape, { width: 667, height: 375 }, { width: 844, height: 390 }, { width: 390, height: 844 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize({ width, height });
    // A turn rebuilds the room: a row focused before it lands is gone with the old column.
    await expect(page.getByTestId("room-body")).toHaveCount(width > height ? 1 : 0);
    await row(friends[0]!.username).focus();
    for (const { username } of friends) {
      const where = `${width}x${height}: ${username}`;
      if ((await row(username).count()) === 0) {
        found.push(`${where} is not offered`);
        continue;
      }
      await expect.soft(row(username), `${where} is not the next tab stop`).toBeFocused();
      if (await outsideFirstView(row(username))) found.push(`${where} is cut or off screen`);
      const box = (await row(username).boundingBox())!;
      if (box.height < TOUCH_TARGET_MIN) found.push(`${where} is ${box.height} high`);
      await page.keyboard.press("Tab");
    }
    if (width > height) {
      const seats = page.getByTestId("room-seat-0");
      await seats.evaluate((el) => {
        let scroller = el.parentElement;
        while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        if (scroller) scroller.scrollTop = 0;
      });
      await expect.soft(page.getByTestId("room-seats-more-below"), `${width}x${height}: the cue that more is below`).toHaveCount(height < 700 ? 1 : 0);
    }
  }
  expect(found).toEqual([]);
});

test("the offline lobby's format chips stand level and equal on a phone on its side, in en, it and sq", async ({ page, baseURL }) => {
  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.setViewportSize({ width: 667, height: 375 });
    await openApp(page, baseURL!);
    await page.getByRole("button", { name: L["lobby.titleVsBot"], exact: true }).click();
    const formats = MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]);
    await expect(async () => {
      const boxes = await Promise.all(formats.map((word) => page.getByRole("radio", { name: chipName(word) }).boundingBox()));
      expect(new Set(boxes.map((b) => Math.round(b!.y))).size, `${name}: one row`).toBe(1);
      expect(Math.max(...boxes.map((b) => b!.width)) - Math.min(...boxes.map((b) => b!.width)), `${name}: equal shares`).toBeLessThan(1);
      for (const chip of await chipFit(page, formats)) expect(chip.cut, `${name}: "${chip.word}" is cut short`).toBe(false);
    }).toPass({ timeout: 10_000 });
  }
});

test("every card back and felt shows its whole name on a phone, in en, it and sq", async ({ page, baseURL }) => {
  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.setViewportSize({ width: 375, height: 667 });
    await openApp(page, baseURL!);
    await page.locator('[data-testid="home-account-profile"] >> visible=true').first().click();
    const words = [...CARD_BACK_IDS.map((id) => L[cardBackNameKey(id)]), ...TABLE_FELT_IDS.map((id) => L[tableFeltNameKey(id)])];
    await expect(async () => {
      for (const word of words) {
        // To the fraction of a pixel: `scrollWidth` rounds, and a word half a pixel too wide is already drawn cut.
        const spare = await page.getByRole("radio", { name: word, exact: true }).getByText(word, { exact: true }).evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          return el.getBoundingClientRect().width - words.getBoundingClientRect().width;
        });
        expect(spare, `${name}: "${word}" is cut short`).toBeGreaterThanOrEqual(0);
      }
    }).toPass({ timeout: 10_000 });
  }
});
