import type { Page } from "@playwright/test";
import { test } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
const base = () => `http://localhost:${process.env.E2E_PORT}`;
async function watch(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = ((window as any).__log = []);
    const say = (s: string) => log.push(`${Math.round(performance.now())} ${s}`);
    for (const t of ["pointerdown", "pointerup", "pointercancel", "click", "dragstart", "selectstart", "focusin"]) window.addEventListener(t, (e: any) => { const el = e.target?.closest?.("[data-testid],[aria-label]"); say(`${t} ${el?.getAttribute("data-testid")}/${el?.getAttribute("aria-label")} ${Math.round(e.clientX ?? 0)}`); }, true);
    let was = "";
    const look = () => { const now = [...document.querySelectorAll('[data-testid="home-hero"],[data-testid="home-mode-tile"]')].map((e) => e.getAttribute("aria-label")).join(" | "); if (now !== was) { was = now; say("CARDS " + now); } requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
}
const tell = async (page: Page, who: string) => { for (const l of await page.evaluate(() => (window as any).__log.splice(0))) console.log("LOG", who, l); };
for (const [w, h] of [[844, 390], [667, 375], [1180, 820]]) test(`friends ${w}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: w, height: h });
  await watch(page);
  await openApp(page, base());
  await registerNewAccount(page, uniqueUsername("pr"));
  await page.locator('[data-testid="home-mode-tile"] >> visible=true').and(page.getByRole("button", { name: "Gioca con amici" })).click({ timeout: 20_000 }).catch((e) => console.log("LOG no click", String(e).slice(0, 200)));
  await page.getByRole("button", { name: "Crea stanza" }).waitFor({ timeout: 10_000 }).catch(() => console.log("LOG never there"));
  console.log("LOG", w, "URL", page.url()); await tell(page, String(w));
});
for (const off of [false, true]) test(`drag ${off}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 844, height: 390 });
  await watch(page);
  await openApp(page, base(), { flies: true });
  if (off) await page.addStyleTag({ content: "body{-webkit-user-select:none;user-select:none}" });
  const front = page.locator('[data-testid="home-front-card"]');
  console.log("LOG styles", await front.evaluate((e) => { const o = []; for (let n: any = e; n; n = n.parentElement) o.push(`${n.dataset?.testid ?? n.tagName}:${getComputedStyle(n).getPropertyValue("-webkit-user-select")}`); return o.join(" "); }));
  for (const cards of [1, 1, -1, -1]) {
    // fixed wait on purpose: a probe of what time alone changes, deleted before this merges
    await page.waitForTimeout(3000);
    const b = (await front.boundingBox())!; const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x - (cards * b.width * 0.85 * i) / 12, y);
    await page.mouse.up();
    // fixed wait on purpose: a probe of what time alone changes, deleted before this merges
    await page.waitForTimeout(2000);
    console.log("LOG drag", off, cards, await page.locator('[data-testid="home-hero"]').getAttribute("aria-label"), JSON.stringify(await page.evaluate(() => getSelection()?.toString()))); await tell(page, `drag${off}`);
  }
});
