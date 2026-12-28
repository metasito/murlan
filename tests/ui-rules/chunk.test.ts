// A deferred chunk stays out of the first load: it is fetched when the page is
// idle, or at once when a player actually opens what is in it.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { chunk, lineClear, preloadAfter } from "../../lib/chunk.ts";

type IdleAsk = { run: () => void; timeout?: number; cancelled: boolean };
type IdleHost = {
  requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/** The page's idle time, handed over only when a test says so. */
function idleHost(t: TestContext): IdleAsk[] {
  const host = globalThis as IdleHost;
  const realAsk = host.requestIdleCallback;
  const realCancel = host.cancelIdleCallback;
  const asked: IdleAsk[] = [];
  host.requestIdleCallback = (run, options) => {
    asked.push({ run, timeout: options?.timeout, cancelled: false });
    return asked.length;
  };
  host.cancelIdleCallback = (id) => {
    if (asked[id - 1]) asked[id - 1].cancelled = true;
  };
  t.after(() => {
    if (realAsk) host.requestIdleCallback = realAsk;
    else delete host.requestIdleCallback;
    if (realCancel) host.cancelIdleCallback = realCancel;
    else delete host.cancelIdleCallback;
  });
  return asked;
}

test("creating a chunk downloads nothing; idle time fetches it, by a deadline", async (t) => {
  const idle = idleHost(t);
  let downloads = 0;
  const wanted = chunk(async () => ({ n: ++downloads }));
  assert.equal(downloads, 0, "the chunk competed with the first load");
  assert.equal(wanted.current(), null);
  assert.equal(idle.length, 1);
  assert.equal(idle[0].timeout, 2_000, "a busy page never preloads it");
  idle[0].run();
  assert.deepEqual(await wanted.load(), { n: 1 });
  assert.deepEqual(wanted.current(), { n: 1 });
  assert.equal(downloads, 1, "asking after the preload fetched it again");
});

test("opening what is in a chunk fetches it at once and calls the preload off", async (t) => {
  const idle = idleHost(t);
  let downloads = 0;
  const wanted = chunk(async () => ({ n: ++downloads }));
  assert.equal(downloads, 0);
  assert.deepEqual(await wanted.load(), { n: 1 });
  assert.equal(idle[0].cancelled, true, "the preload was left to fire anyway");
  idle[0].run();
  assert.equal(downloads, 1);
});

test("a preload that fails leaves the next opening to ask again", async (t) => {
  const idle = idleHost(t);
  let downloads = 0;
  const wanted = chunk(async () => {
    downloads += 1;
    if (downloads === 1) throw new Error("no line");
    return { n: downloads };
  });
  idle[0].run();
  await assert.rejects(wanted.load(), /no line/);
  assert.deepEqual(await wanted.load(), { n: 2 });
  assert.deepEqual(wanted.current(), { n: 2 });
});

/** A page with no idle callbacks: the preload falls back to a timer. */
function noIdleHost(t: TestContext) {
  const host = globalThis as IdleHost;
  const realAsk = host.requestIdleCallback;
  const realCancel = host.cancelIdleCallback;
  delete host.requestIdleCallback;
  delete host.cancelIdleCallback;
  t.after(() => {
    if (realAsk) host.requestIdleCallback = realAsk;
    if (realCancel) host.cancelIdleCallback = realCancel;
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
}

test("without idle callbacks the preload waits out the same deadline on a timer", async (t) => {
  noIdleHost(t);
  let downloads = 0;
  const wanted = chunk(async () => ({ n: ++downloads }));
  t.mock.timers.tick(1_999);
  assert.equal(downloads, 0, "the chunk competed with the first load");
  t.mock.timers.tick(1);
  assert.deepEqual(await wanted.load(), { n: 1 });
  assert.equal(downloads, 1);
});

test("opening a chunk calls its timer preload off too", async (t) => {
  noIdleHost(t);
  let downloads = 0;
  const wanted = chunk(async () => ({ n: ++downloads }));
  assert.deepEqual(await wanted.load(), { n: 1 });
  t.mock.timers.tick(10_000);
  assert.equal(downloads, 1);
});

test("a preload waits for what must be on the line first, and opening it does not", async (t) => {
  const idle = idleHost(t);
  let clear!: () => void;
  const made = { waits: 0, opened: 0 };
  chunk(async () => ({ n: ++made.waits }));
  const opened = chunk(async () => ({ n: ++made.opened }));
  preloadAfter(new Promise<void>((resolve) => (clear = resolve)));
  idle.splice(0).forEach(({ run }) => run());
  await opened.load();
  assert.deepEqual(made, { waits: 0, opened: 1 });
  clear();
  await lineClear();
  idle.forEach(({ run }) => run());
  assert.deepEqual(made, { waits: 1, opened: 1 });
});
