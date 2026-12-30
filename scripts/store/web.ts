// The app's screens in a browser, each walked to the moment a store picture shows. By the ids of captions.json.
import { spawnSync } from "node:child_process";
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { encodeStoredSettings } from "../../lib/settingsEnvelope.ts";
import { ACTIVE_ROOM_KEY, AUTH_USER_KEY, OFFLINE_SAVE_KEY, SETTINGS_KEY, TUTORIAL_PROGRESS_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys.ts";
import { settled } from "../../tests/e2e/helpers/settle.ts";
import type { Size } from "./frame.ts";
import { BOMB, FRIENDS_TABLE, TABLE, TUTORIAL_STRAIGHT, type Scene } from "./scenes.ts";
import { offlineSaveOf, type StoreTable } from "./table.ts";

const SETTLE_CEILING_MS = 8_000;
const seen = { [TUTORIAL_SEEN_KEY]: "1" };

interface Alone {
  stored: () => Record<string, string>;
  walk: (page: Page) => Promise<void>;
}
interface SignedIn {
  stored: (table: StoreTable) => Promise<Record<string, string>>;
  walk: (page: Page, table: StoreTable) => Promise<void>;
}

/** The next card of the fan covers all of a card but its left edge. */
const raise = async (page: Page, cards: readonly string[]) => {
  for (const id of cards) {
    const card = page.getByTestId(`hand-card-${id}`);
    const { width, height } = (await card.boundingBox())!;
    await card.click({ position: { x: width * 0.12, y: height * 0.25 } });
  }
};
const still = (page: Page) => settled(page, SETTLE_CEILING_MS);
const openTableOf = async (page: Page) => {
  await page.getByTestId("home-hero").click();
  await page.getByTestId("game-table").waitFor();
  await still(page);
};
const offlineTable = (scene: Scene): Alone => ({
  stored: () => ({ ...seen, [OFFLINE_SAVE_KEY]: offlineSaveOf(scene) }),
  async walk(page) {
    await openTableOf(page);
    await raise(page, scene.raised);
  },
});

/** Signed out, with no server. */
export const ALONE: Record<string, Alone> = {
  "1-table": offlineTable(TABLE),
  "2-bots": offlineTable(BOMB),
  "4-formats": {
    stored: () => seen,
    async walk(page) {
      await page.getByTestId("home-hero").click();
      await page.getByTestId("room-options").waitFor();
    },
  },
  "5-tutorial": {
    stored: () => ({ [TUTORIAL_PROGRESS_KEY]: "straight" }),
    async walk(page) {
      await page.getByTestId("tutorial-marks").waitFor();
      await still(page);
      await raise(page, TUTORIAL_STRAIGHT);
    },
  },
};

/** Signed in as the viewer of table.ts, on its server. */
export const SIGNED_IN: Record<string, SignedIn> = {
  "3-friends": {
    stored: async (table) => ({ ...seen, [ACTIVE_ROOM_KEY]: await table.seat() }),
    async walk(page, table) {
      await openTableOf(page);
      // Watched from before the deal, which outlasts the start of it: until it is over the three plays are not shown.
      const exchange = page.getByTestId("exchange-announce");
      const exchanged = exchange.waitFor({ state: "attached" }).then(() => exchange.waitFor({ state: "detached" }));
      await Promise.all([table.deal(), exchanged]);
      await page.getByTestId("btn-passa-surface").waitFor();
      await still(page);
      await raise(page, FRIENDS_TABLE.raised);
      await still(page);
      await table.say();
    },
  },
  "6-ranking": {
    async stored(table) {
      await table.leave();
      return seen;
    },
    async walk(page) {
      await page.getByTestId("home-ranking").click();
      await page.getByTestId("ladder-podium").waitFor();
    },
  },
};

/** Builds the web app into dist-e2e/ if the tree has moved since the last build. */
export function buildWeb(root: string): void {
  const built = spawnSync(process.execPath, [path.join(root, "scripts/dev/e2e-server.mjs"), "--export"], { cwd: root, stdio: "inherit" });
  if (built.status !== 0) throw new Error("the web export failed");
}

/** A PNG of screen `name`, `dpr` pixels to each of the viewport's. `table` is for the screens of SIGNED_IN. */
export async function screenOf(browser: Browser, { url, name, locale, viewport, dpr, table }: { url: string; name: string; locale: string; viewport: Size; dpr: number; table?: StoreTable }): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: viewport.w, height: viewport.h }, deviceScaleFactor: dpr, locale, hasTouch: true, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    const entries: Record<string, string> = { [SETTINGS_KEY]: encodeStoredSettings({ soundVolume: 0, musicVolume: 0, offlineClock: "off" }) };
    let walk: () => Promise<void>;
    if (name in SIGNED_IN) {
      if (!table) throw new Error(`${name} needs a server`);
      Object.assign(entries, await SIGNED_IN[name].stored(table), { [AUTH_USER_KEY]: JSON.stringify(table.viewer) });
      await context.addCookies([{ ...table.session(), url }]);
      walk = () => SIGNED_IN[name].walk(page, table);
    } else {
      // Signed out, as the server says it; left unanswered, every screen says the server is down.
      await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401, json: {} }));
      Object.assign(entries, ALONE[name].stored());
      walk = () => ALONE[name].walk(page);
    }
    await page.addInitScript((all) => { for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value); }, entries);
    await page.goto(url);
    await walk();
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await still(page);
    return await page.screenshot();
  } finally {
    await context.close();
  }
}
