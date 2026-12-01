// tests/ui-rules/bakeContext.test.ts — the web felt's bakes hold one WebGL context open, however
// often the window resizes or the lamp moves, where Skia's own offscreen surface holds one a bake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { oneContext, type ContextKit } from "../../components/table/bakeContext.ts";

const require = createRequire(import.meta.url);

/** Chromium's cap on live WebGL contexts: past it, the page loses its oldest. */
const CHROMIUM_CONTEXTS = 16;
const BAKES = CHROMIUM_CONTEXTS + 4;

interface FakeCanvas {
  handle: number;
  getContext(kind: string): { isContextLost(): boolean } | null;
}

/** A CanvasKit that counts the WebGL contexts it holds open, as Chromium counts them against its cap. */
function fakeKit({ opens = true, grs = true } = {}) {
  const live = new Set<number>();
  const lost = new Set<number>();
  const abandoned: number[] = [];
  const drawnOn: number[] = [];
  let next = 1;
  const kit = {
    GetWebGLContext(canvas: FakeCanvas) {
      if (!opens) return 0;
      canvas.handle = next++;
      live.add(canvas.handle);
      return canvas.handle;
    },
    MakeWebGLContext(handle: number) {
      if (!grs) return null;
      return { handle, delete() {}, releaseResourcesAndAbandonContext: () => abandoned.push(handle) };
    },
    MakeRenderTarget(gr: { handle: number }, width: number, height: number) {
      drawnOn.push(gr.handle);
      return { width, height, dispose() {}, delete() {} };
    },
    deleteContext: (handle: number) => live.delete(handle),
  };
  const canvas = (): FakeCanvas => ({
    handle: 0,
    getContext(this: FakeCanvas) {
      const handle = this.handle;
      return handle ? { isContextLost: () => lost.has(handle) } : null;
    },
  });
  return { kit, ck: kit as unknown as ContextKit, canvas: canvas as unknown as () => OffscreenCanvas, live, lost, abandoned, drawnOn };
}

test("Skia's own web offscreen surface holds a WebGL context open per bake, past Chromium's cap", (t) => {
  const { JsiSkSurfaceFactory } = require("@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkSurfaceFactory");
  const { kit, canvas, live } = fakeKit();
  const g = globalThis as { OffscreenCanvas?: unknown };
  g.OffscreenCanvas = function () {
    return canvas();
  };
  t.after(() => delete g.OffscreenCanvas);
  const factory = new JsiSkSurfaceFactory(kit);
  for (let i = 0; i < BAKES; i++) factory.MakeOffscreen(100 + i, 50).dispose();
  assert.equal(live.size, BAKES);
  assert.ok(live.size > CHROMIUM_CONTEXTS);
});

test("every bake draws on one WebGL context", () => {
  const { ck, canvas, live, drawnOn } = fakeKit();
  const target = oneContext(ck, canvas);
  for (let i = 0; i < BAKES; i++) assert.ok(target(100 + i, 50 + i), `bake ${i} made no surface`);
  assert.equal(live.size, 1);
  assert.equal(drawnOn.length, BAKES);
  assert.deepEqual(new Set(drawnOn), live);
});

test("a lost context is let go, and one opened in its place", () => {
  const { ck, canvas, live, lost, abandoned, drawnOn } = fakeKit();
  const target = oneContext(ck, canvas);
  target(10, 10);
  const [first] = live;
  lost.add(first);
  target(10, 10);
  target(10, 10);
  assert.deepEqual(abandoned, [first]);
  assert.equal(live.size, 1);
  assert.ok(!live.has(first));
  assert.deepEqual(drawnOn.slice(1), [...live, ...live]);
});

test("where no context opens, no surface is made and none is left open", () => {
  for (const options of [{ opens: false }, { grs: false }]) {
    const { ck, canvas, live, drawnOn } = fakeKit(options);
    const target = oneContext(ck, canvas);
    assert.equal(target(10, 10), null);
    assert.equal(target(10, 10), null);
    assert.equal(live.size, 0, JSON.stringify(options));
    assert.equal(drawnOn.length, 0);
  }
});
