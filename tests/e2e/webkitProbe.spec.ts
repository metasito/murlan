import { test } from "./fixtures";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { driveSeats } from "./helpers/bot";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
const app = test;
app("play", async ({ browser, page, baseURL }) => {
  app.setTimeout(9 * 60_000);
  const b = await (await browser.newContext()).newPage();
  for (const [p, n] of [[page, "pa"], [b, "pb"]] as const) { await openApp(p, baseURL!); await registerNewAccount(p, uniqueUsername(n)); await goToOnlineLobby(p); }
  const code = await createRoom(page, { playerCount: 2, gameMode: "free_for_all" }); await joinRoom(b, code); await startRoom(page);
  const t0 = Date.now();
  try { await driveSeats([page, b], { isFinished: (p: any) => p.getByTestId("match-said").isVisible() }); console.log("PLAYED", Date.now() - t0); }
  catch (e) {
    console.log("STUCK", Date.now() - t0, String(e).slice(0, 400));
    for (const p of [page, b]) console.log("STATE", await p.evaluate(() => JSON.stringify({ table: document.querySelector('[data-testid="table-status"]')?.textContent, hand: [...document.querySelectorAll('[data-testid="hand-row"] [aria-label]')].map((x) => `${x.getAttribute("aria-label")}/${x.getAttribute("aria-pressed") ?? x.getAttribute("aria-selected") ?? x.getAttribute("aria-checked")}`), g: document.querySelector('[data-testid="btn-gioca"]')?.getAttribute("aria-label"), pa: document.querySelector('[data-testid="btn-passa"]')?.getAttribute("aria-label") })));
    for (let i = 0; i < 14; i++) {
      for (const p of [page, b]) console.log("AFTER", i, await p.evaluate(async () => { const t = performance.now(); let n = 0; while (performance.now() - t < 500) { await new Promise((r) => requestAnimationFrame(r)); n++; } return `${n * 2}fps ${document.hasFocus()} ${document.visibilityState} ${document.querySelector('[data-testid="btn-gioca"]')?.getAttribute("aria-label")} | ${document.querySelector('[data-testid="btn-passa"]')?.getAttribute("aria-label")} | ${document.querySelector('[data-testid="btn-passa"]')?.getAttribute("aria-disabled")}`; }));
      // fixed wait on purpose: a probe of what time alone changes, deleted before this merges
      await page.waitForTimeout(500);
    }
    throw e;
  }
});
