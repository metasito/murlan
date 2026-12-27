// A chip whose word is cut to an ellipsis names nothing: every lobby's mode chips, and the format
// chips of the offline lobby and the host's room, and the turn clock's chips in the settings menu
// and an offline table's sheet, show their whole word, in each locale whose words are long, at both
// orientations of the smallest handset.

import { test, expect } from "./fixtures";
import type { Locator, Page } from "@playwright/test";
import { chipName, openApp, openWay, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { resized } from "./helpers/resized";
import { settled } from "./helpers/settle";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { CARD_BACK_IDS, TABLE_FELT_IDS, cardBackNameKey, tableFeltNameKey } from "../../lib/cosmetics.ts";
import { lineCutsOf } from "../../components/parts/trackCuts.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { MATCH_LENGTHS } from "../../lib/game/gameEngine.ts";
import { MATCH_LENGTH_TITLE, matchLengthOptions } from "../../lib/matchLengthLabel.ts";
import type { TFn } from "../../lib/i18n";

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

/**
 * Whether any text inside the control is cut short of its own width or height, and whether the control,
 * where it now is, lies partly outside the window or a box that clips it, or was only brought in by
 * scrolling a box no player can: focus moves an overflow-hidden one too.
 */
function measured(target: Locator) {
  return target.evaluate((el) => {
    const cut = [...el.querySelectorAll("div")]
      .filter((d) => d.childElementCount === 0 && d.textContent)
      .some((d) => d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1);
    const r = el.getBoundingClientRect();
    const boxes = [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
    for (let a = el.parentElement; a; a = a.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(a);
      if (/hidden|clip/.test(overflowY) && a.scrollTop > 0) return { cut, outside: true };
      if (overflowX !== "visible" || overflowY !== "visible") boxes.push(a.getBoundingClientRect().toJSON());
    }
    const outside = boxes.some((b) => r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1);
    return { cut, outside };
  });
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

test("the hub's tables show their whole word, in it and sq, portrait and landscape", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(4 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("chips"));

  for (const [name, L] of Object.entries(LOCALES) as [string, Catalogue][]) {
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(baseURL!);
    await openWay(page, L["onlineLobby.title"]);
    await expectWholeWords(page, TABLES.map((key) => L[key]), `${name} /(online)`);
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

test("the vs-bot lobby's mode and format chips all lie in the first view, with no scroll, in en, it and sq, and the format chips stand level", async ({ page, baseURL }) => {
  test.setTimeout(4 * 60_000);
  await openApp(page, baseURL!);
  const clips: string[] = [];

  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    const words = [
      L["quickmatch.mode4FreeLabel"],
      L["quickmatch.mode2v2Label"],
      ...MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]),
    ];
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(baseURL!);
    await openWay(page, L["lobby.titleVsBot"]);
    for (const size of [...PHONES, ...PHONES.map((p) => ({ width: p.height, height: p.width }))]) {
      await page.setViewportSize({ width: size.width, height: size.height });
      const where = `${name} ${size.width}x${size.height}`;
      const measure = async () => {
        const found: string[] = [];
        const check = async (target: Locator, label: string) => {
          const { cut, outside } = await measured(target);
          if (outside) found.push(`${where}: "${label}" is not whole in the first view`);
          if (cut) found.push(`${where}: "${label}" has a truncated label`);
        };
        for (const word of words) await check(page.getByRole("radio", { name: chipName(word) }), word);
        const bots = page.getByTestId("room-bot");
        for (let i = 0; i < (await bots.count()); i++) await check(bots.nth(i), `bot ${i + 1}`);
        await check(page.getByRole("button", { name: L["lobby.start"] }), L["lobby.start"]);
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
    await expectWholeWords(page, words, `${name} /lobby`);
    await page.setViewportSize({ width: 667, height: 375 });
    await expect(async () => {
      const formats = words.slice(-MATCH_LENGTHS.length);
      const boxes = await Promise.all(formats.map((word) => page.getByRole("radio", { name: chipName(word) }).boundingBox()));
      expect(new Set(boxes.map((b) => Math.round(b!.y))).size, `${name}: one row`).toBe(1);
      for (const chip of await chipFit(page, formats)) expect(chip.cut, `${name}: "${chip.word}" is cut short`).toBe(false);
    }).toPass({ timeout: 10_000 });
  }
  expect(clips, "every clip across the phones and locales").toEqual([]);
});

const TABLES = ["quickmatch.mode2Label", "quickmatch.modeTrioLabel", "quickmatch.mode4FreeLabel", "quickmatch.mode2v2Label"] as const;
const DESKTOP = { width: 1440, height: 900 };

test("quick match's tables and the room's places stand centred on a desktop window, and every table has a key as wide as the next", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("desk"));
  await page.setViewportSize(DESKTOP);
  const even = async (name: string, labels: (string | RegExp)[], most = (narrowest: number) => narrowest + 1) => {
    const keys = labels.map((label) => page.getByRole("radio", { name: label }).locator("visible=true"));
    await keys[0]!.waitFor();
    await expect(async () => {
      const widths = await Promise.all(keys.map(async (key) => (await key.boundingBox())!.width));
      expect(Math.max(...widths), `${name}: the keys differ in width`).toBeLessThanOrEqual(most(Math.min(...widths)));
    }).toPass({ timeout: 10_000 });
  };
  const tables = TABLES.map((key) => new RegExp(`^${it[key]}`));
  await page.goto(`${baseURL!}/quickmatch`);
  await even("quick match", tables);
  const [modes, find] = await Promise.all([page.getByTestId("quickmatch-modes"), page.getByRole("button", { name: new RegExp(`^${it["quickmatch.start"]}`) })].map(async (el) => (await el.boundingBox())!));
  expect(Math.abs((modes!.x + find!.x + find!.width) / 2 - DESKTOP.width / 2), "quick match is off centre").toBeLessThanOrEqual(1);

  await page.goto(`${baseURL!}/(online)`);
  await even("the hub", tables);
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  await page.getByTestId("room-seat-0").waitFor();
  await expect(async () => {
    const [first, last] = await Promise.all([0, 3].map(async (i) => (await page.getByTestId(`room-seat-${i}`).boundingBox())!));
    expect(Math.abs((first!.x + last!.x + last!.width) / 2 - DESKTOP.width / 2), "the room's places are off centre").toBeLessThanOrEqual(1);
  }).toPass({ timeout: 10_000 });
  const lengths = matchLengthOptions(4, ((key: keyof typeof it) => it[key]) as TFn);
  const apart = (labels: string[]) => {
    const { cuts } = lineCutsOf(labels.map((label) => ({ label })), 1, 0);
    const shares = cuts.slice(1).map((end, i) => end - cuts[i]!);
    return Math.max(...shares) / Math.min(...shares);
  };
  // Each name stands on one line, in a key at most as wide as its letters ask: on a small phone, a shorter name.
  const whole = apart(lengths.map(({ label }) => label));
  const brief = apart(lengths.map(({ label, short = label }) => short));
  for (const size of [DESKTOP, { width: 667, height: 375 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await even(`the room at ${size.width}`, MATCH_LENGTHS.map((length) => chipName(it[MATCH_LENGTH_TITLE[length]])), (narrowest) => narrowest * (size.width === 667 ? brief : whole) + 1);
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
        const { cut, outside } = await measured(target);
        if (outside) found.push(`${where} is outside the window`);
        if (cut) found.push(`${where} is cut short`);
      }
    }
  }
  expect(found).toEqual([]);
});

test("the landscape host sees every match length without scrolling, whatever kind of room, and whole words held upright, in en, it and sq", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.clock.install();
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("length"));
  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: it["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  const room = page.url();
  const found: string[] = [];
  const read = async (L: Catalogue, where: string) => {
    for (const [width, height] of [[667, 375], [844, 390], [568, 320]] as const) {
      await resized(page, width, height);
      await page.getByTestId("room-body").waitFor();
      const chips = MATCH_LENGTHS.map((length) => page.getByRole("radio", { name: chipName(L[MATCH_LENGTH_TITLE[length]]) }));
      if (width === 667) await settled(page, 3_000, '[data-testid="room-body"]');
      for (const [i, chip] of chips.entries()) {
        const at = `${where} ${width}x${height}: ${MATCH_LENGTHS[i]}`;
        const { cut, outside } = await measured(chip);
        if (cut) found.push(`${at} is cut short`);
        if (outside) found.push(`${at} is not whole on the screen`);
      }
    }
  };
  /** Who may take the empty places is asked behind one of them. */
  const openPlaces = async (L: Catalogue, open: boolean) => {
    await page.getByRole("button", { name: L["room.invite"], exact: true }).first().click();
    const matchmaking = page.getByRole("switch", { name: L["room.fillWithMatchmakingA11yLabel"] });
    await matchmaking.waitFor();
    if ((await matchmaking.isChecked()) !== open) await matchmaking.click();
    await expect(matchmaking).toBeChecked({ checked: open });
    await page.keyboard.press("Escape");
    await expect(matchmaking).toHaveCount(0);
  };
  for (const [name, L] of Object.entries({ en, it, sq }) as [string, Catalogue][]) {
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.goto(room);
    await page.getByRole("radiogroup", { name: L["lobby.formatLabel"] }).waitFor();
    await expectWholeWords(page, MATCH_LENGTHS.map((length) => L[MATCH_LENGTH_TITLE[length]]), `${name} /(online)/room formats`);
    await openPlaces(L, false);
    await read(L, `${name} private`);
    await page.setViewportSize(ORIENTATIONS.portrait);
    await page.clock.fastForward("01:00");
    await openPlaces(L, true);
    await page.getByRole("switch", { name: L["room.fillWithBotsA11yLabel"] }).click();
    await read(L, `${name} public with bots`);
  }
  expect(found).toEqual([]);
});

test("the room has nothing below a fold: every key it offers is whole on the screen", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.clock.install();
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("fade"));
  await page.evaluate((key) => window.localStorage.setItem(key, "sq"), LOCALE_KEY);
  await page.goto(`${baseURL!}/(online)`);
  await page.getByRole("button", { name: sq["onlineLobby.createRoom"] }).click();
  await page.waitForURL(/\/room/);
  await page.getByTestId("room-body").waitFor();
  await page.clock.fastForward("01:00");
  await page.getByRole("switch", { name: sq["room.fillWithBotsA11yLabel"] }).waitFor();
  for (const size of [{ width: 568, height: 320 }, { width: 667, height: 375 }, { width: 1000, height: 360 }, { width: 390, height: 600 }, DESKTOP]) {
    await resized(page, size.width, size.height);
    await settled(page, 3_000, '[data-testid="room-body"]');
    // The parked banner stands off the top edge with nothing to say.
    const keys = page.locator(':is(button, [role="button"], [role="radio"], [role="switch"]):not([data-testid="notification-banner"] *)').locator("visible=true");
    const cut: string[] = [];
    for (const key of await keys.all()) if ((await measured(key)).outside) cut.push((await key.getAttribute("aria-label")) ?? "unnamed");
    expect(await keys.count(), `${size.width}x${size.height}: the keys were found`).toBeGreaterThan(6);
    expect(cut, `${size.width}x${size.height}`).toEqual([]);
  }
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
  await page.getByRole("button", { name: sq["room.invite"], exact: true }).first().click();
  const row = (username: string) =>
    page.getByRole("button", { name: sq["room.inviteA11yLabel"].replace("{{username}}", username), exact: true });
  const found: string[] = [];
  for (const { width, height } of [ORIENTATIONS.landscape, { width: 667, height: 375 }, { width: 844, height: 390 }, { width: 390, height: 844 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize({ width, height });
    await row(friends[0]!.username).focus();
    for (const { username } of friends) {
      const where = `${width}x${height}: ${username}`;
      if ((await row(username).count()) === 0) {
        found.push(`${where} is not offered`);
        continue;
      }
      await expect.soft(row(username), `${where} is not the next tab stop`).toBeFocused();
      if ((await measured(row(username))).outside) found.push(`${where} is cut or off screen`);
      const box = (await row(username).boundingBox())!;
      if (box.height < TOUCH_TARGET_MIN) found.push(`${where} is ${box.height} high`);
      await page.keyboard.press("Tab");
    }
  }
  expect(found).toEqual([]);
});

test("every card back and felt shows its whole name on a phone, in en, it and sq", async ({ page, baseURL }) => {
  for (const [name, L] of Object.entries({ en, ...LOCALES }) as [string, Catalogue][]) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
    await page.setViewportSize({ width: 375, height: 667 });
    await openApp(page, baseURL!);
    await page.locator('[data-testid="home-account-profile"] >> visible=true').first().click();
    const backs = CARD_BACK_IDS.map((id) => L[cardBackNameKey(id)]);
    await expect(async () => {
      for (const word of [...backs, ...TABLE_FELT_IDS.map((id) => L[tableFeltNameKey(id)])]) {
        const choice = page.getByRole("radio", { name: word, exact: true });
        // A felt's name stands under it; a back's in large beside the card it is drawn on, once it is chosen.
        if (backs.includes(word)) await choice.click();
        // To the fraction of a pixel: `scrollWidth` rounds, and a word half a pixel too wide is already drawn cut.
        const spare = await (backs.includes(word) ? page.getByTestId("look-name").and(page.getByText(word, { exact: true })) : choice.getByText(word, { exact: true })).evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          return el.getBoundingClientRect().width - words.getBoundingClientRect().width;
        });
        expect(spare, `${name}: "${word}" is cut short`).toBeGreaterThanOrEqual(0);
      }
    }).toPass({ timeout: 10_000 });
  }
});
