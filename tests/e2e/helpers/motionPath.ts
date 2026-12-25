// Plays an offline table on the motion path a player's build ships: the deal animates, and the
// exchange closes when its ceremony does rather than on the e2e hold's timer
// (`lib/e2eConfig.ts`). Every other spec that plays a round reduces motion.
import type { Page } from "@playwright/test";
import { E2E_REAL_EXCHANGE_KEY } from "../../../lib/storageKeys.ts";
import { giveExchangeCard, passIsOffered, playAnyLegal } from "./bot.ts";
import { EXCHANGE_GIVE_PREFIX, YOUR_TURN_PREFIX } from "./labels.ts";
import { clearOpeningNotice } from "./heldGame.ts";
import { tap } from "./press.ts";
import { installVirtualClock, jump, JUMP_MS, waitOnHeldClock } from "./virtualClock.ts";
import { TABLE, TABLE_DEALING, TABLE_STATE } from "./selectors.ts";

type Kind = "deal" | "landed" | "announce" | "announced" | "play";
type Seen = { kind: Kind; at: number };
/** What the page recorded: `mounted` is when the table first stood in it. */
type Motion = { seen: Seen[]; mounted: number | null };

const STALL_MS = 20_000;
/** The same on the real clock, for a table whose page time stands still or that never mounts. */
const REAL_STALL_MS = 60_000;
/** A device at a third of the display's rate: every flight, deal and exchange still spans many of its frames. */
const FRAME_MS = 48;
/** A deal waits out the whole round before it; `announced` waits out the ceremony and the viewer's give. */
const GATE_MS: Record<Kind, number> = { deal: 40_000, landed: 10_000, announce: 10_000, announced: 20_000, play: 15_000 };

/** Every edge of the observables, sampled each frame, so a gate never races the state it waits on. */
function recordMotion(sel: { table: string; dealing: string }) {
  const seen: Seen[] = [];
  const motion: Motion = { seen, mounted: null };
  (window as unknown as { __motion: Motion }).__motion = motion;
  let inFlight = false;
  const was = { announce: false, play: false };
  const sample = () => {
    const table = document.querySelector(sel.table);
    if (table) motion.mounted ??= performance.now();
    const dealing = table?.getAttribute(sel.dealing);
    const backs = document.querySelector('[data-testid="dealt-back"]') !== null;
    const now = {
      announce: document.querySelector('[data-testid="exchange-announce"]') !== null,
      play: document.querySelector('[data-testid="flying-cards"]') !== null,
    };
    const at = performance.now();
    if (!inFlight && dealing === "true" && backs) {
      inFlight = true;
      seen.push({ kind: "deal", at });
    } else if (inFlight && dealing === "false") {
      inFlight = false;
      seen.push({ kind: "landed", at });
    }
    if (now.announce && !was.announce) seen.push({ kind: "announce", at });
    if (!now.announce && was.announce) seen.push({ kind: "announced", at });
    if (now.play && !was.play) seen.push({ kind: "play", at });
    Object.assign(was, now);
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

/** The clock held, motion on, the e2e hold dropped and the recorder armed: call before the app loads, after the `consoleErrors` fixture. */
export async function onShippedMotion(page: Page): Promise<void> {
  await installVirtualClock(page, 1612);
  waitOnHeldClock(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript((key) => window.localStorage.setItem(key, "1"), E2E_REAL_EXCHANGE_KEY);
  await page.addInitScript(recordMotion, { table: TABLE, dealing: TABLE_DEALING });
}

const edges = (page: Page) =>
  page.evaluate(() => ({ ...(window as unknown as { __motion: Motion }).__motion, now: performance.now() }));

const told = (seen: Seen[]) => `Edges seen: ${seen.map((s) => `${s.kind}@${Math.round(s.at)}`).join(" ")}`;

/**
 * The first play of `round` once the `deal`th deal this page has animated has landed, its exchange (from round 2 on)
 * shown and left, and that card been played; null while a gate still has time. Throws on an edge out of its order, or
 * later than its gate allows. `since` is when the round before it was done, or the table mounted.
 */
function roundDone({ seen, now }: { seen: Seen[]; now: number }, round: number, deal: number, since: number): Seen | null {
  const gate = (kind: Kind, after: number, { nth = 1, from = after } = {}): number | null => {
    const index = seen.map((s, i) => (i > after && s.kind === kind ? i : -1)).filter((i) => i >= 0)[nth - 1];
    const waited = (index === undefined ? now : seen[index].at) - (from < 0 ? since : seen[from].at);
    if (waited > GATE_MS[kind]) throw new Error(`round ${round}: no "${kind}" within ${GATE_MS[kind]} ms. ${told(seen)}`);
    return index ?? null;
  };
  const dealt = gate("deal", -1, { nth: deal });
  const landed = dealt === null ? null : gate("landed", dealt);
  if (dealt === null || landed === null) return null;
  // A resumed table's first deal follows the seeded round's last play, which flies before it.
  if (deal === 1 && seen.slice(round === 1 ? 0 : dealt, landed).some((s) => s.kind === "play")) {
    throw new Error(`round ${round}: a card flew before the table's first deal landed. ${told(seen)}`);
  }
  let before = landed;
  if (round > 1) {
    // The overlay mounts with the deal; it only starts once the deal lands (`GameTable.tsx` `go`).
    const announce = gate("announce", dealt);
    const announced = announce === null ? null : gate("announced", Math.max(announce, landed));
    if (announced === null) return null;
    before = announced;
  }
  const play = gate("play", landed, { from: before });
  if (play === null) return null;
  if (play < before) throw new Error(`round ${round}: a card was played while the exchange was still on the table. ${told(seen)}`);
  return seen[play];
}

/** A player moves once the deal has landed and the exchange has left the felt; the state sentence says "your turn" before either. */
function settledTable(page: Page): Promise<boolean> {
  return page.evaluate(
    ({ sel, attr }) =>
      document.querySelector(sel)?.getAttribute(attr) === "false" &&
      document.querySelector('[data-testid="exchange-announce"]') === null,
    { sel: TABLE, attr: TABLE_DEALING }
  );
}

/**
 * The viewer passes whenever it may and otherwise leads its lowest legal single, so the bot plays
 * the round out fast. `driveGameToCompletion` searches every combination before it passes, which
 * takes a round past the budget of a spec playing three.
 */
async function playOn(page: Page, stop: () => Promise<boolean>): Promise<void> {
  const table = page.locator(TABLE);
  const pass = page.getByTestId("btn-passa");
  let last: string | null = null;
  let since = 0;
  let sinceReal = Date.now();
  while (!(await stop())) {
    await clearOpeningNotice(page);
    if (Date.now() - sinceReal > REAL_STALL_MS) {
      throw new Error(`the table sat ${REAL_STALL_MS} real ms on "${last ?? "no table"}". ${told((await edges(page)).seen)}`);
    }
    if ((await table.count()) === 0) {
      await jump(page, JUMP_MS);
      continue;
    }
    const now = await page.evaluate(() => performance.now());
    const desc = await table.getAttribute(TABLE_STATE, { timeout: 2_000 }).catch(() => null);
    if (desc !== last) {
      last = desc;
      since = now;
      sinceReal = Date.now();
    } else if (now - since > STALL_MS) {
      throw new Error(`the table sat ${STALL_MS} ms on "${desc}". ${told((await edges(page)).seen)}`);
    }
    const mine = desc?.startsWith(YOUR_TURN_PREFIX) ?? false;
    let acted = false;
    if (desc?.startsWith(EXCHANGE_GIVE_PREFIX)) {
      acted = await giveExchangeCard(page);
    } else if (mine && (await settledTable(page))) {
      if (await passIsOffered(pass, 1_000).catch(() => false)) {
        await tap(page, pass).catch(() => {});
      } else {
        await playAnyLegal(page);
      }
      acted = true;
    }
    await page
      .waitForFunction(
        ({ sel, attr, dealing, was, wake }) => {
          const table = document.querySelector(sel);
          if (table?.getAttribute(attr) !== was) return true;
          return wake && table?.getAttribute(dealing) === "false" && !document.querySelector('[data-testid="exchange-announce"]');
        },
        { sel: TABLE, attr: TABLE_STATE, dealing: TABLE_DEALING, was: desc, wake: mine && !acted },
        { timeout: 3_000, polling: FRAME_MS }
      )
      .catch(() => {});
  }
}

/**
 * Plays on until round `to` has seen its first play, holding each round from `from` to its gates.
 * `from` is the round of the page's first deal: a resumed table opens with none.
 */
export async function playRounds(page: Page, from: number, to: number): Promise<void> {
  let round = from;
  let last: number | null = null;
  await playOn(page, async () => {
    const at = await edges(page);
    // The app's boot and the lobby run at the machine's speed under a jumping clock, so no gate counts them.
    if (at.mounted === null) return false;
    for (let done; round <= to && (done = roundDone(at, round, round - from + 1, last ?? at.mounted)); round++) last = done.at;
    return round > to;
  });
}
