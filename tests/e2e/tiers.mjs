// Which run a spec file belongs to. NIGHTLY is the filename suffix; every other spec runs on each push to
// main that reaches the browser. The ones a pull request runs are tools/ci/pullRequestSpecs.mjs's.

/** Report-only, out of ci.yml: the parity and pixel specs, run by playwright.parity.config.ts. */
export const NIGHTLY = /\.nightly\.spec\.ts$/;
/** Recorded only by playwright.perf.config.ts. */
export const PERF = /(^|\/)webPerf\.spec\.ts$/;
/** Playwright's default testMatch. */
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/;

/**
 * What ci.yml's browser suite holds: Playwright's default match minus NIGHTLY and PERF.
 * @param {string} file
 */
export const prSpec = (file) => SPEC.test(file) && !NIGHTLY.test(file) && !PERF.test(file);
