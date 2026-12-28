// tapTargets.spec.ts's sweep, over the two votes the online table offers: each
// is measured while it can still be pressed, since a sweep skips a disabled control.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { openEndVote } from "./helpers/endVote";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { settled } from "./helpers/settle";
import { sweepSizes } from "./helpers/tapTargets";
import { TOUCH_TARGET_MIN } from "../../lib/tokens";
import { en } from "../../locales/en";
import { it as copy } from "../../locales/it";
import { sq } from "../../locales/sq";

const PHONE = { width: 844, height: 390 };
const SMALL_PHONE = { width: 667, height: 375 };

test("the next-round vote is a full touch target, on screen under the round's headline — phone landscape, 844 and 667", async ({ page, baseURL }) => {
  test.setTimeout(6 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(PHONE);

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("tapnext"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await fillWithBotsAndStart(page);
  const vote = page.getByRole("button", { name: copy["roundOverOverlay.nextRoundA11yLabel"], exact: true });
  await driveGameToCompletion(page, { isFinished: () => vote.isVisible() });
  await settled(page, 2500);
  await sweepSizes(page, "next-round vote", [], [
    copy["roundOverOverlay.nextRoundA11yLabel"],
    copy["reactionLayer.triggerA11yLabel"],
  ]);

  await page.setViewportSize(SMALL_PHONE);
  await settled(page, 2500);
  await expect(page.getByTestId("podium-mine"), "the viewer's place and points stand with the vote").toBeVisible();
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
  await sweepSizes(page, "next-round vote, 667", [], [copy["roundOverOverlay.nextRoundA11yLabel"]]);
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

    const vote = await openEndVote(page);
    await settled(page, 2500);
    await sweepSizes(page, "end-match vote", [], [copy["game.endMatchVoteButton"]]);

    await vote.click();
    await page.getByRole("button", { name: copy["game.endMatchConfirmAction"] }).click();

    const mine = page.getByTestId("end-match-call");
    await expect(mine, "the viewer's own vote stands with its count").toContainText("1/2", { timeout: 15_000 });
    for (const size of [PHONE, SMALL_PHONE]) {
      await page.setViewportSize(size);
      await settled(page, 2500);
      for (const words of [en, copy, sq].map((l) => `${l["game.endMatchVoted"]} 2/3`)) {
        const out = await mine.evaluate((el, words) => {
          const plate = el.querySelector('[role="button"]')!.getBoundingClientRect();
          const text = [...el.querySelectorAll("*")].find((n) => n.childElementCount === 0 && n.textContent!.includes("/"))!;
          const own = text.textContent;
          text.textContent = words;
          const glyph = [...el.querySelectorAll("*")].find((n) => n !== text && n.childElementCount === 0 && n.textContent !== "")!;
          const parts = [text, glyph].map((n) => n.getBoundingClientRect());
          const cut = text.scrollHeight - text.clientHeight;
          text.textContent = own;
          return { over: Math.max(...parts.map((r) => Math.max(plate.left - r.left, r.right - plate.right, plate.top - r.top, r.bottom - plate.bottom))), cut };
        }, words);
        expect(out.over, `"${words}" at ${size.width}: mark and words inside the key`).toBeLessThanOrEqual(0);
        expect(out.cut, `"${words}" at ${size.width}: whole`).toBeLessThanOrEqual(1);
      }
    }

    const call = stays.getByTestId("end-match-call");
    await expect(call, "the vote is said to who has not voted").toContainText("1/2", { timeout: 15_000 });
    const said = await call.evaluate((el) => {
      const box = (e: Element) => e.getBoundingClientRect();
      const plate = box(el.querySelector('[role="button"]')!);
      const over = [...document.querySelectorAll('[data-testid="seat-name"]')].map(box).filter((n) => plate.x < n.right && n.x < plate.right && plate.y < n.bottom && n.y < plate.bottom);
      return { over: over.length, onScreen: plate.x >= 0 && plate.y >= 0 && plate.right <= innerWidth && plate.bottom <= innerHeight, high: plate.height };
    });
    expect(said, "on screen, over nobody's name").toMatchObject({ over: 0, onScreen: true });
    expect(said.high).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);

    const kept = await openEndVote(stays);
    await expect(kept).toContainText("1/2");
    for (const size of [PHONE, SMALL_PHONE]) {
      await stays.setViewportSize(size);
      await settled(stays, 2500);
      const words = kept.getByText(copy["game.endMatchVoteShort"]);
      expect(await words.evaluate((el) => el.scrollWidth - el.clientWidth), `at ${size.width}: the vote's words are whole`).toBeLessThanOrEqual(0);
    }
  } finally {
    await Promise.all(others.map((c) => c.close()));
  }
});
