// tests/e2e/tableRectsBadges.spec.ts — a seat whose player is on the way back or gone keeps its ring, its name and
// its cards where `tableRects` solves them, on a table of three real accounts.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openOnlineTable } from "./helpers/onlineTable";
import { PHONES } from "./helpers/phones";
import { BADGES, misfits, settled } from "./helpers/drawnRects";
import { INSETS } from "./helpers/phoneTable";
import { tableRects } from "../../components/tableRects";
import { TABLETS } from "./helpers/tableScenes";

const SIXTEEN = PHONES.find((p) => p.name === "iPhone 16 Pro")!;
const SE = PHONES.find((p) => p.name === "iPhone SE")!;

test.describe("a seat whose player is away is drawn in the solver's rects: online", () => {
  const SIDES = { top: '[data-testid="top-seat"]', left: '[data-testid="side-seat-left"]', right: '[data-testid="side-seat-right"]' } as const;

  /** The seats as the page draws them: who sits, the mark beside or under their name, and whether they are on the way back or a bot plays for them. */
  const seated = (page: Page) =>
    page.evaluate((sides) => {
      const out: Record<string, { name: string; cards: number; badge?: { kind: "away" | "passed" }; away: "reconnecting" | "vacated" | "bare" }> = {};
      for (const [dir, sel] of Object.entries(sides)) {
        const seat = document.querySelector(sel);
        const name = seat?.querySelector('[data-testid="seat-name"]')?.textContent;
        if (!seat || !name) continue;
        const has = (id: string) => seat.querySelector(`[data-testid="${id}"]`) !== null;
        const kind = (["away", "passed"] as const).find((k) => has(`notice-${k}`));
        out[dir] = { name, badge: kind && { kind }, cards: Number(seat.querySelector('[data-testid="seat-card-count"]')?.textContent ?? 0), away: has("seat-away-clock") ? "reconnecting" : has("seat-vacated-chip") ? "vacated" : "bare" };
      }
      return out;
    }, SIDES);

  /** The seats and the rects, read until the same seats stood before and after the rects were. */
  async function read(page: Page) {
    for (let tries = 0; tries < 10; tries++) {
      const before = await seated(page);
      const got = await settled(page, BADGES);
      const seats = await seated(page);
      const slab = await page.getByTestId("end-match-call").isVisible();
      if (JSON.stringify(before) === JSON.stringify(seats)) return { got, seats, slab };
    }
    throw new Error("the seats kept changing under the read");
  }

  /**
   * The third human leaving a four-seat table ends the match for the one left (`vacateSeat`: `remaining <= 1`), so
   * three seats are never vacated at once. Every seat reconnecting is compared first, then the last one comes back
   * inside its grace and the two still away are compared once vacated.
   */
  test("every seat reconnecting, then two vacated, on a phone, a bigger phone and a tablet", async ({ browser, baseURL }) => {
    test.setTimeout(360_000);
    const sizes = [SE, SIXTEEN, TABLETS[0]];
    const table = await openOnlineTable(browser, baseURL!, { playerCount: 4, gameMode: "free_for_all", viewport: { width: SE.width, height: SE.height } });
    const solve = (vp: (typeof sizes)[number], { got: { score }, seats, slab }: Awaited<ReturnType<typeof read>>) =>
      tableRects({
        width: vp.width,
        height: vp.height,
        insets: INSETS["0/0"],
        locale: "it",
        reactions: true,
        state: {
          seats: { top: null, left: null, right: null, ...Object.fromEntries(Object.entries(seats).map(([dir, seat]) => [dir, { name: seat.name, cards: seat.cards, badge: seat.badge }])) },
          hand: { cards: 0, onTurn: false, faceDown: false },
          pile: 0,
          chips: { turn: [], score, slab },
        },
      });
    const compare = async (what: string, away: readonly string[]) => {
      for (const vp of sizes) {
        await table.page.setViewportSize({ width: vp.width, height: vp.height });
        const stands = await read(table.page);
        const { got, seats } = stands;
        expect(Object.entries(seats).map(([dir, seat]) => `${dir} ${seat.away}`).sort(), `${vp.name}: ${what}`).toEqual([...away].sort());
        expect(misfits(got, solve(vp, stands), BADGES), `${vp.name}, ${what}`).toEqual([]);
      }
    };
    try {
      // Left, not cut off: a cut line is found out at its next ping, up to 10 s apart, out of the one grace all three share.
      await Promise.all(table.others.map((gone) => gone.goto(new URL("/health/live", baseURL).href)));
      await expect(table.page.getByTestId("seat-away-clock"), "every seat is reconnecting").toHaveCount(3, { timeout: 90_000 });
      await compare("every seat is reconnecting", ["top reconnecting", "left reconnecting", "right reconnecting"]);

      await table.others[2].goBack();
      await expect(table.page.getByTestId("seat-vacated-chip"), "the two still away are vacated").toHaveCount(2, { timeout: 90_000 });
      await expect(table.page.getByTestId("seat-away-clock"), "the one back is no longer reconnecting").toHaveCount(0);
      const seats = await seated(table.page);
      const bare = Object.entries(seats).filter(([, seat]) => seat.away === "bare").map(([dir]) => dir);
      expect(bare, "one seat is bare").toHaveLength(1);
      await compare("two seats are vacated", ["top", "left", "right"].map((dir) => `${dir} ${dir === bare[0] ? "bare" : "vacated"}`));
    } finally {
      await table.close();
    }
  });
});
