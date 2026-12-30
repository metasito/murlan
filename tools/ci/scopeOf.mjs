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
  /^(docs\/agents\/|docs\/app-store\/|docs\/(BUNDLE|PRIVACY|TERMS|GAME-RULES|GAME-DECISIONS|MAP|WEB-PERF|ARCHITECTURE|ARCHITECTURE-ONLINE|BRIEF|BETA-PLAYTEST|DISCONNECT-POLICY|DEPLOY-RUNBOOK)\.md$|docs\/adr\/.*\.md$|docs\/(?!research\/).*\.tsx?$|\.claude\/commands\/|CLAUDE\.md$|CONTEXT\.md$|README\.md$)/;

export const PROSE = /^(docs\/|\.claude\/)|\.md$/;

/**
 * Deliberately the loop's *tests* and not the loop: `scripts/contextSurface.mjs` imports
 * `loop-derive.mjs`, so the loop's source can stop the browser suite booting. Nothing imports a test.
 */
export const QUEUE_LOOP_TESTS = /^tools\/loop\/tests\//;

/**
 * What the loop's suite (docs/agents/loop-harness.md) asserts on beyond its own code: the protocol
 * files, `.claude/settings.json`'s hook paths, package.json's script names, and ci.yml, whose job
 * names `check-steps.mjs` pins each delegated step to. Derived by `tests/tooling/ciScope.test.ts`.
 */
export const HARNESS =
  /^(tools\/loop\/|scripts\/lib\/(entry|proc|blockingStdout|pathMappings)\.mjs$|scripts\/nodeTest\.mjs$|tools\/ci\/(preflightMemory|native-budget|results-writer|results-node-reporter|results-failures-reporter|e2e-budget|e2e-shard|e2ePortRange|e2eOwner)\.mjs$|tests\/helpers\/(importShellGuard\.ts|specifiers\.ts|processWorlds\.ts|filesRunReporter\.mjs|fileDeadline\.mjs|runWatch\.mjs|exitGuard\.mjs|exitWatch\.mjs|timeoutHeadroom\.mjs|timeoutHeadroomReporter\.mjs)$|docs\/agents\/|\.claude\/|CLAUDE\.md$|package\.json$|jest\.config\.js$|\.github\/workflows\/ci\.yml$)/;

/**
 * Read by no screen, no bundle and no server a browser meets: a change to these alone runs neither the
 * native suite, the browser suite nor the build. tools/ci/, ci.yml and the loop's own source
 * (playwright.config.ts imports it) reach those suites, and the server serves two of the docs, so none of them is here.
 */
export const BESIDE_THE_APP =
  /^(?!docs\/(PRIVACY|TERMS)\.md$)(?:(tests\/(tooling|ui-rules|engine|bots|model|server|integration|differential|soak)|tools\/loop\/tests|infra|docs|\.claude|\.githooks|\.maestro|\.impeccable)\/|(\.gitignore|skills-lock\.json|stryker\.config\.mjs|eslint\.(config\.js|guards\.cjs))$|scripts\/(ci|cloud-session|ios-device|play-check|setup|shot|toolchain)\.mjs$|\.github\/(?!workflows\/ci\.yml$|actions\/)|.*\.md$)/;

/** The server's own: no native test imports it (tests/tooling/ciScope.test.ts), and the browser suite plays against it. */
export const SERVER_ONLY = /^(server|migrations)\//;

/**
 * `scans` holds `docReferences.test.ts` and the other scans that list the repository from its
 * root: they reach every tracked path, so any change runs them.
 *
 * @param {string[]} changed
 * @returns {{app: boolean, served: boolean, screens: boolean, harness: boolean, scans: boolean}}
 */
export function scopeOf(changed) {
  const only = (/** @type {RegExp} */ re) => changed.length > 0 && changed.every((f) => re.test(f));
  const reaching = changed.filter((f) => !BESIDE_THE_APP.test(f));
  return {
    served: changed.length === 0 || reaching.length > 0,
    screens: changed.length === 0 || reaching.some((f) => !SERVER_ONLY.test(f)),
    app: changed.some((f) => ASSERTED_PROSE.test(f)) || !(only(PROSE) || only(QUEUE_LOOP_TESTS)),
    harness: changed.some((f) => HARNESS.test(f)),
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
  harness: (s) => s.harness,
  "harness-windows": (s) => s.harness,
  lint: (s) => s.app,
  browser: (s) => s.served,
  build: (s) => s.served,
});

/** @param {ReturnType<typeof scopeOf>} scope @returns {Record<string, boolean>} */
export const jobsOf = (scope) => Object.fromEntries(Object.entries(JOBS).map(([job, runs]) => [job, runs(scope)]));
