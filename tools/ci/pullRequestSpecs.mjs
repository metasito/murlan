/** The browser specs a pull request runs, by scopeOf.mjs's table; a push to main that reaches the browser runs them all. */
import { specsOf } from "./scopeOf.mjs";

/**
 * What a pull request that draws nothing new runs in a browser: a match played offline and online, each kind of screen
 * laid out once, input, accessibility and the first paint. About five minutes of specs in all. A spec
 * joins when it guards a journey none of these takes, and one that flakes leaves.
 */
export const SMOKE = Object.freeze([
  "a11yOverlays.spec.ts",
  "accountRecovery.spec.ts",
  "authFit.spec.ts",
  "browserErrors.spec.ts",
  "controlRail.spec.ts",
  "exchangeFit.spec.ts",
  "firstPaint.spec.ts",
  "handTapClick.spec.ts",
  "homeArena.spec.ts",
  "menuFit.spec.ts",
  "offlineMatch.spec.ts",
  "offlineResume.spec.ts",
  "online.spec.ts",
  "reconnect.spec.ts",
  "resultActions.spec.ts",
  "seatFans.spec.ts",
  "tableProportions.spec.ts",
  "tableRectsLeft.spec.ts",
  "tutorialSkip.spec.ts",
  "webFonts.spec.ts",
]);

/** For a change to the server alone, which moves no pixel: an account, a match online, and a dropped connection. */
export const SERVER_SMOKE = Object.freeze(["accountRecovery.spec.ts", "online.spec.ts", "reconnect.spec.ts"]);

/**
 * Every path may change what a player sees unless its row says less: of December's 58 pull request
 * commits red on a layout, input or speed spec, SMOKE alone was green on 34
 * (docs/research/2026-12-30-delivery-speed.md).
 * @param {string[]} specs relative to tests/e2e
 * @param {string[]} changed relative to the repository, ci.yml and package.json by their parts (scopeOf.mjs's `partsOf`)
 */
export function pullRequestSpecs(specs, changed) {
  /** @type {Set<string>} */
  const wanted = new Set();
  for (const file of changed) {
    const asks = specsOf(file);
    if (asks === "all") return specs;
    const names = asks === null ? [] : asks === "smoke" ? SMOKE : asks === "server" ? SERVER_SMOKE : asks === "itself" ? [file.slice("tests/e2e/".length)] : [asks];
    for (const name of names) wanted.add(name);
  }
  const chosen = specs.filter((f) => wanted.has(f));
  // A deleted spec leaves none, and the shard plan needs one even when no browser job runs.
  return chosen.length ? chosen : specs.filter((f) => SMOKE.includes(f));
}
