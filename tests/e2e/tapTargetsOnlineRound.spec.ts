// tapTargets.spec.ts's sweep, after an online hand: minutes of bot play on their own, so in a
// file of their own the shard split can place them apart from the rest.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { settled } from "./helpers/settle";
import { sweepSizes, UNDERSIZED_BY_DESIGN } from "./helpers/tapTargets";

// One size: an online match played out is minutes of bot play, and the board on
// the felt and the replay only exist after one.
test("no control is undersized after an online hand — phone landscape", async ({ page, baseURL }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 844, height: 390 });

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("tapover"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await page.getByRole("radio", { name: "Smazzata singola" }).first().click();
  await fillWithBotsAndStart(page);
  await driveGameToCompletion(page, {
    isFinished: (p) => p.getByTestId("btn-home").isVisible(),
  });
  await settled(page, 2500);
  await sweepSizes(page, "match over", UNDERSIZED_BY_DESIGN);

  await page.goto(`${baseURL!}/profile`);
  const replayRow = page.getByRole("button", { name: /^Guarda:/ }).first();
  await expect(replayRow).toBeVisible({ timeout: 15_000 });
  await settled(page, 2500);
  await sweepSizes(page, "profile, after a round");

  await replayRow.click();
  await page.waitForURL(/replay/, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Riproduci" })).toBeVisible();
  await settled(page, 2500);
  const dock = await page.getByTestId("dock").boundingBox();
  expect(dock, "the replay transport is drawn").not.toBeNull();
  for (const seat of ["top-seat", "side-seat-left", "side-seat-right"]) {
    const box = await page.getByTestId(seat).boundingBox();
    if (!box) continue;
    const apart = dock!.y >= box.y + box.height || dock!.y + dock!.height <= box.y || dock!.x >= box.x + box.width || dock!.x + dock!.width <= box.x;
    expect(apart, `the replay transport overlaps ${seat}`).toBe(true);
  }
  await sweepSizes(page, "replay", UNDERSIZED_BY_DESIGN);
});
