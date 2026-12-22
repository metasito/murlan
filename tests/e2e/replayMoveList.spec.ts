// tests/e2e/replayMoveList.spec.ts — the replay's move list lies over the table: nothing of the seats, the chips
// or the transport is drawn across its rows, its last row scrolls into reach and jumps, and its own key closes it.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";
import type { ReplayDto } from "../../lib/game/replay";

const SETTLE_CEILING_MS = 2_000;
const SIZES = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
];
const NAMES = ["Besa_Tirana_2026", "Giulia92", "Arben_K", "Besnik"];
const MOVES = 40;

const REPLAY: ReplayDto = {
  id: "r1",
  finishedAt: "2026-12-01T10:00:00.000Z",
  gameMode: "free_for_all",
  opening: null,
  finishingOrder: ["player_0", "player_1", "player_2", "player_3"],
  seats: NAMES.map((name, seatIndex) => ({ seatIndex, userId: `seat-${seatIndex}`, name })),
  moves: Array.from({ length: MOVES }, (_, i) => ({
    seat: i % 4,
    combo: i % 3 === 0 ? { type: "single", strength: 1, cards: [{ id: "9_diamonds", rank: "9", suit: "diamonds", isJoker: false }] } : null,
    handCounts: [9, 8, 7, 6],
  })),
};

test("the move list covers the table at every size, scrolls to its last move and closes", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("moves"));
  await page.route("**/api/replays/r1", (route) => route.fulfill({ json: REPLAY }));
  await page.setViewportSize(SIZES[0]!);
  await page.goto("/replay?id=r1");

  for (const size of SIZES) {
    const at = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await page.getByRole("button", { name: copy["replay.movesToggleA11yLabel"] }).click();
    const panel = page.getByTestId("move-list");
    await panel.waitFor();
    await settled(page, SETTLE_CEILING_MS);

    // Every box is made to answer the probe: a seat's name takes no pointer, and is drawn all the same.
    const { probed, over } = await panel.evaluate((el) => {
      const style = document.createElement("style");
      style.textContent = "* { pointer-events: auto !important; }";
      document.head.appendChild(style);
      const r = el.getBoundingClientRect();
      const over = new Set<string>();
      let probed = 0;
      for (let y = r.top + 20; y < r.bottom - 20; y += 6) {
        for (let x = r.left + 20; x < r.right - 20; x += 6) {
          probed++;
          const top = document.elementFromPoint(x, y);
          if (!top || !el.contains(top)) over.add(top?.closest("[data-testid]")?.getAttribute("data-testid") ?? "nothing");
        }
      }
      style.remove();
      return { probed, over: [...over] };
    });
    expect(probed, `${at}: the list was probed`).toBeGreaterThan(500);
    expect.soft(over, `${at}: drawn over the list`).toEqual([]);

    const last = panel.getByRole("button", { name: new RegExp(`^Mossa ${MOVES}:`) });
    await last.scrollIntoViewIfNeeded();
    await last.click({ timeout: 5_000 });
    await expect(page.getByTestId("scrub-hit"), `${at}: the last row jumps to its move`).toHaveAttribute("aria-valuenow", String(MOVES));
    await panel.getByRole("button", { name: copy["replay.moveListCloseA11yLabel"] }).click();
    await expect(panel, `${at}: the list's own key closes it`).toHaveCount(0);
  }
});
