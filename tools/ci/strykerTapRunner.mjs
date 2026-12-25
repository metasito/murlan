// Stryker's tap runner, with the initial run spread over `concurrency` test files at a time. Stock, it runs
// them one by one before the first mutant, in every shard. Mutants already run that many at once.
import { INSTRUMENTER_CONSTANTS } from "@stryker-mutator/api/core";
import { PluginKind, commonTokens, declareFactoryPlugin, tokens } from "@stryker-mutator/api/plugin";
import { DryRunStatus, TestStatus } from "@stryker-mutator/api/test-runner";
import { TapTestRunner } from "@stryker-mutator/tap-runner";

export class ParallelTapRunner extends TapTestRunner {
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
    const ran = testFiles.flatMap((file) => results.get(file) ?? []);
    return {
      status: DryRunStatus.Complete,
      tests: ran.flatMap((r) => r.tests),
      mutantCoverage: { static: {}, perTest: Object.assign({}, ...ran.map((r) => r.mutantCoverage.perTest)) },
    };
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
