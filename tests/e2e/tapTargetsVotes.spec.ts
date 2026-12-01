// tapTargets.spec.ts's sweep, over the two votes the online table offers as pill notices: each
// is measured while it can still be pressed, since a sweep skips a disabled control.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { settled } from "./helpers/settle";
import { sweepSizes, UNDERSIZED_BY_DESIGN } from "./helpers/tapTargets";
import { it as copy } from "../../locales/it";

const PHONE = { width: 844, height: 390 };
const SMALL_PHONE = { width: 667, height: 375 };

test("the next-round vote is a full touch target, on screen under the round's headline — phone landscape, 844 and 667", async ({ page, baseURL }) => {
  test.setTimeout(6 * 60_000);
  await page.setViewportSize(PHONE);

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("tapnext"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await fillWithBotsAndStart(page);
  const vote = page.getByRole("button", { name: copy["roundOverOverlay.nextRoundA11yLabel"], exact: true });
  await driveGameToCompletion(page, { isFinished: () => vote.isVisible() });
  await settled(page, 2500);
  await sweepSizes(page, "next-round vote", UNDERSIZED_BY_DESIGN, [
    copy["roundOverOverlay.nextRoundA11yLabel"],
    copy["reactionLayer.triggerA11yLabel"],
  ]);

  await page.setViewportSize(SMALL_PHONE);
  await settled(page, 2500);
  await expect(page.getByTestId("notice-roundResult"), "the headline stands over the vote").toBeVisible();
  const box = await vote.boundingBox();
  if (!box) throw new Error("the vote is not laid out");
  expect(box.y + box.height, "the vote is on screen").toBeLessThanOrEqual(SMALL_PHONE.height);
  expect(box.x + box.width).toBeLessThanOrEqual(SMALL_PHONE.width);
  expect(Math.min(box.x, box.y)).toBeGreaterThanOrEqual(0);
  const reached = await vote.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(reached, "nothing covers the vote's centre").toBe(true);
  await sweepSizes(page, "next-round vote, 667", UNDERSIZED_BY_DESIGN, [copy["roundOverOverlay.nextRoundA11yLabel"]]);
});

// Three people, since one walking out on a table of two leaves nobody to vote: the match ends.
test("the end-match vote is a full touch target — phone landscape", async ({ page, browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const others = await Promise.all([0, 1].map(() => browser.newContext({ locale: "it-IT", viewport: PHONE })));
  try {
    const [stays, leaves] = await Promise.all(others.map((c) => c.newPage()));
    for (const [p, name] of [[stays, "tapstay"], [leaves, "tapleft"]] as const) {
      await openApp(p, baseURL!);
      await registerNewAccount(p, uniqueUsername(name));
    }

    await page.setViewportSize(PHONE);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("taphost"));
    await goToOnlineLobby(page);
    const code = await createRoom(page, { playerCount: 3, gameMode: "free_for_all" });
    for (const p of [stays, leaves]) {
      await goToOnlineLobby(p);
      await joinRoom(p, code);
    }
    await startRoom(page);
    await leaves.waitForURL(/\/game/);

    await leaves.getByRole("button", { name: copy["gameTable.settingsA11yLabel"] }).click();
    await leaves.getByRole("button", { name: copy["gameSettingsSheet.exit"] }).click();
    await leaves.getByRole("button", { name: copy["onlineGame.quitConfirmConfirm"] }).click();

    await expect(page.getByRole("button", { name: copy["game.endMatchVoteButton"] })).toBeVisible({ timeout: 15_000 });
    await settled(page, 2500);
    await sweepSizes(page, "end-match vote", UNDERSIZED_BY_DESIGN, [copy["game.endMatchVoteButton"]]);
  } finally {
    await Promise.all(others.map((c) => c.close()));
  }
});
