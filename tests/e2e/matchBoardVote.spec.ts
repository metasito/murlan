// The board's rematch key once the viewer has voted: it stops being the gold call to action and
// wears the check the pill's vote wears, its words and the mark staying inside the key. Two
// people, since a lone human's vote is the table's whole answer and deals the next match. Tapping the
// same key again withdraws the vote; only the host votes, or the guest's vote would deal.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";

const PHONE = { width: 844, height: 390 };

test("a voted rematch key shows the check and its tally inside the key, and a second tap withdraws it — phone landscape", async ({ page, browser, baseURL }) => {
  test.setTimeout(8 * 60_000);
  const guestContext = await browser.newContext({ locale: "it-IT", viewport: PHONE });
  try {
    const guest = await guestContext.newPage();
    await guest.emulateMedia({ reducedMotion: "reduce" });
    await openApp(guest, baseURL!);
    await registerNewAccount(guest, uniqueUsername("voteguest"));

    await page.setViewportSize(PHONE);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("votehost"));
    await goToOnlineLobby(page);
    const code = await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
    await page.getByRole("radio", { name: "Smazzata singola" }).first().click();
    await goToOnlineLobby(guest);
    await joinRoom(guest, code);
    await startRoom(page);
    await guest.waitForURL(/\/game/);

    const drive = (p: typeof page, seat: string) =>
      driveGameToCompletion(p, {
        isFinished: () => p.getByTestId("btn-home").isVisible(),
        log: (line) => test.info().annotations.push({ type: seat, description: line }),
      });
    await Promise.all([drive(page, "move-host"), drive(guest, "move-guest")]);
    await settled(page, 2500);

    const key = page.getByTestId("btn-rivincita");
    await expect(page.getByTestId("board-vote-check")).toHaveCount(0);
    await key.click();
    const check = page.getByTestId("board-vote-check");
    await expect(check, "the check marks the vote").toBeVisible();
    await expect(key).toBeEnabled();
    const waiting = new RegExp(copy["roundOverOverlay.nextRoundWaiting"].replace("{{count}}", "1").replace("{{total}}", "2"), "i");
    await expect(key.getByTestId("board-key-label")).toHaveText(waiting);

    const face = await key.getByTestId("board-key-face").boundingBox();
    const mark = await check.boundingBox();
    const label = await key.getByTestId("board-key-label").boundingBox();
    if (!face || !mark || !label) throw new Error("the voted key is not laid out");
    expect(mark.x, "the check starts inside the key").toBeGreaterThanOrEqual(face.x);
    expect(label.x + label.width, "the words end inside the key").toBeLessThanOrEqual(face.x + face.width + 1);
    expect(mark.x + mark.width, "the check stands before the words").toBeLessThanOrEqual(label.x + 1);
    const hit = await key.boundingBox();
    expect(hit!.height, "the key keeps its touch target").toBeGreaterThanOrEqual(44);

    await key.click();
    await expect(check, "the withdrawal takes the check away").toHaveCount(0);
    await expect(key.getByTestId("board-key-label")).toHaveText(new RegExp(copy["result.newMatch"], "i"));

    await key.click();
    await expect(check, "the vote cast again wears the check").toBeVisible();
    await expect(key.getByTestId("board-key-label")).toHaveText(waiting);
  } finally {
    await guestContext.close();
  }
});
