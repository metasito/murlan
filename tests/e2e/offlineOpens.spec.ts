// tests/e2e/offlineOpens.spec.ts — a player who has been here once opens the game with no network and
// plays the bots. Which requests the worker answers is tests/server/serviceWorker.test.ts's.
import { test, expect } from "./fixtures";
import { openApp, startOfflineGame } from "./helpers/navigation";
import { E2E_SERVICE_WORKER_KEY } from "../../lib/storageKeys.ts";

test("after one visit, a reload with no network opens home and deals a round against bots", async ({ page, context, baseURL, consoleErrors }) => {
  await page.addInitScript((key) => window.localStorage.setItem(key, "1"), E2E_SERVICE_WORKER_KEY);
  await openApp(page, baseURL!);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const kept = await page.evaluate(async () => {
    const stores = await Promise.all((await caches.keys()).map((name) => caches.open(name)));
    const requests = await Promise.all(stores.map((store) => store.keys()));
    return requests.flat().map(({ url }) => new URL(url).pathname);
  });
  expect(kept).toContain("/");
  expect(kept.filter((path) => path !== "/" && !/\.(js|woff2|webp|webm|mp3|ttf)$/.test(path)), "kept besides the build's own files").toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await page.getByTestId("home-hero").waitFor();
  await startOfflineGame(page, { playerCount: 2, gameMode: "free_for_all" });
  await expect(page.getByTestId("game-table")).toBeVisible();
  expect(consoleErrors.entries).toEqual([]);
});
