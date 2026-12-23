import { test } from "./fixtures";
import type { Page } from "@playwright/test";
import { exchangeSave, oneCardFromFinishing, cards, offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { goToOnlineLobby, createRoom } from "./helpers/online";
const OUT = process.env.SHOT_DIR!;
const PHONE_L = [844, 390], PHONE_P = [390, 844], LAPTOP = [1440, 900];
const HAND = ["3_hearts","4_clubs","5_diamonds","6_spades","7_hearts","8_spades","9_clubs","9_diamonds","10_diamonds","J_hearts","Q_spades","K_clubs","K_diamonds","2_hearts"];
const others = (h: string[]) => { const s = ["spades","hearts","diamonds","clubs"], r = ["3","4","5","6","7","8","9","10","J","Q","K","A","2"]; const all = r.flatMap((x) => s.map((y) => `${x}_${y}`)).filter((c) => !h.includes(c) && c !== "7_spades" && c !== "7_clubs"); return [0,1,2].map((i) => all.filter((_, k) => k % 3 === i).slice(0, 11)); };
const SCORES = { player_0: 15, player_1: 11, player_2: 16, player_3: 10 };
test.use({ reducedMotion: "reduce", locale: "it-IT", deviceScaleFactor: 2 });
test.describe.configure({ mode: "parallel" });
const shoot = async (page: Page, name: string, sizes: number[][]) => {
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w!, height: h! });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/${name}-${w}x${h}.png` });
  }
};
const MENU = [PHONE_L, PHONE_P, LAPTOP], TABLE = [PHONE_L, LAPTOP];
test.beforeEach(async ({ page }) => { await page.addInitScript((n) => localStorage.setItem('tbl', n), process.env.TBL ?? 'inside'); });
const seen = (page: Page) => page.addInitScript(() => localStorage.setItem("@murlan_tutorial_seen", "1"));
for (const [name, path] of [["home", "/"], ["lobby-bot", "/lobby?mode=bot"], ["lobby-pass", "/lobby"], ["rules", "/rules"], ["profile-out", "/profile"], ["auth", "/auth"], ["tutorial", "/tutorial"], ["recover", "/recover"], ["notfound", "/nothing-here"]] as const)
  test(name, async ({ page }) => { test.setTimeout(90_000); await seen(page); await page.goto(path); await page.waitForTimeout(2500); await shoot(page, name, MENU); });
test("prefs", async ({ page }) => { await seen(page); await page.goto("/"); await page.waitForTimeout(2000); await page.getByRole("button", { name: /impostazioni/i }).first().click(); await shoot(page, "prefs", MENU); });
test("online", async ({ page, baseURL, request }) => {
  test.setTimeout(150_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("look"));
  await shoot(page, "home-signed", MENU);
  for (const name of ["Agron", "Drita", "Besa"].map((n) => uniqueUsername(n.toLowerCase()))) {
    await request.post(`${baseURL}/api/auth/register`, { data: { username: name, email: `${name}@example.test`, password: "e2e-test-pw" } });
  }
  for (const p of ["profile", "friends", "history", "leaderboard", "quickmatch"]) { await page.goto(`${baseURL}/${p}`); await page.waitForTimeout(1800); await shoot(page, p, MENU); }
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, baseURL!);
  await goToOnlineLobby(page);
  await shoot(page, "online", MENU);
  await page.setViewportSize({ width: 1440, height: 900 });
  await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
  await shoot(page, "room", MENU);
});
const start = async (page: Page, baseURL: string, save: ReturnType<typeof offlineSave>) => { test.setTimeout(150_000); await page.setViewportSize({ width: 1440, height: 900 }); await resumeSaved(page, baseURL, save, { holdTurn: true }); await page.waitForTimeout(2500); };
const beat = () => offlineSave({ seats: 4, turn: 0, scores: SCORES, holding: [HAND, ...others(HAND)], pile: { cards: ["7_spades", "7_clubs"], by: 3 } });
test("t-turn", async ({ page, baseURL }) => { await start(page, baseURL!, beat()); await shoot(page, "table-turn", TABLE); await page.getByTestId("score-pill").click({ force: true }); await shoot(page, "table-standings", TABLE); });
test("t-picked", async ({ page, baseURL }) => { await start(page, baseURL!, beat()); for (const n of [6, 7]) await page.locator('[data-testid^="hand-card"]').nth(n).click({ force: true, position: { x: 14, y: 40 } }); await shoot(page, "table-picked", TABLE); });
test("t-wait", async ({ page, baseURL }) => { await start(page, baseURL!, offlineSave({ seats: 4, turn: 2, scores: SCORES, holding: [HAND, ...others(HAND)], pile: { cards: ["7_spades", "7_clubs"], by: 1 } })); await shoot(page, "table-waiting", TABLE); });
test("t-exchange", async ({ page, baseURL }) => { await start(page, baseURL!, exchangeSave({ seats: 4, scores: SCORES, winner: 0, loser: 2 })); await shoot(page, "table-exchange", TABLE); });
test("t-settings", async ({ page, baseURL }) => { await start(page, baseURL!, beat()); await page.getByRole("button", { name: /impostazioni/i }).first().click({ force: true }); await shoot(page, "table-settings", TABLE); });
test("t-board", async ({ page, baseURL }) => {
  await start(page, baseURL!, oneCardFromFinishing({ seats: 2, length: "match", last: cards(["2_hearts"])[0] }));
  await page.locator('[data-testid^="hand-card"]').first().click({ force: true, position: { x: 30, y: 40 } });
  await page.getByRole("button", { name: /^gioca/i }).first().click({ force: true });
  await page.waitForTimeout(6000);
  await shoot(page, "table-matchover", TABLE);
});
