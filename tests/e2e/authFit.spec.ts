// The account form on a landscape phone, in each language: the submit button holds its whole label
// on one line, each field's rule or refusal is whole, inside the card and can be scrolled to while it is typed in, and the name's
// field and the key keep their rows from one tab to the other.
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { laidOut } from "./helpers/menuPlaces";
import { openApp } from "./helpers/navigation";
import { PASSWORD_MIN } from "../../shared/passwordLength.ts";
import { USERNAME_MAX, USERNAME_MIN } from "../../shared/username.ts";
import { translate, type Locale, type TranslationKey, type TranslationParams } from "../../shared/i18n.ts";

const PHONES = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 750, height: 342 },
];
const ONE_LINE_BUTTON_MAX_H = 60;
const HALF_PT = 0.5;
/** A row gives this up where the words beside the key stand higher than it. */
const ROW_MOST = 12;

/** How far `el`'s words run outside its own box and outside `within`'s, in points. */
async function overflow(el: Locator, within: Locator): Promise<number> {
  const outer = (await within.boundingBox())!;
  const { own, words } = await el.evaluate((node) => {
    // Word by word: the space a line breaks at hangs out over its end and draws nothing.
    const rects: DOMRect[] = [];
    const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode())
      for (const { index, 0: word } of text.textContent!.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        rects.push(range.getBoundingClientRect());
      }
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const words = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    return { own: { left, right, top, bottom }, words };
  });
  const box = { left: outer.x, right: outer.x + outer.width, top: outer.y, bottom: outer.y + outer.height };
  return Math.max(
    ...[own, box].flatMap((b) => [b.left - words.left, words.right - b.right, b.top - words.top, words.bottom - b.bottom])
  );
}

async function submitFits(page: Page, label: string, where: string) {
  const button = page.getByRole("button", { name: label, exact: true }).last();
  await button.scrollIntoViewIfNeeded();
  const text = button.getByText(label, { exact: true });
  await expect(text, `${where} shows no label`).toBeVisible();
  expect((await button.boundingBox())!.height, `${where} is more than a line high`).toBeLessThan(ONE_LINE_BUTTON_MAX_H);
  expect(await overflow(text, button), `${where} loses part of its label`).toBeLessThanOrEqual(HALF_PT);
}

async function noteFits(page: Page, text: string, where: string) {
  // The input's spoken hint holds the same words, clipped to nothing.
  const note = page.getByText(text, { exact: true }).and(page.locator(":not([id])"));
  await note.scrollIntoViewIfNeeded();
  await expect(note, `${where} cannot be scrolled to`).toBeInViewport({ ratio: 1 });
  expect(await overflow(note, page.getByTestId("menu-content").last()), `${where} is cut`).toBeLessThanOrEqual(HALF_PT);
}

for (const locale of ["en", "it", "sq"] as const satisfies readonly Locale[]) {
  test.describe(locale, () => {
    test.use({ locale });

    test("the account form fits every landscape phone", async ({ page, baseURL, browserErrors }) => {
      const t = (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params);
      await page.setViewportSize(PHONES[0]!);
      await openApp(page, baseURL!);
      await page.goto(`${baseURL}/auth`);

      const onEach = async (check: (size: string) => Promise<void>) => {
        for (const phone of PHONES) {
          await page.setViewportSize(phone);
          await laidOut(page);
          await check(`${locale} ${phone.width}x${phone.height}`);
        }
      };

      const topOf = async (el: Locator) => Math.round((await el.boundingBox())!.y);
      const rowsOf = async (submit: string) => {
        await page.getByTestId("card-form").last().evaluate((el) => void (el.scrollTop = 0));
        return [await topOf(page.getByLabel(t("auth.usernameLabel"), { exact: true })), await topOf(page.getByRole("button", { name: submit, exact: true }).last())];
      };
      const rows: number[][] = [];
      const places: { x: number; y: number; width: number; height: number }[] = [];
      await onEach(async (size) => {
        await submitFits(page, t("auth.submitLogin"), `${size}: the sign-in button`);
        const portrait = (await page.getByTestId("portrait").last().boundingBox())!;
        places.push(portrait);
        const card = (await page.getByTestId("one-card").last().boundingBox())!;
        expect(card.y + card.height, `${size}: the card is cut`).toBeLessThanOrEqual(page.viewportSize()!.height);
        expect(portrait.y + portrait.height, `${size}: the figure stands out of its card`).toBeLessThanOrEqual(card.y + card.height + HALF_PT);
        rows.push(await rowsOf(t("auth.submitLogin")));
      });

      await page.getByRole("tab", { name: t("auth.tabRegister") }).click();
      await onEach(async (size) => {
        expect(await page.getByTestId("portrait").last().boundingBox(), `${size}: the portrait moved from one tab to the other`).toEqual(places.shift());
        const before = rows.shift()!;
        (await rowsOf(t("auth.submitRegister"))).forEach((y, i) => expect(Math.abs(y - before[i]!), `${size}: the ${i ? "key" : "name's field"} moved from one tab to the other`).toBeLessThanOrEqual(ROW_MOST));
        await page.getByLabel(t("auth.usernameLabel"), { exact: true }).focus();
        await noteFits(page, t("auth.usernameRuleShort", { min: USERNAME_MIN, max: USERNAME_MAX }), `${size}: the username rule`);
        await page.getByLabel(t("auth.passwordLabel"), { exact: true }).focus();
        await noteFits(page, t("auth.passwordRuleShort", { min: PASSWORD_MIN }), `${size}: the password rule`);
        await submitFits(page, t("auth.submitRegister"), `${size}: the sign-up button`);
      });

      await page.getByLabel(t("auth.usernameLabel"), { exact: true }).fill("a!");
      await page.getByLabel(t("auth.emailLabel"), { exact: true }).fill("nope");
      await page.getByLabel(t("auth.passwordLabel"), { exact: true }).fill("abc");
      await page.getByRole("button", { name: t("auth.submitRegister"), exact: true }).last().click();
      await expect(page.locator('input[aria-invalid="true"]')).toHaveCount(3);
      await onEach(async (size) => {
        await page.getByLabel(t("auth.usernameLabel"), { exact: true }).focus();
        await noteFits(page, t("server.USERNAME_TOO_SHORT", { min: USERNAME_MIN }), `${size}: the username refusal`);
        await page.getByLabel(t("auth.emailLabel"), { exact: true }).focus();
        await noteFits(page, t("server.EMAIL_INVALID"), `${size}: the email refusal`);
        await page.getByLabel(t("auth.passwordLabel"), { exact: true }).focus();
        await noteFits(page, t("server.PASSWORD_TOO_SHORT", { min: PASSWORD_MIN }), `${size}: the password refusal`);
        await submitFits(page, t("auth.submitRegister"), `${size}: the refused sign-up button`);
      });

      // A browser has no larger text of its own: fields as tall as it makes them are too tall for the card.
      await page.setViewportSize(PHONES[0]!);
      await page.addStyleTag({ content: '[data-testid="field-row"] { min-height: 90px !important; }' });
      await laidOut(page);
      const form = page.getByTestId("card-form").last();
      expect(await form.evaluate((el) => el.scrollHeight - el.clientHeight), `${locale}: the fields fit after all`).toBeGreaterThan(0);
      const card = (await page.getByTestId("one-card").last().boundingBox())!;
      for (const top of [0, 1000]) {
        await form.evaluate((el, to) => void (el.scrollTop = to), top);
        for (const seen of [page.getByRole("button", { name: t("auth.submitRegister"), exact: true }).last(), page.getByTestId("consent").last()]) {
          const { y, height } = (await seen.boundingBox())!;
          expect(y + height, `${locale}: ${seen} is out of the card`).toBeLessThanOrEqual(card.y + card.height);
        }
      }

      // The refused sign-up is the one console error this test provokes.
      expect(browserErrors.entries).toHaveLength(1);
      expect(browserErrors.entries[0]).toContain("400");
      browserErrors.entries.length = 0;
    });
  });
}
