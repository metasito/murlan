// Every `node --test … --test-force-exit` in the repo runs as `node tools/ci/nodeTest.mjs …`, so these
// flags have one owner (tests/tooling/testHangs.test.ts fails a call site that skips it).
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { relay } from "../../scripts/lib/proc.mjs";

/**
 * --test-force-exit ends each file with process.exit, which on Node 24 joins V8's compiler threads
 * without the main thread collecting again: a background compile job waiting on a collection then
 * hangs the exit forever, after it has already stopped the file deadline's worker (#1590).
 */
export const NO_BACKGROUND_JIT = ["--no-concurrent-recompilation", "--no-concurrent-sparkplug"];

/** Every process --test-force-exit ends needs this, or the tail of its report can be lost. */
export const BLOCKING_STDOUT = ["--import", new URL("../../scripts/lib/blockingStdout.mjs", import.meta.url).href];

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  relay(process.execPath, [...NO_BACKGROUND_JIT, ...BLOCKING_STDOUT, ...process.argv.slice(2)]);
}
