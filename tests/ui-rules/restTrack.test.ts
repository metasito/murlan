// tests/ui-rules/restTrack.test.ts — when the lamp is at rest, and that the felt's baked sway is held to the rig through stalls
// (`restEnds.steering`).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { lampControls, MAX_DT, restingLamp, stepLamp, SWAY, type Lamp } from "../../components/table/lampRig.ts";
import { DRIFT_CHECK_MS, DRIFT_PT, driftPt, endLamp, endTrack, isRested, placeOf, steering } from "../../components/table/restEnds.ts";
import { TRACK_SECONDS } from "../../lib/swayTable.ts";

const FRAME = 1 / 60;
/** A lamp at rest at `t` and `ph`, stepped frame by frame: what the track must equal. */
const resting = (t = 12.5, ph = 1.1): Lamp => Object.assign(restingLamp([437, 180, 1]), { t, ph });

describe("the lamp at rest", () => {
  test("a glide, a kick and a dim are not rested, and the settled lamp is", () => {
    const s = restingLamp([200, 300, 1]);
    assert.equal(isRested(s), true);
    lampControls.setTarget(s, [700, 120, 1.3], false);
    assert.equal(isRested(s), false, "gliding");
    for (let n = 0; n < 60 * 25; n++) stepLamp(s, FRAME, false);
    assert.equal(isRested(s), true, "settled");
    lampControls.kick(s, false);
    assert.equal(isRested(s), false, "kicked");
    const dim = restingLamp([437, 180, 1]);
    lampControls.hold(dim, "lost", 0.4, 3);
    stepLamp(dim, FRAME, false);
    assert.equal(isRested(dim), false, "dimming");
  });

  test("where the lamp comes to rest, the ends are the sway's two extremes", () => {
    const s = restingLamp([437, 180, 1]);
    assert.equal(endLamp(s, SWAY).lx - endLamp(s, -SWAY).lx, 2 * SWAY);
    assert.equal(endLamp(s, 0).lean, 0.5);
  });
});

describe("held to the rig through stalls", () => {
  /** Wall-clock frames of `ms`: the rig steps at most MAX_DT a frame, the track keeps the wall's clock; the felt's checks run every DRIFT_CHECK_MS. */
  function run(ms: number, seconds: number) {
    const start = resting();
    let track = endTrack(start.ph, start.t);
    let rig = start.t;
    let playing = 0;
    let worst = 0;
    let rebakes = 0;
    let sinceCheck = 0;
    for (let wall = 0; wall < seconds * 1000; wall += ms) {
      playing += ms / 1000;
      rig += Math.min(MAX_DT, ms / 1000);
      sinceCheck += ms;
      if (playing > track.duration / 1000) playing -= track.duration / 1000;
      if (sinceCheck >= DRIFT_CHECK_MS) {
        sinceCheck = 0;
        const next = steering(track, playing, rig);
        if (next.kind === "rebake") {
          rebakes += 1;
          track = endTrack(start.ph, rig);
          playing = 0;
        } else if (next.kind === "steer") playing = next.place;
      }
      worst = Math.max(worst, driftPt(track.sway, playing, placeOf(track, rig)));
    }
    return { worst, rebakes };
  }

  test("frames of 16 to 800 ms leave the light within what a check interval of a stopped rig can drift", () => {
    for (const ms of [16, 100, 400, 800]) {
      const { worst } = run(ms, 60);
      assert.ok(worst <= DRIFT_PT + 1.01 * SWAY * (DRIFT_CHECK_MS / 1000), `${ms} ms frames: ${worst} pt off`);
    }
  });

  test("a track that runs out is baked anew before it wraps", () => {
    const { rebakes } = run(16, TRACK_SECONDS * 2);
    assert.ok(rebakes >= 1, "no rebake in two tracks' time");
  });
});
