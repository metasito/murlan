// Somebody watching a match: everybody at the table as a figure with a count, no hand drawn, each person's seat opens
// their menu, and the match followed from entry through a reload to its result, the next one and the way out.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { driveSeats } from "./helpers/bot";
import { codeField, createRoom, fillWithBotsAndStart, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { it as copy } from "../../locales/it.ts";

const SIZES = [[568, 320], [844, 390], [1440, 900]] as const;

test("a watcher sees four players and no hand, and can open a player's menu", async ({ browser, page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  const context = await browser.newContext();
  const watcher = await context.newPage();
  const host = uniqueUsername("wh");
  await Promise.all([[page, host], [watcher, uniqueUsername("ww")]].map(async ([p, name]) => {
    await openApp(p as typeof page, baseURL!);
    await registerNewAccount(p as typeof page, name as string);
    await goToOnlineLobby(p as typeof page);
  }));
  const code = await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
  // Before the start the watcher waits, and goes in with nothing more pressed.
  await codeField(watcher).fill(code);
  await watcher.getByRole("button", { name: copy["onlineLobby.watch"] }).last().click();
  for (const [width, height] of SIZES) {
    await watcher.setViewportSize({ width, height });
    await expect(watcher.getByText(copy["onlineLobby.watchWaits"]).first()).toBeInViewport({ ratio: 1 });
  }
  await fillWithBotsAndStart(page);
  await watcher.waitForURL(/\/game/, { timeout: 30_000 });
  await expect(watcher.getByTestId("watching")).toBeVisible();
  await expect(watcher.getByTestId("hand-slot")).toHaveCount(0);

  await expect(page.getByTestId("watchers"), "the player sees that one is watching").toHaveAttribute("aria-label", copy["gameTable.watchersA11yLabel_one"]);
  await expect(watcher.getByTestId("watchers"), "who watches is told it in words").toHaveCount(0);

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => {
      const eye = (await page.getByTestId("watchers").boundingBox())!;
      const others = await page.locator('[data-testid="seat-disc"], [data-testid="score-pill"]').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
      return eye.x >= 0 && others.every((o) => o.right <= eye.x || o.left >= eye.x + eye.width || o.bottom <= eye.y || o.top >= eye.y + eye.height);
    }, { message: `${width}x${height}: the eye stands clear` }).toBe(true);
    await watcher.setViewportSize({ width, height });
    for (const seat of ["watched-seat", "side-seat-left", "top-seat", "side-seat-right"]) {
      // Polled: the app lays out again after the resize returns, so a first read can be the last size's places.
      await expect.poll(async () => {
        const disc = (await watcher.getByTestId(seat).getByTestId("seat-disc").boundingBox())!;
        return disc.x >= 0 && disc.y + disc.height <= height && disc.x + disc.width <= width;
      }, { message: `${width}x${height}: ${seat} is on the glass` }).toBe(true);
    }
  }

  await watcher.getByTestId("seat-key-bottom").click();
  await expect(watcher.getByTestId("player-menu").or(watcher.getByRole("dialog"))).toBeVisible();
  await context.close();
});

test("a watcher follows a match through a reload to its result and the next one, as nobody at the table and shown no card", async ({ browser, page, baseURL }) => {
  test.setTimeout(5 * 60_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const [guest, watcher] = await Promise.all(contexts.map((context) => context.newPage()));
  let hands = 0;
  const shown: string[] = [];
  watcher.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      for (const [hand] of String(payload).matchAll(/"hand":\[[^\]]*\]?/g)) {
        hands++;
        if (hand !== '"hand":[]') shown.push(hand);
      }
    })
  );
  const names = { host: uniqueUsername("wh"), guest: uniqueUsername("wg") };
  await Promise.all(([[page, names.host], [guest, names.guest], [watcher, uniqueUsername("ww")]] as const).map(async ([p, name]) => {
    await openApp(p, baseURL!);
    await registerNewAccount(p, name);
    await goToOnlineLobby(p);
  }));
  const code = await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await page.getByRole("radio", { name: "Smazzata singola" }).first().click();
  await joinRoom(guest, code);
  await startRoom(page);
  await guest.waitForURL(/\/game/);

  await codeField(watcher).fill(code);
  await watcher.getByRole("button", { name: copy["onlineLobby.watch"] }).last().click();
  const watching = watcher.getByTestId("watching");
  await expect(watching).toBeVisible();

  const seats = [page, guest];
  let plays = 0;
  await driveSeats(seats, { isFinished: async () => plays >= 3, log: () => void plays++ });
  await watcher.reload();
  await expect(watching, "a reload brings the watcher back to the table").toBeVisible();
  const table = watcher.getByTestId("table-summary");
  await expect(table).toHaveText(new RegExp(`${names.host} ha \\d+ cart[ae] in mano`));
  await expect(table).toHaveText(new RegExp(`${names.guest} ha \\d+ cart[ae] in mano`));
  await expect(table).not.toHaveText(/\bHai\b|Tocca a te/);

  const said = (p: typeof page) => p.getByTestId("match-said");
  await driveSeats(seats, { isFinished: (p) => said(p).isVisible() });
  const own = (await said(page).getAttribute("aria-label"))!;
  const winner = own.startsWith(copy["matchBoard.youWon"]) ? names.host : names.guest;
  await expect(said(watcher)).toHaveAttribute("aria-label", new RegExp(`^${copy["matchBoard.winsName"].replace("{{name}}", winner)}\\b`));
  expect(own).toContain("Punti");
  const points = own.slice(own.indexOf("Punti")).replace("Tu,", `${names.host},`);
  expect((await said(watcher).getAttribute("aria-label"))!, "the players' own points, under their names").toContain(points);

  for (const p of seats) await p.getByTestId("btn-rivincita").click();
  await expect(said(watcher)).toHaveCount(0);
  // Whoever won held none.
  for (const name of [names.host, names.guest]) await expect(table, "the next match is dealt").toHaveText(new RegExp(`${name} ha 1[3-5] carte in mano`));
  await expect(watching).toBeVisible();

  expect(hands, "the table's states reached the watcher").toBeGreaterThan(10);
  expect(shown, "no hand reaches a watcher").toEqual([]);

  await watcher.getByRole("button", { name: "Impostazioni" }).first().click();
  await watcher.getByRole("button", { name: copy["gameSettingsSheet.exit"] }).click();
  await expect(watching, "one press leaves, with nothing asked").toHaveCount(0);
  await watcher.waitForURL((url) => !url.pathname.endsWith("/game"));
  await Promise.all(contexts.map((context) => context.close()));
});
