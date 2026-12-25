// Navigation through the menu chrome that every scenario has to cross before
// a game exists: the home screen, the offline lobby, and (for online
// scenarios) registration.

import type { Page } from "@playwright/test";
import { E2E_NO_FLIGHT_KEY, TUTORIAL_SEEN_KEY } from "../../../lib/storageKeys.ts";
import { it } from "../../../locales/it.ts";
import { usernameProblem } from "../../../shared/username.ts";
import { DEFAULT_MATCH_LENGTH, type MatchLength } from "../../../lib/game/gameEngine.ts";
import { MATCH_LENGTH_TITLE } from "../../../lib/matchLengthLabel.ts";

/**
 * A chip whose accessible name starts with `label`, and not a longer label that starts the same way:
 * "Partita" must not also find "Partita breve".
 */
export const chipName = (label: string): RegExp =>
  new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\s\\p{L})`, "u");

/**
 * How long the home screen has to become interactive.
 *
 * Bounded on purpose: with no timeout this wait runs to the *test's* budget, so
 * a spec that never gets a home screen spends its whole allowance here and then
 * fails at whatever line came next, describing that instead. Generous against a
 * cold bundle on a shared runner, and short enough that the failure it reports
 * is this one.
 */
const HOME_SCREEN_MS = 45_000;

/**
 * Loads the app on a device that has already been offered the tutorial, and
 * returns once the home screen is interactive.
 *
 * The title screen decides whether to push `/tutorial` asynchronously: auth
 * has to settle, then a storage read resolves, then `router.push` runs. That
 * decision can land *after* the home screen has rendered, so a caller that
 * clicks straight away has the screen navigated out from under it and then
 * waits out its whole timeout on a button that no longer exists — which is why
 * every recorded failure was a home-screen click, and why they burned the full
 * timeout rather than arriving late. Seeding the answer the decision reads
 * removes the race instead of racing it faster.
 *
 * `flies` lets the menu's camera take its time between home, a room, a page and the table; without it
 * each is there at once, for a spec that is there for something else.
 */
export async function openApp(page: Page, baseURL: string, o: { flies?: boolean } = {}): Promise<void> {
  await page.addInitScript((keys) => {
    for (const key of keys) window.localStorage.setItem(key, "1");
  }, o.flies ? [TUTORIAL_SEEN_KEY] : [TUTORIAL_SEEN_KEY, E2E_NO_FLIGHT_KEY]);
  await page.goto(baseURL);
  // `networkidle` is the bundle arriving, not the app being interactive. The one button home always has is.
  await page.getByTestId("home-hero").waitFor({ state: "visible", timeout: HOME_SCREEN_MS });
}

const VISIBLE = " >> visible=true";

/** From home: goes into the way to play called `label`, by its card where it waits and by the button where it is in front. */
export async function openWay(page: Page, label: string): Promise<void> {
  const waiting = page.locator(`[data-testid="home-mode-tile"]${VISIBLE}`).and(page.getByRole("button", { name: label }));
  const action = page.locator(`[data-testid="home-hero"]${VISIBLE}`).and(page.getByRole("button", { name: label }));
  await waiting.or(action).waitFor();
  await waiting.or(action).click();
}

export type LobbyMode = "bot" | "local";

export interface OfflineSetup {
  playerCount: 2 | 3 | 4;
  gameMode: "free_for_all" | "teams";
  /** Absent leaves the lobby's pre-selected `DEFAULT_MATCH_LENGTH`. */
  format?: MatchLength;
}

/** From the home screen: opens the offline lobby, configures it, and starts the game. */
export async function startOfflineGame(page: Page, setup: OfflineSetup): Promise<void> {
  await openWay(page, it["lobby.titleVsBot"]);
  const table = setup.gameMode === "teams" ? it["quickmatch.mode2v2Label"] : `${setup.playerCount} giocatori`;
  await page.getByRole("radio", { name: table, exact: true }).click();

  if (setup.format !== undefined && setup.format !== DEFAULT_MATCH_LENGTH) {
    await page.getByRole("radio", { name: chipName(it[MATCH_LENGTH_TITLE[setup.format]]) }).click();
  }

  await page.getByRole("button", { name: it["lobby.start"] }).click();
  await page.locator('[data-testid="game-table"]').waitFor({ timeout: 60_000 });
  await dismissStartAnnouncement(page);
}

/**
 * Clears the round-opening announcement if one is up (#817).
 *
 * It is a gate: it covers the table so the first tap is spent reading it
 * rather than playing a card, which is exactly what a spec's own first tap
 * would otherwise be spent on. A real player's tap, so a spec does what a
 * player does instead of reaching under it. A no-op when nothing is up — a
 * seeded table has no start reason to announce.
 *
 * The gate also lifts on its own clock, so it can go between the count and the
 * click; that click is then moot rather than failed. A gate still up when the
 * wait ends is a failure.
 */
export async function dismissStartAnnouncement(page: Page): Promise<void> {
  const gate = page.locator('[data-testid="start-reason-gate"]');
  if ((await gate.count()) === 0) return;
  const gone = gate.waitFor({ state: "detached", timeout: 10_000 });
  await Promise.race([gate.click({ timeout: 10_000 }).then(() => gone, () => gone), gone]);
}

let minted = 0;

/**
 * The one way a test mints a fresh username; tests/helpers/uniqueUsername.ts hands it to the
 * integration suites. Registration writes to a database shared with every other spec and every
 * earlier run, so a fixed name passes once and 409s forever after. Names minted in one loop share a
 * millisecond: the count keeps a worker's apart, the random tail other workers'. The username
 * filter reads leetspeak, so about 3 random names in 100,000 spell a refused word.
 */
export function uniqueUsername(prefix: string): string {
  minted += 1;
  const tail = Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, "0");
  const name = `${prefix}${Date.now().toString(36).slice(-6)}${minted.toString(36)}${tail}`;
  const problem = usernameProblem(name);
  if (problem === "notAllowed") return uniqueUsername(prefix);
  if (problem) throw new Error(`uniqueUsername("${prefix}") minted "${name}", which is ${problem}`);
  return name;
}

/** Registers a brand-new account through the UI and lands back on the home screen. */
export async function registerNewAccount(page: Page, username: string): Promise<void> {
  // Signed out, the account-only tiles are disabled, so they no longer reach
  // /auth. "Accedi" without `exact` also matches the hero's "Accedi per
  // giocare"; the sign-in button is the unique exact one.
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.waitForURL(/\/auth/);
  await page.getByRole("tab", { name: it["auth.tabRegister"] }).click();
  await page.getByRole("textbox", { name: "Nome utente" }).fill(username);
  await page.getByRole("textbox", { name: "Email" }).fill(`${username}@example.test`);
  await page.getByRole("textbox", { name: "Password" }).fill("e2e-test-pw");
  await page.getByRole("button", { name: "Crea account" }).click();
  // #897: the response no longer carries the account, so the screen answers
  // with a mandatory "check your email" interstitial rather than navigating
  // straight through — still on /auth until this is dismissed, session or
  // not (app/auth.tsx's `checkEmail` branch). #925: registration now also
  // pushes straight to /verify-email over that interstitial; a spec that
  // does not care about verifying goes back to it rather than through it.
  await page.waitForURL(/\/verify-email/);
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Continua" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/auth"));
}
