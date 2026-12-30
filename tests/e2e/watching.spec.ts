// Somebody watching a match: everybody at the table as a figure with a count, no hand drawn, and each person's seat opens their menu.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { codeField, createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { it as copy } from "../../locales/it.ts";

const SIZES = [[568, 320], [844, 390], [1440, 900]] as const;

test("a watcher sees four players and no hand, and can open a player's menu", async ({ browser, page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  const context = await browser.newContext();
  const watcher = await context.newPage();
  const host = uniqueUsername("wh");
  await Promise.all([[page, host], [watcher, uniqueUsername("ww")]].map(async ([p, name]) => {
    await openApp(p as typeof page, baseURL!);
    await registerNewAccount(p as typeof page, name as string);
    await goToOnlineLobby(p as typeof page);
  }));
  const code = await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
  await fillWithBotsAndStart(page);

  await codeField(watcher).fill(code);
  await watcher.getByRole("button", { name: copy["onlineLobby.watch"] }).last().click();
  await watcher.waitForURL(/\/game/);
  await expect(watcher.getByTestId("watching")).toBeVisible();
  await expect(watcher.getByTestId("hand-slot")).toHaveCount(0);

  for (const [width, height] of SIZES) {
    await watcher.setViewportSize({ width, height });
    for (const seat of ["watched-seat", "side-seat-left", "top-seat", "side-seat-right"]) {
      // Polled: the app lays out again after the resize returns, so a first read can be the last size's places.
      await expect.poll(async () => {
        const disc = (await watcher.getByTestId(seat).getByTestId("seat-disc").boundingBox())!;
        return disc.x >= 0 && disc.y + disc.height <= height && disc.x + disc.width <= width;
      }, { message: `${width}x${height}: ${seat} is on the glass` }).toBe(true);
    }
  }

  await watcher.getByTestId("seat-key-bottom").click();
  await expect(watcher.getByTestId("player-menu").or(watcher.getByRole("dialog"))).toBeVisible();
  await context.close();
});
