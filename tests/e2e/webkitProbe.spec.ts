import { test } from "./fixtures";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { driveSeats } from "./helpers/bot";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
const app = test;
const base = () => `http://localhost:${process.env.E2E_PORT}`;
const read = (p: any) => p.evaluate(() => { const w = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().width; return `${innerWidth} plate ${w("score-pill-plate")} total ${w("score-pill-total")} ${document.querySelector('[data-testid="score-pill-total"]')?.textContent} card ${document.querySelector('[data-testid="hand-zone"] [data-testid="card-box"]')?.getBoundingClientRect().width} hidden ${document.visibilityState}`; });
test("pill", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const RO = window.ResizeObserver; const log: string[] = ((window as any).__ro = []);
    window.ResizeObserver = class extends RO { constructor(cb: any) { super((es: any, o: any) => { for (const e of es) if (e.target.dataset?.testid === "score-pill-total") log.push(`${Math.round(performance.now())}:${e.contentRect.width}`); cb(es, o); }); } } as any;
  });
  await seedSave(page, offlineSave({ seats: 4, target: 21, scores: { player_0: 15, player_1: 11, player_2: 16, player_3: 10 } } as any), { holdTurn: true });
  for (const [w, h] of [[667, 375], [844, 390], [1112, 834]]) {
    await page.setViewportSize({ width: w, height: h });
    await openApp(page, base()); await page.getByRole("button", { name: /riprendi/i }).first().click({ timeout: 60_000 });
    // fixed wait on purpose: a probe of what time alone changes, deleted before this merges
    for (const ms of [3000, 5000]) { await page.waitForTimeout(ms); console.log("FRESH", ms, await read(page)); }
    for (const [w2, h2] of [[1366, 1024], [667, 375], [1112, 834]]) {
      await page.setViewportSize({ width: w2, height: h2 });
      // fixed wait on purpose: a probe of what time alone changes, deleted before this merges
      for (const ms of [500, 3000]) { await page.waitForTimeout(ms); console.log("RESIZED", ms, await read(page)); }
    }
    console.log("RO", await page.evaluate(() => (window as any).__ro.join(" ")));
  }
  await page.screenshot({ path: "tests/e2e/test-results/probe/pill.png" });
});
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
    throw e;
  }
});
