// A round's end and the next deal, with links lost and pages loaded again under them: the podium, the deal
// and the exchange. The same losses during play are `reconnect.spec.ts`'s; two files, so that shards can part them.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { dismissStartAnnouncement } from "./helpers/navigation";
import { openOnlineTable } from "./helpers/onlineTable";
import { driveSeats, tableDescription, toggle } from "./helpers/bot";
import { cuttable, loadAgain, names, takenBack, type Link } from "./helpers/link";
import { tap } from "./helpers/press";
import { EXCHANGE_PREFIX, GIVEBACK_RANK_WORDS, YOUR_TURN_PREFIX } from "./helpers/labels";
import { HAND_CARDS } from "./helpers/selectors";
import { E2E_VOTE_DEADLINE_MS } from "./helpers/voteDeadline";
import { createDeck } from "../../lib/game/gameEngine";
import { it } from "../../locales/it";

const nextRound = (page: Page) => page.getByRole("button", { name: it["roundOverOverlay.nextRoundA11yLabel"], exact: true });
const EXCHANGE = '[data-testid="exchange-prompt"]:has-text("Scegli da 3 a 10")';

const motion = (pages: Page[], reducedMotion: "reduce" | "no-preference") => Promise.all(pages.map((page) => page.emulateMedia({ reducedMotion })));

test("a match keeps every hand whole through a lost link and a page loaded again, from the podium to the next round's exchange", async ({ browser, baseURL }) => {
  test.setTimeout(6 * 60_000);
  const links = new Map<Page, Link>();
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 4,
    gameMode: "free_for_all",
    viewport: { width: 844, height: 390 },
    prepare: async (page) => void links.set(page, await cuttable(page)),
  });
  try {
    const [away, others] = [table.page, table.others];
    const [stays, gone, back] = others;
    const pages = [away, ...others];
    const link = links.get(away)!;
    const goneLink = links.get(gone)!;

    /** A round to its end with bots at two seats, which are quicker than pages, and the two players back at the podium. */
    const playRound = async () => {
      await Promise.all([gone, back].map((page) => links.get(page)!.cut()));
      await expect(stays.getByTestId("seat-vacated-chip"), "a bot has each seat, the grace over").toHaveCount(2, { timeout: 60_000 });
      await driveSeats([away, stays], { isFinished: (page) => nextRound(page).isVisible() });
      const vacated = stays.getByTestId("round-podium").getByTestId("seat-vacated-chip");
      await expect(vacated, "the podium says whose seats bots have").toHaveCount(2);
      await Promise.all([gone, back].map((page) => takenBack(page, links.get(page)!, vacated, 0)));
    };

    await test.step("bots at two seats when the round ends, and the podium through a lost link and a page loaded again", async () => {
      await playRound();
      await expect(gone.getByTestId("round-podium"), "who sees the same podium").toBeVisible();
      await goneLink.cut();
      await expect(gone.getByTestId("round-podium"), "the podium stays through a lost link").toBeVisible();
      await Promise.all([goneLink.mend(), loadAgain(stays)]);
      await expect(gone.getByTestId("podium-portrait")).toHaveCount(pages.length);
      await expect(nextRound(stays), "a page loaded again at the round's end still asks for the next").toBeVisible({ timeout: 12_000 });
    });

    let winner = -1;
    for (let deal = 0; winner < 0 && deal < 4; deal++) {
      await test.step("a deal, with the link lost under one and the page loaded again under the other", async () => {
        if (deal > 0) await playRound();
        await motion(pages, "no-preference");
        let loser = -1;
        // Counted up from nothing, so that at first every page reads a loser's gain.
        await expect
          .poll(async () => {
            const gains = await Promise.all(pages.map((page) => page.getByTestId("round-result-gain").innerText().then(Number)));
            loser = gains.indexOf(0);
            return gains.filter((gain) => gain === 0).length;
          }, "one player came last")
          .toBe(1);
        // At once, and no longer than the vote stands: it closes under a page that is late, and takes the key with it.
        await Promise.all(pages.map((page) => nextRound(page).click({ timeout: E2E_VOTE_DEADLINE_MS })));
        await Promise.all(pages.map((page) => page.locator(HAND_CARDS).first().waitFor({ timeout: 25_000 })));
        await Promise.all([link.cut(), loadAgain(stays)]);
        await link.mend();
        // An exchange may already have moved a card from one hand to another.
        await expect.poll(async () => (await Promise.all(pages.map(names))).flat().length, { message: "every card dealt is in one of the hands", timeout: 20_000 }).toBe(createDeck().length);
        const dealt = (await Promise.all(pages.map(names))).flat();
        expect(new Set(dealt).size, "and none of them twice").toBe(dealt.length);
        await motion(pages, "reduce");
        await expect
          .poll(async () => {
            await Promise.all(pages.map(dismissStartAnnouncement));
            const said = await Promise.all(pages.map(tableDescription));
            const open = said.some((s) => s?.startsWith(EXCHANGE_PREFIX));
            winner = (await Promise.all(pages.map((page) => page.locator(EXCHANGE).isVisible()))).indexOf(true);
            return winner >= 0 || (!open && said.some((s) => s?.startsWith(YOUR_TURN_PREFIX)));
          }, { message: "the exchange asks, or the round has begun without one", timeout: 25_000 })
          .toBe(true);
        if (winner >= 0) return;
        // In the loser's hand, not in any: a Joker given to a winner who has the other looks the same (docs/product/GAME-RULES.md §10.1).
        expect((await names(pages[loser])).filter((name) => name.startsWith("Jolly")), "only a loser with both Jokers has no exchange").toHaveLength(2);
      });
    }
    expect(winner, "no deal of four had an exchange").toBeGreaterThanOrEqual(0);

    await test.step("an exchange, with the link lost and the page loaded again under who gives, and the link lost under who takes", async () => {
      const giver = pages[winner];
      const asked = await Promise.all(pages.map(async (page) => page !== giver && (await tableDescription(page))?.startsWith(EXCHANGE_PREFIX)));
      const taker = pages[asked.indexOf(true)];
      const short = (await names(taker)).length;
      const held = (await names(giver)).toSorted();
      const same = async (when: string) => {
        await expect(giver.locator(EXCHANGE), `the exchange still asks ${when}`).toBeVisible({ timeout: 15_000 });
        expect((await names(giver)).toSorted(), `the same hand ${when}`).toEqual(held);
      };
      await Promise.all([links.get(giver)!.cut(), links.get(taker)!.cut()]);
      await links.get(giver)!.mend();
      await same("with the link back");
      await loadAgain(giver);
      await same("after the page is loaded again");
      const low = (await names(giver)).find((name) => GIVEBACK_RANK_WORDS.some((rank) => name.startsWith(`${rank} `)))!;
      expect(await toggle(giver, giver.getByRole("button", { name: low, exact: true })), `${low} could not be chosen`).toBe(true);
      await tap(giver, giver.getByTestId("btn-gioca"));
      await links.get(taker)!.mend();
      await expect.poll(() => names(taker), { message: "the card given while they were away is in their hand", timeout: 20_000 }).toContain(low);
      await expect.poll(async () => [(await names(giver)).length, (await names(taker)).length], "both hands are whole").toEqual([held.length - 1, short + 1]);
    });

    await driveSeats(pages, { isFinished: async (page) => (await page.locator('[data-testid="pile-card"]').count()) > 0 });
    expect(table.errors.filter((e) => !/WebSocket/i.test(String(e))), "no console errors").toEqual([]);
  } finally {
    await table.close();
  }
});
