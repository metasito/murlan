// tests/e2e/canvasKitWarm.spec.ts — home warms CanvasKit while it is idle, so the first deal does not start it (rule 51): its
// wasm is requested before any table opens, and a game started mid-warm-up still fetches it once.
import { test, expect } from "./fixtures";
import { openApp, startOfflineGame } from "./helpers/navigation";
import { TABLE } from "./helpers/selectors";
import { skiaOnSoftware } from "./helpers/tableTrace";

test.beforeEach(async ({ page }) => {
  await skiaOnSoftware(page);
});

const wasmRequests = (page: import("@playwright/test").Page) => {
  const urls: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("canvaskit.wasm") && urls.push(r.url())));
  return urls;
};

test("home fetches CanvasKit before any table opens", async ({ page, baseURL }) => {
  const urls = wasmRequests(page);
  await openApp(page, baseURL!);
  await expect(page.locator(TABLE), "home, not a table").toHaveCount(0);
  await expect.poll(() => urls.length, { timeout: 30_000 }).toBe(1);
});

test("a game started mid-warm-up fetches CanvasKit once", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const urls = wasmRequests(page);
  await openApp(page, baseURL!);
  await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all" });
  await page.locator(TABLE).waitFor({ timeout: 60_000 });
  await page.getByTestId("felt-skia").waitFor({ state: "attached", timeout: 60_000 });
  expect(urls).toHaveLength(1);
});
