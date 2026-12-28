// Stryker's tap runner, less the waiting. Stock, it runs the initial run's files one by one in every shard,
// and each mutant's in the order of their names, server boots before unit tests.
import { readFileSync } from "node:fs";
import path from "node:path";
import { INSTRUMENTER_CONSTANTS } from "@stryker-mutator/api/core";
import { PluginKind, commonTokens, declareFactoryPlugin, tokens } from "@stryker-mutator/api/plugin";
import { DryRunStatus, TestStatus } from "@stryker-mutator/api/test-runner";
import { TapTestRunner } from "@stryker-mutator/tap-runner";
import { mutantKey } from "./mutation.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

/**
 * `files` as this mutant should meet them: less those that passed it last time, its last killer first. The
 * order picks which failure is met first, never whether one is; with nothing left to run, every file runs.
 * @param {string[]} files
 * @param {{ killer?: string, passed?: string[] }} [hint]
 */
export function orderFor(files, { killer = "", passed = [] } = {}) {
  const due = files.filter((file) => !passed.includes(file));
  const left = due.length > 0 ? due : files;
  return left.includes(killer) ? [killer, ...left.filter((file) => file !== killer)] : [...left];
}

export class ParallelTapRunner extends TapTestRunner {
  /** hintsFor's (mutation.mjs), only where the workflow names them: a file left by an older run would skip tests unasked. */
  hints = process.env.MUTATION_HINTS ? JSON.parse(readFileSync(process.env.MUTATION_HINTS, "utf8")) : {};

  mutantRun(options) {
    const { fileName, location, ...mutant } = options.activeMutant;
    const file = path.relative(repoRoot, fileName).split(path.sep).join("/");
    // Stryker counts lines and columns from 0 here and from 1 in its report.
    const from1 = ({ line, column }) => ({ line: line + 1, column: column + 1 });
    const key = mutantKey(file, { ...mutant, location: { start: from1(location.start), end: from1(location.end) } });
    return super.mutantRun({ ...options, testFilter: orderFor(options.testFilter ?? this.testFiles, this.hints[key]) });
  }

  async dryRun(options) {
    const { disableBail } = options;
    const testFiles = options.testFiles?.length ? options.testFiles : this.testFiles;
    const results = new Map();
    const queue = [...testFiles];
    let stopped = null;
    const worker = async () => {
      for (let file = queue.shift(); file !== undefined && !stopped; file = queue.shift()) {
        const result = await this.run({ disableBail, dryRun: true }, [file]);
        results.set(file, result);
        if (result.status !== DryRunStatus.Complete) stopped = result;
        else if (!disableBail && result.tests.some((t) => t.status !== TestStatus.Success)) queue.length = 0;
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.options.concurrency) }, worker));
    if (stopped) return stopped;
    // Stryker hands each mutant its covering files in the order of this coverage: the cheapest first.
    const cost = (run) => run.tests.reduce((sum, t) => sum + t.timeSpentMs, 0);
    const ran = [...results.values()].sort((a, b) => cost(a) - cost(b));
    return {
      status: DryRunStatus.Complete,
      tests: ran.flatMap((r) => r.tests),
      mutantCoverage: { static: {}, perTest: Object.assign({}, ...ran.map((r) => r.mutantCoverage.perTest)) },
    };
  }

  /** Stock, a report cut short of its plan reads as a red file with no reason given: it holds no failed test to name. */
  tapResultToTestResult(testFile, read, timeSpentMs) {
    const ran = super.tapResultToTestResult(testFile, read, timeSpentMs);
    if (read.result.ok || read.failedTests.length > 0) return ran;
    const why = read.result.failures.map((failure) => failure.tapError).join(", ");
    return { ...ran, failureMessage: `no test failed; its report does not add up (${why}) after ${read.result.count} tests` };
  }

  /** Times the whole process: the stock figure leaves its start out, trusting the overhead a parallel run cannot report. */
  async runFile(testFile, testOptions) {
    const before = performance.now();
    const ran = await super.runFile(testFile, testOptions);
    return { ...ran, testResult: { ...ran.testResult, timeSpentMs: performance.now() - before } };
  }
}

createParallelTapRunner.inject = tokens(commonTokens.injector);
function createParallelTapRunner(injector) {
  return injector.provideValue("globalNamespace", INSTRUMENTER_CONSTANTS.NAMESPACE).injectClass(ParallelTapRunner);
}

export const strykerPlugins = [declareFactoryPlugin(PluginKind.TestRunner, "murlan-tap", createParallelTapRunner)];
