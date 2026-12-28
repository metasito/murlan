// The link of an online table's page, cut and mended at once, and the hand it is held against.
import { expect, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import { it } from "../../../locales/it";
import { HAND_CARDS } from "./selectors";

export const RECONNECTING = "Riconnessione…";

export type Link = Awaited<ReturnType<typeof cuttable>>;

/** The link of one page to the server: cut and let back at once, not at the pace a ping times out. */
export async function cuttable(page: Page): Promise<{ cut: () => Promise<void>; giveUpSeat: () => Promise<void>; mend: () => Promise<void>; held: () => number; opened: () => number; letNew: () => void }> {
  const open = new Set<WebSocketRoute>();
  // Held rather than refused: an attempt left alone fails only at socket.io's own `timeout`, longer than a vote is open.
  const waiting: WebSocketRoute[] = [];
  const servers = new Set<WebSocketRoute>();
  let down = false;
  let opened = 0;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    opened++;
    open.add(ws);
    if (down) waiting.push(ws);
    else servers.add(ws.connectToServer());
  });
  const cut = async () => {
    down = true;
    for (const ws of open) await ws.close();
    open.clear();
    servers.clear();
    await expect(page.getByTestId("link-down").getByText(RECONNECTING), "the table says that the link is gone").toBeVisible({ timeout: 20_000 });
  };
  return {
    cut,
    /** Cut with the seat already a bot's, as a grace that ran out leaves it, and nothing the page knows of. */
    giveUpSeat: async () => {
      for (const server of servers) server.send('42["room:leave",{}]');
      await cut();
    },
    mend: async () => {
      down = false;
      for (const ws of waiting.splice(0)) servers.add(ws.connectToServer());
      await expect(page.getByTestId("link-down").getByText(RECONNECTING)).toBeHidden({ timeout: 30_000 });
    },
    held: () => waiting.length,
    opened: () => opened,
    /** What is held stays held: only an attempt opened from now on reaches the server. */
    letNew: () => void (down = false),
  };
}

/** `page` back on its link and in the seat a bot has, which leaves `left` of the seats `vacated` counts. */
export async function takenBack(page: Page, link: Link, vacated: Locator, left: number) {
  await link.mend();
  const reclaim = page.getByRole("button", { name: it["onlineGame.leftTableReclaim"], exact: true });
  // The way back is offered once the server has answered the page that its seat is a bot's.
  await expect(async () => {
    if (await reclaim.isEnabled({ timeout: 100 }).catch(() => false)) await reclaim.click();
    await expect(vacated, "the seat is its player's again").toHaveCount(left, { timeout: 1_000 });
  }).toPass({ timeout: 25_000 });
}

export const handOf = (page: Page) => page.locator(HAND_CARDS).evaluateAll((els) => els.map((el) => ({ name: el.getAttribute("aria-label")!, box: el.getBoundingClientRect() })).sort((a, b) => a.box.x - b.box.x).map(({ name, box }) => ({ name, x: box.x + box.width / 2, y: box.y + box.height / 2 })));
export const names = async (page: Page) => (await handOf(page)).map((c) => c.name);

export async function loadAgain(page: Page) {
  await page.reload();
  await page.getByTestId("game-table").waitFor({ timeout: 30_000 });
}
