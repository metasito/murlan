/**
 * Which suites a change set runs, as a pure decision: tools/ci/scope.mjs reads the change set for
 * ci.yml's scope job, and the base's tools/ci/test-verdict.mjs holds the run to it. It imports
 * nothing, so the verdict can run it from a `git archive` of tools/ci alone.
 *
 * Every rule is an allowlist of what may skip, so a path no rule names runs the suite.
 */

/**
 * Prose the suite asserts *on* is not prose to this decision: `rulesAreSingleSourced.test.ts`
 * reads RULES.md, CLAUDE.md, the command files and docs/agents/, and `docs/**` TypeScript outside
 * `docs/research/` is in tsconfig.json. Derived by `tests/tooling/ciScope.test.ts`, which reds on a path it misses.
 */
export const ASSERTED_PROSE =
  /^(docs\/agents\/|store\/|website\/|legal\/|docs\/MAP\.md$|docs\/(product|engineering|operations|adr)\/.*\.md$|docs\/(?!research\/).*\.tsx?$|\.claude\/commands\/|CLAUDE\.md$|CONTEXT\.md$|README\.md$)/;

export const PROSE = /^(docs\/|store\/|website\/|\.claude\/)|\.md$/;

/**
 * Read by no screen, no bundle and no server a browser meets: a change to these alone runs neither the
 * native suite, the browser suite nor the build. tools/ci/ and ci.yml
 * reach those suites, and the server serves legal/, so none of them is here.
 */
export const BESIDE_THE_APP =
  /^(?!legal\/)(?:(tests\/(tooling|ui-rules|engine|bots|model|server|integration|differential|soak)|tools\/(agent|audit|release)|scripts\/(art|bench|fonts|sounds|store)|infra|docs|store|website|\.claude|\.githooks|\.maestro|\.impeccable)\/|deploy\/(?!runtime\.json$)|(\.gitignore|\.gitleaks\.toml|\.squawk\.toml|\.mcp\.json|\.dockerignore|\.easignore|Dockerfile|skills-lock\.json|config\/stryker\.config\.mjs|eslint\.config\.js)$|scripts\/(ci|cloud-session|dev\/ios-device|dev\/play-check|setup|shot|toolchain)\.mjs$|scripts\/build\/ios-store\.sh$|\.github\/(?!workflows\/ci\.yml$|actions\/)|.*\.md$)/;

/** The server's own: no native test imports it (tests/tooling/ciScope.test.ts), and the browser suite plays against it. */
export const SERVER_ONLY = /^(server|migrations)\//;

/**
 * `scans` holds `docReferences.test.ts` and the other scans that list the repository from its
 * root: they reach every tracked path, so any change runs them.
 *
 * @param {string[]} changed
 * @returns {{app: boolean, served: boolean, screens: boolean, scans: boolean}}
 */
export function scopeOf(changed) {
  const only = (/** @type {RegExp} */ re) => changed.length > 0 && changed.every((f) => re.test(f));
  const reaching = changed.filter((f) => !BESIDE_THE_APP.test(f));
  return {
    served: changed.length === 0 || reaching.length > 0,
    screens: changed.length === 0 || reaching.some((f) => !SERVER_ONLY.test(f)),
    app: changed.some((f) => ASSERTED_PROSE.test(f)) || !only(PROSE),
    scans: changed.length > 0,
  };
}

/**
 * The one map from a scope to the jobs it runs: ci.yml's scope job prints it as `jobs`, each job's
 * `if:` reads its own key (tests/tooling/ciScope.test.ts), and the base's verdict holds a skipped
 * job to the base's copy.
 * @type {Readonly<Record<string, (scope: ReturnType<typeof scopeOf>) => boolean>>}
 */
export const JOBS = Object.freeze({
  verify: (s) => s.app || s.scans,
  native: (s) => s.screens,
  lint: (s) => s.app,
  browser: (s) => s.served,
  build: (s) => s.served,
});

/** @param {ReturnType<typeof scopeOf>} scope @returns {Record<string, boolean>} */
export const jobsOf = (scope) => Object.fromEntries(Object.entries(JOBS).map(([job, runs]) => [job, runs(scope)]));
