// A player's menu: the report's reasons read as whole words, its dialog lies inside the window, and
// a step's Cancel sits level with its other button, in en, it and sq.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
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
      if (el.childElementCount || !el.textContent) continue;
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
  await page.route(/\/api\/friends(\?|$)/, (route) => route.fulfill({ json: [FRIEND] }));
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("report"));
  const found: string[] = [];
  for (const [locale, L] of Object.entries({ en, it, sq })) {
    const named = (key: keyof typeof en) => L[key].replace("{{username}}", FRIEND.username);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale] as const);
    for (const [step, open, go] of [
      ["report", named("playerMenu.reportTitle"), named("playerMenu.reportSendA11yLabel")],
      ["block", named("playerMenu.blockA11yLabel"), named("playerMenu.blockConfirmA11yLabel")],
    ] as const) {
      await page.goto(`${baseURL!}/friends`);
      await page.getByTestId("player-menu").click();
      await page.getByRole("button", { name: open, exact: true }).click();
      const act = page.getByRole("button", { name: go, exact: true });
      const cancel = page.getByRole("button", { name: L["common.cancel"], exact: true });
      for (const [width, height] of SIZES) {
        const where = `${locale} ${step} ${width}x${height}`;
        await page.setViewportSize({ width, height });
        await act.waitFor();
        const [a, c] = [(await act.boundingBox())!, (await cancel.boundingBox())!];
        if (Math.abs(a.y + a.height / 2 - c.y - c.height / 2) > 1) found.push(`${where}: Cancel is off its row`);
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
    }
  }
  expect(found).toEqual([]);
});
