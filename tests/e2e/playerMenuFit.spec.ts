// A player's menu: the report's reasons read as whole words, its dialog lies inside the window, and
// a step's Cancel sits level with its other button, in en, it and sq.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { resized } from "./helpers/resized";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

const FRIEND = { id: "f0", username: "Miku", lastSeen: null };
const SIZES = [[568, 320], [667, 375], [844, 390], [390, 844], [320, 568], [1440, 900]] as const;

/** Every place a word inside `selector` is split over two lines, and every text cut short. */
const brokenWords = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll(selector)) {
      if (el.childElementCount || !el.textContent || el.closest('[data-testid="notification-banner"]')) continue;
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) found.push(`${el.textContent} is cut`);
      const text = el.firstChild as Text;
      const top = (i: number) => {
        const range = document.createRange();
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        return range.getBoundingClientRect().top;
      };
      for (let i = 1; i < text.data.length; i++)
        if (/\S/.test(text.data[i]!) && /[^\s-]/.test(text.data[i - 1]!) && top(i) > top(i - 1) + 1) found.push(`${text.data.slice(0, i)}/${text.data.slice(i)}`);
    }
    return found;
  }, selector);

test("the report's reasons are whole words in a dialog inside the window, and Cancel sits level", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/\/api\/friends(\?|$)/, (route) => route.fulfill({ json: [FRIEND] }));
  await page.route(/\/api\/friends\/[^/]+\/record/, (route) => route.fulfill({ json: { won: 0, lost: 0 } }));
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("report"));
  const found: string[] = [];
  for (const [locale, L] of Object.entries({ en, it, sq })) {
    const named = (key: keyof typeof en) => L[key].replace("{{username}}", FRIEND.username);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale] as const);
    await page.goto(`${baseURL!}/friends`);
    for (const [step, open, go] of [
      ["report", named("playerMenu.reportTitle"), named("playerMenu.reportSendA11yLabel")],
      ["block", named("playerMenu.blockA11yLabel"), named("playerMenu.blockConfirmA11yLabel")],
    ] as const) {
      await page.getByTestId("friend-row").click();
      await page.getByTestId("player-menu").click();
      await resized(page, 568, 320);
      const menu = page.getByRole("dialog").getByRole("button");
      for (const button of await menu.all()) {
        if ((await button.getAttribute("aria-label")) === L["common.close"]) continue;
        const box = (await button.boundingBox())!;
        if (box.y < 0 || box.y + box.height > 320) found.push(`${locale} menu 568x320: a button runs from ${Math.round(box.y)} to ${Math.round(box.y + box.height)}`);
      }
      await page.getByRole("button", { name: open, exact: true }).click();
      const act = page.getByRole("button", { name: go, exact: true });
      const cancel = page.getByRole("button", { name: L["common.cancel"], exact: true });
      for (const [width, height] of SIZES) {
        const where = `${locale} ${step} ${width}x${height}`;
        await resized(page, width, height);
        const [a, c] = [(await act.boundingBox())!, (await cancel.boundingBox())!];
        if (Math.abs(a.y + a.height / 2 - c.y - c.height / 2) > 1) found.push(`${where}: Cancel is off its row`);
        if (Math.abs(a.height - c.height) > 1) found.push(`${where}: Cancel is ${Math.round(c.height)} high beside ${Math.round(a.height)}`);
        const title = (await page.getByRole("heading", { name: FRIEND.username }).last().boundingBox())!;
        if (title.y < 0 || a.y + a.height > height) found.push(`${where}: the dialog runs from ${Math.round(title.y)} to ${Math.round(a.y + a.height)}`);
        if (step === "block") continue;
        found.push(...(await brokenWords(page, '[role="radio"] div')).map((w) => `${where}: ${w}`));
        if (width > 320) found.push(...(await brokenWords(page, `[aria-label="${go}"] div`)).map((w) => `${where}: ${w}`));
        for (const chip of await page.getByRole("radio").all()) {
          const box = (await chip.boundingBox())!;
          if (box.height < TOUCH_TARGET_MIN) found.push(`${where}: a reason ${box.height} high`);
        }
      }
      await cancel.click();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  }
  expect(found).toEqual([]);
});

test("the rounds against a friend fit the window whole, whatever there is to show", async ({ page, baseURL, browserErrors }) => {
  test.setTimeout(2 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const friend = { ...FRIEND, username: "Wwwwwwwwwwwwwwwwwwww" };
  let answer: { status?: number; json: unknown } = { json: {} };
  await page.route(/\/api\/friends(\?|$)/, (route) => route.fulfill({ json: [friend] }));
  await page.route(/\/api\/friends\/f0\/record$/, (route) => route.fulfill(answer));
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("record"));
  const found: string[] = [];
  for (const [locale, L] of Object.entries({ en, it, sq })) {
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale] as const);
    for (const [state, reply, shows] of [
      ["score", { json: { won: 100, lost: 88 } }, L["friendRecord.note"].replace("{{mode2v2}}", L["quickmatch.mode2v2Label"])],
      ["empty", { json: { won: 0, lost: 0 } }, L["friendRecord.emptyTitle"]],
      ["error", { status: 500, json: {} }, L["friendRecord.errorTitle"]],
    ] as const) {
      answer = reply;
      await page.goto(`${baseURL!}/friends`);
      const row = page.getByTestId("friend-row");
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
      await row.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText(shows).waitFor();
      const close = dialog.getByRole("button", { name: L["common.close"], exact: true });
      for (const [width, height] of SIZES) {
        const where = `${locale} ${state} ${width}x${height}`;
        await resized(page, width, height);
        const title = (await dialog.getByRole("heading").boundingBox())!;
        const last = (await close.boundingBox())!;
        if (title.y < 0 || last.y + last.height > height) found.push(`${where}: the dialog runs from ${Math.round(title.y)} to ${Math.round(last.y + last.height)}`);
        const words = await brokenWords(page, '[role="dialog"] div[dir="auto"]');
        // A name this long is cut on purpose; nothing else may be.
        found.push(...words.filter((w) => !w.includes("Wwww")).map((w) => `${where}: ${w}`));
      }
    }
  }
  // The browser's own line for each answer refused above.
  expect(browserErrors.entries.filter((entry) => !entry.includes("500"))).toEqual([]);
  browserErrors.entries.length = 0;
  expect(found).toEqual([]);
});
