// tests/e2e/oneWayExchange.spec.ts — a one-way exchange is told on its slab over the cloth (#1833).
// The deal is rigged (helpers/oneWayDeal.ts): Ana wins holding nothing from 3 to 10, Luan loses and leads.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { installVirtualClock, step, stepUntil } from "./helpers/virtualClock";
import { resumeOnVirtualClock } from "./helpers/offlineSeed";
import { expectNoteFits, NEIGHBOUR_IDS, readPillFacts } from "./helpers/pillNote";
import { LOCALE_KEY } from "../../lib/storageKeys";
import { en } from "../../locales/en";
import { it } from "../../locales/it";
import { sq } from "../../locales/sq";
import { oneWaySave, rigTheDeal, ONE_WAY_NAMES } from "./helpers/oneWayDeal";

const NOTE = '[data-testid="exchange-pill-note"]';
const SLAB = '[data-testid="exchange-slab"]';

const text = (page: Page, selector: string) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, selector);
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

const LANGUAGES = [
  { locale: "it", strings: it },
  { locale: "en", strings: en },
  { locale: "sq", strings: sq },
] as const;
type Strings = Record<string, string>;
const say = (strings: Strings, key: string, vars: Record<string, string> = {}) =>
  Object.entries(vars).reduce((out, [k, v]) => out.replaceAll(`{{${k}}}`, v), strings[key]);

async function play(page: Page, baseURL: string, locale: string, strings: Strings) {
  await installVirtualClock(page, 1833);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
  await resumeOnVirtualClock(page, baseURL, oneWaySave(), async () => {
    // The deferred chunks preload at idle time (lib/chunk.ts), and whatever
    // they draw from crypto.getRandomValues on arrival would take the
    // rigged deal's draws with it. Let them land before the rig goes in:
    // past their two-second deadline on the stepped clock, then quiet.
    await step(page, 2_500);
    await page.waitForLoadState("networkidle");
    await rigTheDeal(page);
  }, undefined, strings["home.resumeGame"]);
  await stepUntil(page, () => page.locator(NOTE).isVisible(), "the receive resting on the pile", { chunkMs: 100 });
}

const PHONES = [{ width: 844, height: 390 }, { width: 667, height: 375 }];
const TABLET = { width: 1024, height: 768 };
// The tablet is where the slab is widest, so every language runs there; the
// phones have room to spare and run in Italian only.
const CASES = LANGUAGES.flatMap((language) =>
  (language.locale === "it" ? [...PHONES, TABLET] : [TABLET]).map((viewport) => ({ ...language, viewport }))
);

for (const { locale, strings, viewport } of CASES) {
  test(`${viewport.width}px in ${locale}: the receive, then the winner's nothing to give back, are said on the slab`, async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    await play(page, baseURL!, locale, strings);

    const receive = await text(page, NOTE);
    expect(receive).toBe(say(strings, "exchange.pileGivesYou", { from: ONE_WAY_NAMES[1], card: "2♣" }));
    expectNoteFits(await page.evaluate(readPillFacts, NEIGHBOUR_IDS), viewport, "the receive");
    const pile = await box(page, '[data-testid="exchange-flier-to-winner"]');
    const note = await box(page, NOTE);
    expect(note.y, "the note is under the card").toBeGreaterThanOrEqual(pile.y + pile.height);

    await stepUntil(page, async () => {
      const now = await text(page, NOTE);
      return now !== null && now !== receive;
    }, "the beat", { chunkMs: 100 });
    expect(await text(page, SLAB)).toContain(strings["exchange.chipOneWayYou"]);
    expect(await text(page, NOTE)).toBe(strings["exchange.pillNothing"]);
    expectNoteFits(await page.evaluate(readPillFacts, NEIGHBOUR_IDS), viewport, "the beat");

    await stepUntil(page, () => page.getByTestId("who-starts").isVisible(), "who starts", { chunkMs: 100 });
    await expect(page.getByTestId("who-starts")).toContainText(strings["gameShared.startReasonOneWaySubYou"]);
    await step(page);
  });
}
