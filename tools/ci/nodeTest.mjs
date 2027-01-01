// Every `node --test … --test-force-exit` in the repo runs as `node tools/ci/nodeTest.mjs …`, so these
// flags have one owner (tests/tooling/testHangs.test.ts fails a call site that skips it).
import os from "node:os";
import path from "node:path";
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

/**
 * Where node keeps what it compiled, for every file and every server a test starts: each is a process that otherwise
 * strips and compiles the same modules again. Node checks an entry against its source, so a stale one is never used.
 */
const COMPILE_CACHE = path.join(os.tmpdir(), "murlan-compile-cache");

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  process.env.NODE_COMPILE_CACHE ??= COMPILE_CACHE;
  relay(process.execPath, [...NO_BACKGROUND_JIT, ...BLOCKING_STDOUT, ...process.argv.slice(2)]);
}
