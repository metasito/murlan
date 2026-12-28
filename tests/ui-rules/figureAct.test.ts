import { test } from "node:test";
import assert from "node:assert/strict";
import { actAtLanding, actPose, ACTS, glance } from "../../components/table/figureActModel.ts";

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

test("a play leans its own figure towards the table and home, and nobody else's", () => {
  const mine = { by: 2, struck: -1, tier: "single", goingOut: false, catchUp: false } as const;
  assert.equal(actAtLanding(mine, 2, false), "puts");
  assert.equal(actAtLanding(mine, 1, false), null);
  for (const [side, away] of Object.entries(AWAY)) {
    const poses = Array.from({ length: ACTS.puts.moves }, (_, ms) => actPose("puts", ms, away));
    assert.ok(poses.every((p) => p.x * away.x <= 0 && p.y * away.y <= 0), `${side} leans away from the table`);
    assert.ok(poses.some((p) => Math.hypot(p.x, p.y) > 5), `${side} does not move`);
    assert.deepEqual(actPose("puts", ACTS.puts.moves, away), REST);
  }
  assert.equal(ACTS.puts.mood, "calm");
});

test("a seat smiles as its last but one card lands, hops as it goes out, and neither while the table catches up", () => {
  const mine = { by: 2, struck: -1, tier: "pair", goingOut: false, catchUp: false } as const;
  assert.equal(actAtLanding(mine, 2, true), "gloat");
  assert.equal(actAtLanding({ ...mine, goingOut: true }, 2, false), "hop");
  assert.equal(actAtLanding({ ...mine, goingOut: true, catchUp: true }, 2, false), null);
  assert.equal(actAtLanding({ ...mine, tier: "bomb" }, 0, false), "recoil");
});

test("a seat whose high card is beaten flinches, less than from a bomb, and no other does", () => {
  const over = { by: 2, struck: 3, tier: "single", goingOut: false, catchUp: false } as const;
  assert.deepEqual([0, 1, 2, 3].map((seat) => actAtLanding(over, seat, false)), [null, null, "puts", "flinch"]);
  assert.equal(actAtLanding({ ...over, tier: "bomb" }, 3, false), "recoil");
  const far = (act: "flinch" | "recoil") => Math.max(...Array.from({ length: ACTS[act].moves }, (_, ms) => actPose(act, ms, AWAY.right).x));
  assert.ok(far("flinch") > 4 && far("flinch") < far("recoil"));
  assert.equal(ACTS.flinch.mood, "calm");
});

test("a figure looks to the seat that is on move and down at the play on its own turn, a small way", () => {
  assert.ok(glance("left", "right").x > 7 && glance("right", "left").x < -7);
  assert.ok(glance("left", "top").y < 0 && glance("left", "bottom").y > 0);
  assert.ok(glance("top", "bottom").y > 1 && Math.abs(glance("top", "pile").x) < 0.01);
  for (const side of ["left", "top", "right"] as const) {
    assert.deepEqual(glance(side, side), glance(side, "pile"));
    for (const at of ["left", "top", "right", "bottom", "pile"] as const) assert.ok(Math.abs(glance(side, at).x) <= 8 && Math.abs(glance(side, at).y) <= 3.401);
  }
});
