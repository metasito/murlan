// #1731: a silent, still-connected player is dealt in at the next-round vote deadline, and loses the
// seat to a bot when the first turn's clock runs out too. That
// player is told so and takes the seat back only by pressing for it, and comes back with a hand.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { driveGameToCompletion, driveSeats } from "./helpers/bot";
import { HAND_CARDS } from "./helpers/selectors";
import { E2E_VOTE_DEADLINE_MS } from "./helpers/voteDeadline";
import { it as copy } from "../../locales/it";

/** The e2e server's MURLAN_AFK_TIMEOUT_MS. */
const AFK_MS = 30_000;

const PHONE = { width: 844, height: 390 };

const nextRoundVote = (page: Page) =>
  page.getByRole("button", { name: copy["roundOverOverlay.nextRoundA11yLabel"], exact: true });
const reclaim = (page: Page) => page.getByRole("button", { name: copy["onlineGame.leftTableReclaim"], exact: true });
const leave = (page: Page) => page.getByRole("button", { name: copy["onlineGame.leftTableLeave"], exact: true });

test("online — a player dealt in who misses the first turn takes the seat back, with a hand", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(8 * 60_000);
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ locale: "it-IT", viewport: PHONE })));
  try {
    const [voter, silent] = await Promise.all(contexts.map((c) => c.newPage()));
    for (const [p, name] of [[voter, "e2evote"], [silent, "e2esilent"]] as const) {
      await p.emulateMedia({ reducedMotion: "reduce" });
      await openApp(p, baseURL!);
      await registerNewAccount(p, uniqueUsername(name));
    }

    await goToOnlineLobby(voter);
    const code = await createRoom(voter, { playerCount: 2, gameMode: "free_for_all" });
    await goToOnlineLobby(silent);
    await joinRoom(silent, code);
    await startRoom(voter);
    await silent.waitForURL(/\/game/);

    await driveSeats([voter, silent], { isFinished: (p) => nextRoundVote(p).isVisible() });
    await nextRoundVote(voter).click();

    await driveGameToCompletion(voter, {
      isFinished: () => silent.getByTestId("left-table").isVisible(),
      stallMs: E2E_VOTE_DEADLINE_MS + 2 * AFK_MS,
    });
    await expect(silent.getByTestId("left-table").getByText(copy["onlineGame.leftTableTitle"], { exact: true })).toBeVisible();
    await expect(nextRoundVote(silent), "the panel stands in the vote's place").toHaveCount(0);
    for (const button of [reclaim(silent), leave(silent)]) {
      await expect(button).toBeEnabled();
      const box = await button.boundingBox();
      expect(box, "the button is laid out").not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(PHONE.height);
      const label = button.getByTestId("board-key-label");
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth), "its words are whole").toBe(true);
      expect((await label.boundingBox())!.width, "inside the key").toBeLessThan(box!.width);
    }

    await reclaim(silent).click();

    await expect(silent.getByTestId("left-table")).toHaveCount(0, { timeout: 30_000 });
    await expect
      .poll(() => silent.locator(HAND_CARDS).count(), { message: "seated again, with a hand", timeout: 30_000 })
      .toBeGreaterThan(0);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
