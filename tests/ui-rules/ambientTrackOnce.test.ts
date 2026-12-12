// tests/ui-rules/ambientTrackOnce.test.ts — the drift check of an ambient track is one hook's, and the fans' gloss memo compares by field.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { componentSources } from "../helpers/sourceScan.ts";
import { sameGloss } from "../../components/table/sameGloss.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const HOOK = "components/table/useAmbientTrack.ts";

/** The files whose source runs a `setInterval` at `DRIFT_CHECK_MS`. */
function driftIntervals(sources: [string, string][]): string[] {
  return sources.filter(([, src]) => /setInterval\([\s\S]*?DRIFT_CHECK_MS\s*\)/.test(src)).map(([file]) => file);
}

test("the drift interval is started in the one hook, and nowhere else", () => {
  assert.deepEqual(driftIntervals(componentSources(root)), [HOOK]);
});

test("the scan sees a second copy (planted)", () => {
  const planted: [string, string][] = [[HOOK, "setInterval(() => 1, DRIFT_CHECK_MS);"], ["components/table/other.tsx", "const c = setInterval(() => {\n}, DRIFT_CHECK_MS);"]];
  assert.deepEqual(driftIntervals(planted), [HOOK, "components/table/other.tsx"]);
});

test("FanGloss and EndB both call the hook", () => {
  for (const file of ["components/table/FanGloss.tsx", "components/table/feltEndB.tsx"]) assert.match(readFileSync(path.join(root, file), "utf8"), /useAmbientTrack\(/, file);
});

test("FanGloss does not compare through JSON.stringify", () => {
  assert.doesNotMatch(readFileSync(path.join(root, "components/table/FanGloss.tsx"), "utf8"), /JSON\.stringify/);
  assert.doesNotMatch(readFileSync(path.join(root, "components/table/sameGloss.ts"), "utf8"), /JSON\.stringify/);
});

const tracks = { get: () => 1 };
const onCover = () => {};
const props = () => ({
  tracks,
  onCover,
  felt: { sx: 1, sy: 1, s: 1.4, kickAt: { x: 1, y: 2 }, shakeAt: { x: 3, y: 4 } },
  drawn: [{ cx: 1, cy: 2, w: 3, h: 4, rot: 5, back: true, lift: 0, glow: 0 }],
  cards: [{ x: 1, y: 2, rot: 3 }],
  box: { w: 10, h: 20 },
  backScale: 1,
  tilt: { position: "absolute", transform: [{ perspective: 800 }, { rotate: "90deg" }], transformOrigin: [1, 2, 0] },
});

test("sameGloss: equal values in fresh objects are the same", () => {
  assert.equal(sameGloss(props(), props()), true);
});

test("sameGloss: a changed field anywhere is a change", () => {
  const edits: ((p: ReturnType<typeof props>) => void)[] = [
    (p) => { p.felt.kickAt.y = 9; },
    (p) => { p.drawn[0]!.rot = 6; },
    (p) => { p.drawn.push({ ...p.drawn[0]! }); },
    (p) => { p.cards[0]!.x = 2; },
    (p) => { p.box.h = 21; },
    (p) => { p.backScale = 2; },
    (p) => { (p.tilt.transform[1] as { rotate: string }).rotate = "180deg"; },
    (p) => { p.tilt.transformOrigin[2] = 1; },
    (p) => { (p as { tracks: object }).tracks = { get: () => 1 }; },
    (p) => { (p as { onCover: () => void }).onCover = () => {}; },
  ];
  for (const [i, edit] of edits.entries()) {
    const b = props();
    edit(b);
    assert.equal(sameGloss(props(), b), false, `edit ${i}`);
  }
});

test("sameGloss: a key that is missing or undefined on one side differs, and key order does not matter", () => {
  const a = props();
  assert.equal(sameGloss(a, { ...a, extra: 1 } as never), false);
  assert.equal(sameGloss({ ...a, felt: { sx: 1, s: 2 } }, { ...a, felt: { s: 2, sx: 1 } }), true);
  assert.equal(sameGloss({ ...a, x: 1 }, { ...a, x: undefined }), false);
});
