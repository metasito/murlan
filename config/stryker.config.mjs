// Mutation testing on demand (.github/workflows/mutation.yml): a measurement, never a gate.
import { readdirSync } from "node:fs";
import path from "node:path";
import { BLOCKING_STDOUT, NO_BACKGROUND_JIT } from "../tools/ci/nodeTest.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

export const TEST_DIRS = ["tests/engine", "tests/bots", "tests/server"];

/**
 * Kept out of the run because they call git, which the sandbox is not a checkout of, or read source
 * text, which is instrumented there: a scan's kill is a false kill. Static on purpose, never "whatever
 * failed the dry run" — tests/tooling/mutationScans.test.ts proves every entry scans.
 */
export const SCANS = [
  "tests/bots/botFillScan.test.ts",
  "tests/bots/botPersonalitiesScan.test.ts",
  "tests/engine/dealScan.test.ts",
  "tests/engine/matchStateScan.test.ts",
  "tests/engine/sharedGameFlowScan.test.ts",
  "tests/integration/gameplayScan.test.ts",
  "tests/server/activeGameStoreScan.test.ts",
  "tests/server/dbRoles.test.ts",
  "tests/server/dbTlsScan.test.ts",
  "tests/server/deployRuntime.test.ts",
  "tests/server/historyBound.test.ts",
  "tests/server/inFlightScan.test.ts",
  "tests/server/inboundTextScan.test.ts",
  "tests/server/shutdownReset.test.ts",
  "tests/server/layering.test.ts",
  "tests/server/legalPages.test.ts",
  "tests/server/shutdownBudget.test.ts",
  "tests/server/logRedactionScan.test.ts",
  "tests/server/noEnvReadAtImport.test.ts",
  "tests/server/passwordHashScan.test.ts",
  "tests/server/pgConnections.test.ts",
  "tests/server/presenceScan.test.ts",
  "tests/server/productionInstall.test.ts",
  "tests/server/protocolEvents.test.ts",
  "tests/server/protocolVersion.test.ts",
  "tests/server/rateLimiterFactory.test.ts",
  "tests/server/rejoinCodesClassified.test.ts",
  "tests/server/rejoinFailure.test.ts",
  "tests/server/retentionOffWritePath.test.ts",
  "tests/server/migrations.test.ts",
  "tests/server/seatAllocationScan.test.ts",
  "tests/server/secrets.test.ts",
  "tests/server/seating.test.ts",
  "tests/server/serverLoadable.test.ts",
  "tests/server/sessionRevocation.test.ts",
  "tests/server/socketErrorLogging.test.ts",
  "tests/server/socketEvents.test.ts",
  "tests/server/storeScriptsScan.test.ts",
  "tests/server/storedShapeVersions.test.ts",
  "tests/server/tableOwnershipScan.test.ts",
  "tests/server/tableRuntimeScan.test.ts",
  "tests/server/testOnlyEnvScan.test.ts",
  "tests/server/transactionScan.test.ts",
  "tests/server/usernameRule.test.ts",
];

/**
 * Behaviour tests of mutated code that live outside TEST_DIRS, named one by one: the dirs they sit in
 * hold mostly scans. tests/tooling/mutationScans.test.ts proves each exists and does not scan.
 * The tests/integration files boot the server and so reach server/game, some of it (the Postgres-only stores)
 * nowhere else; they need DATABASE_URL, which .github/workflows/mutation.yml provides.
 */
export const EXTRA_TESTS = [
  "tests/ui-rules/scorePillStandings.test.ts",
  "tests/integration/abandonedGames.test.ts",
  "tests/integration/abandonmentRecord.test.ts",
  "tests/integration/accountDeletionMidRound.test.ts",
  "tests/integration/disposeTombstone.test.ts",
  "tests/integration/friendRecord.test.ts",
  "tests/integration/gameplay.test.ts",
  "tests/integration/intentAcknowledged.test.ts",
  "tests/integration/ladderAndReplay.test.ts",
  "tests/integration/lobbyGrace.test.ts",
  "tests/integration/lockHolder.test.ts",
  "tests/integration/openingGraceTimesOut.test.ts",
  "tests/integration/ownerEpoch.test.ts",
  "tests/integration/playerRecords.test.ts",
  "tests/integration/reconnect.test.ts",
  "tests/integration/rematch.test.ts",
  "tests/integration/replayIdentity.test.ts",
  "tests/integration/retentionBatches.test.ts",
  "tests/integration/roomLifecycleRaces.test.ts",
  "tests/integration/roundResults.test.ts",
  "tests/integration/sessionReplaced.test.ts",
  "tests/integration/shutdownHandOff.test.ts",
  "tests/integration/spectator.test.ts",
  "tests/integration/staleRoomPrune.test.ts",
  "tests/integration/stateRedelivered.test.ts",
  "tests/integration/stats.test.ts",
  "tests/integration/takeoverSerialised.test.ts",
  "tests/integration/teamsOnline.test.ts",
  "tests/integration/turnDeadline.test.ts",
];

export const testFiles = [
  ...TEST_DIRS.flatMap((dir) =>
    readdirSync(path.join(ROOT, dir))
      .filter((name) => name.endsWith(".test.ts"))
      .map((name) => `${dir}/${name}`),
  ),
  ...EXTRA_TESTS,
]
  .filter((file) => !SCANS.includes(file))
  .sort();

export const MUTATE = ["lib/game/**/*.ts", "server/game/**/*.ts"];

/**
 * The tap runner spawns `node <these>` per test file and parses its stdout. Node prints the spec
 * reporter on a pipe, which parses as no test at all, and a file that keeps a handle open never exits.
 */
export const nodeArgs = [...NO_BACKGROUND_JIT, ...BLOCKING_STDOUT, "--test-force-exit", "--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"];

export default {
  testRunner: "murlan-tap",
  plugins: ["@stryker-mutator/*", path.join(ROOT, "tools/ci/strykerTapRunner.mjs")],
  // Stryker adds the initial run's overhead to every mutant's limit, and the parallel run reports none;
  // it was 112 s run one file at a time. A shorter limit would file a slow survivor as caught.
  timeoutMS: 120_000,
  tap: { testFiles, nodeArgs },
  mutate: MUTATE,
  coverageAnalysis: "perTest",
  // Scoped to what is mutated: the default reaches public/index.html, where Stryker's Babel 8 meets
  // babel-preset-expo's Babel 7.
  disableTypeChecks: "{lib/game,server/game}/**/*.ts",
  reporters: ["clear-text", "json", "progress-append-only"],
  clearTextReporter: { logTests: false },
  ignorePatterns: ["/ios", "/android", "/assets", "/reports"],
  concurrency: 4,
  dryRunTimeoutMinutes: 20,
  tempDirName: ".stryker-tmp",
  incrementalFile: "reports/stryker-incremental.json",
};
