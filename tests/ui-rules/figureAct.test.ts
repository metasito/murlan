import { test } from "node:test";
import assert from "node:assert/strict";
import { actPose, ACTS } from "../../components/table/figureActModel.ts";

const AWAY = { left: { x: -1, y: 0 }, top: { x: 0, y: -1 }, right: { x: 1, y: 0 } };
const REST = { x: 0, y: 0, scale: 1, rot: 0 };

test("at a bomb the others wince and tilt away for a moment, its thrower smiles and stays upright, and both stand as they did", () => {
  for (const [side, away] of Object.entries(AWAY)) {
    const tilts = Array.from({ length: ACTS.recoil.moves }, (_, ms) => actPose("recoil", ms, away).rot);
    const most = tilts.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
    assert.ok(Math.abs(most) >= 6 && Math.abs(most) <= 8, `${side} tilts ${most}`);
    assert.equal(Math.sign(most), side === "left" ? -1 : 1);
    for (const act of ["recoil", "gloat"] as const) assert.deepEqual(actPose(act, ACTS[act].moves, away), REST);
    assert.ok(Array.from({ length: ACTS.gloat.moves }, (_, ms) => actPose("gloat", ms, away)).every((p) => p.rot === 0));
  }
  assert.deepEqual([ACTS.recoil.mood, ACTS.gloat.mood], ["sour", "glad"]);
});
