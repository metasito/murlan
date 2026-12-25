// Plays a real offline match against bots, end to end, through the rendered UI:
// several hands, each ending on the table into the next deal, and the card
// exchange that runs between them.
//
// Its own file rather than a case in offline.spec.ts because it is the
// suite's longest single test by a wide margin, and a spec file is the unit
// CI hands to a shard (tools/ci/e2e-shard.mjs).

import { test, expect } from "./fixtures";
import { untilNextDeal } from "./helpers/bot";
import { driveHeldGame } from "./helpers/heldGame";
import { offlineSave, resumeOnVirtualClock } from "./helpers/offlineSeed";
import { installVirtualClock, jumpingUnder, waitOnHeldClock } from "./helpers/virtualClock";

const GAME_URL = /\/game/;

test("offline vs bots — a match plays multiple rounds on the table and exercises the card exchange between them", async ({
  page,
  baseURL,
  consoleErrors,
}) => {
  test.setTimeout(5 * 60_000);
  await installVirtualClock(page, 6);
  waitOnHeldClock(page);
  // Round 1 is one card from its end; `motionMatch.spec.ts` plays one from the lobby's own deal.
  const oneCardLeft = offlineSave({ seats: 2, target: 7, holding: [["4_clubs"], ["5_hearts", "9_spades"]] });
  await resumeOnVirtualClock(page, baseURL!, oneCardLeft, undefined, { holdTurn: false });
  await jumpingUnder(page, () => page.waitForURL(GAME_URL));
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(frame.url());
  });

  // A 2-player match awards the round's winner 1 point (lib/game/gameEngine.ts
  // `scoreRound`) against a target of 7 (`targetsFor(2)`), so reaching
  // match.over takes at least seven rounds. This suite only needs to prove the
  // between-rounds transition works, so it plays a small fixed number of rounds
  // and then leaves deliberately.
  const ROUNDS_TO_PLAY = 2;
  for (let round = 1; round <= ROUNDS_TO_PLAY; round++) {
    await driveHeldGame(page, {
      isFinished: untilNextDeal(),
      log: (line) =>
        test.info().annotations.push({ type: "move", description: `round ${round}: ${line}` }),
    });
    await expect(page).toHaveURL(GAME_URL);
  }
  expect(visited.filter((url) => !GAME_URL.test(url)), "a round never leaves the table").toEqual([]);

  await jumpingUnder(page, async () => {
    await page.getByRole("button", { name: "Impostazioni" }).click();
    await page.getByRole("button", { name: "Lascia la partita" }).click();
    await page.getByTestId("confirm-accept").click();
    await page.waitForURL((url) => url.pathname === "/" || url.pathname === "");
  });

  expect(consoleErrors.entries, "no console errors/warnings across the whole match").toEqual([]);
});
