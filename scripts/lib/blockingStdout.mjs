// --test-force-exit exits a test file's process once its report is handed to stdout, not once the
// pipe to the runner has taken it: a runner slow to read lost the report's tail, the last failures'
// names with it. A blocking write cannot be left queued.
// A file run by `node --test` carries the env; one the mutation run spawns by itself only names its reporter.
if (process.env.NODE_TEST_CONTEXT || process.execArgv.includes("--test-reporter=tap")) process.stdout._handle?.setBlocking?.(true);
