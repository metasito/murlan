// Every icon glyph actually drawn on screen is a glyph the loaded font
// actually has — checked in the browser, against the real rendered DOM, not
// against the app's source. Static analysis (scripts/fonts/iconSubsetChars.mjs,
// tests/tooling/iconSubset.test.ts) can only say which names the source asks for; it
// cannot say whether assets/fonts/*.subset.ttf still carries one, and it
// cannot see a name that never appears in the DOM until some interaction
// happens. This is what closes both gaps.
//
// Each screen is driven into every state its icons depend on, not just
// loaded and left alone: `pause` shipped missing from the subset and every
// static check passed, because nothing ever pressed play. A screen visited
// once, at rest, proves nothing about an icon that only exists after a tap.
import { test, expect } from "./fixtures";
import { openApp, openWay, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { assertAllGlyphsRender } from "./helpers/glyphCoverage";
import { it as copy } from "../../locales/it";

test("menu screens render every icon glyph, across the states reachable with no account", async ({
  page,
  baseURL,
  consoleErrors,
}) => {
  test.setTimeout(60_000);

  await openApp(page, baseURL!);
  // Home draws its own marks as paths, so it has no icon font to check.
  await openWay(page, copy["lobby.titleVsBot"]);
  await page.getByRole("radio", { name: "4 giocatori", exact: true }).click();
  await assertAllGlyphsRender(page, "offline lobby — 4 players", 1);
  await page.goBack();

  await page.goto(`${baseURL}/rules`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("tab", { name: copy["rules.viewQuestions"], exact: true }).click();
  await assertAllGlyphsRender(page, "rules, questions", 1);
  const question = page.getByRole("button", { name: "Qual è l'obiettivo del gioco?" });
  await question.click();
  await expect(question).toHaveAttribute("aria-expanded", "true");
  await assertAllGlyphsRender(page, "rules, an answer", 1);

  await page.goto(`${baseURL}/auth`);
  await page.waitForLoadState("networkidle");
  await assertAllGlyphsRender(page, "auth — password hidden (eye-outline)", 4);
  await page.getByRole("button", { name: "Mostra password" }).click();
  await assertAllGlyphsRender(page, "auth — password shown (eye-off-outline)", 4);

  expect(consoleErrors.entries, "no console errors/warnings across the menu screens").toEqual([]);
});

test("online screens render every icon glyph, across the states reachable once signed in", async ({
  page,
  baseURL,
  consoleErrors,
}) => {
  test.setTimeout(2 * 60_000);
  // Answered, quickmatch hands back a room at once and the searching screen is gone before a poll
  // sees it; held past INTENT_ACK_TIMEOUT_MS, it raises an error banner with glyphs of its own.
  let releaseQuickmatch = () => {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (String(message).includes('"room:quickmatch"')) releaseQuickmatch = () => server.send(message);
      else server.send(message);
    });
  });

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("glyphs"));

  await goToOnlineLobby(page);
  await assertAllGlyphsRender(page, "online lobby", 1);
  await page.goBack();

  await openWay(page, copy["quickmatch.title"]);
  await page.waitForLoadState("networkidle");
  await assertAllGlyphsRender(page, "quickmatch — before looking", 1);
  await page.getByRole("radio", { name: new RegExp(`^${copy["quickmatch.mode2Label"]}`) }).click();
  await page.getByRole("button", { name: new RegExp(`^${copy["quickmatch.start"]}`) }).click();
  await expect(page.getByText("Stiamo cercando giocatori")).toBeVisible();
  await assertAllGlyphsRender(page, "quickmatch — looking", 1);
  releaseQuickmatch();
  // A full reload is the reliable way back to a known screen: an in-app "cancel" leaves the
  // outcome dependent on whether a match was already found.
  await page.goto(baseURL!);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Profilo" }).click();
  await expect(page.getByText("Ancora nessuna partita", { exact: true })).toBeVisible({ timeout: 15_000 });
  await assertAllGlyphsRender(page, "profile, no round yet", 4);
  await page.getByRole("tab", { name: copy["profile.achievementsTitle"], exact: true }).click();
  await expect(page.getByTestId("profile-achievements")).toBeVisible();
  await expect(page.getByTestId("profile-achievements").locator("svg")).toHaveCount(10);
  await page.goto(`${baseURL}/history`);
  await expect(page.getByText(copy["history.emptyTitle"], { exact: true })).toBeVisible({ timeout: 15_000 });
  await assertAllGlyphsRender(page, "history, no round yet", 1);

  expect(consoleErrors.entries, "no console errors/warnings across the online screens").toEqual([]);
});

test("the replay screen renders the correct transport icon in both its paused and playing states", async ({
  page,
  baseURL,
  consoleErrors,
}) => {
  test.setTimeout(8 * 60_000);

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("replayglyph"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });

  // "Smazzata singola" (single round) so the first round ending is the match
  // ending — roundOver.ts writes a replay after any round with a human seat,
  // and this is the cheapest way to reach one. Not load-bearing for
  // correctness (a multi-hand "Match" would also eventually reach
  // the board's home button and still produce a replay) — only for speed — so a
  // generous budget below covers either outcome rather than trusting this
  // click took effect.
  await page.getByRole("radio", { name: "Smazzata singola" }).first().click();
  await fillWithBotsAndStart(page);

  await driveGameToCompletion(page, {
    isFinished: (p) => p.getByTestId("btn-home").isVisible(),
  });
  await expect(page.getByTestId("btn-home")).toBeVisible({ timeout: 15_000 });

  // A hard navigation, not the in-app "leave" button then a click through the
  // home screen: roundOver.ts already wrote the replay the moment the round
  // ended, so nothing about reaching it depends on the leave flow, and a
  // fresh load bypasses whatever client-side navigation state that flow
  // leaves behind.
  await page.goto(`${baseURL}/history`);
  await page.waitForLoadState("networkidle");
  // The round's own row in the history, which is a button only while
  // its replay still pairs — there is no separate replays list to click.
  await page.getByRole("button", { name: /^Guarda:/ }).first().click({ timeout: 15_000 });
  await page.waitForURL(/replay/, { timeout: 15_000 });

  // With motion reduced, as here, it opens standing.
  await expect(page.getByRole("button", { name: "Riproduci" })).toBeVisible();
  await assertAllGlyphsRender(page, "replay — paused (play)", 5);

  await page.getByRole("button", { name: "Riproduci" }).click();
  await expect(page.getByRole("button", { name: "Pausa" })).toBeVisible();
  await assertAllGlyphsRender(page, "replay — playing (pause)", 5);

  await page.getByTestId("scrub-hit").press("End");
  await expect(page.getByRole("button", { name: copy["replay.playAgainA11yLabel"] })).toBeVisible();
  await assertAllGlyphsRender(page, "replay — at its end (from the start)", 5);

  expect(consoleErrors.entries, "no console errors/warnings across the replay screen").toEqual([]);
});
