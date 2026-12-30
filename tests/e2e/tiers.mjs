// Which run a spec file belongs to. NIGHTLY is the filename suffix; every other spec runs on each
// push to main, and SMOKE's also on every pull request.
import { scopeOf } from "../../tools/ci/scopeOf.mjs";

/** Report-only, out of ci.yml: the parity and pixel specs, run by playwright.parity.config.ts. */
export const NIGHTLY = /\.nightly\.spec\.ts$/;
/** Recorded only by playwright.perf.config.ts. */
export const PERF = /(^|\/)webPerf\.spec\.ts$/;
/** Playwright's default testMatch. */
export const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/;

/**
 * What ci.yml's browser suite holds: Playwright's default match minus NIGHTLY and PERF.
 * @param {string} file
 */
export const prSpec = (file) => SPEC.test(file) && !NIGHTLY.test(file) && !PERF.test(file);

/**
 * What every pull request runs in a browser: a match played offline and online, each kind of screen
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
  "resultActions.spec.ts",
  "seatFans.spec.ts",
  "tableProportions.spec.ts",
  "tableRectsLeft.spec.ts",
  "tutorialSkip.spec.ts",
  "webFonts.spec.ts",
]);

/** What every spec stands on: a change here is a change to each of them. */
const SHARED = (/** @type {string} */ f) => f === "package-lock.json" || f === "scripts/e2e-server.mjs" || /^tests\/(helpers\/(tableScenes|phoneTable|uniqueUsername|drawnFit)\.ts$|support\/)/.test(f) || (f.startsWith("tests/e2e/") && !SPEC.test(f) && f !== "tests/e2e/timings.json");

/** SMOKE for a change to the server alone, which moves no pixel: an account, a match online, and a dropped connection. */
export const SERVER_SMOKE = Object.freeze(["accountRecovery.spec.ts", "online.spec.ts", "reconnect.spec.ts"]);

/**
 * The specs a pull request runs: SMOKE (or SERVER_SMOKE) and the ones it touches, or all when it touches what they share.
 * @param {string[]} specs relative to tests/e2e
 * @param {string[]} changed relative to the repository
 */
export function pullRequestSpecs(specs, changed) {
  if (changed.some(SHARED)) return specs;
  const smoke = scopeOf(changed).screens ? SMOKE : SERVER_SMOKE;
  return specs.filter((f) => smoke.includes(f) || changed.includes(`tests/e2e/${f}`));
}
