// tests/ui-rules/fanGloss.test.ts — the gloss tracks at rest follow the felt's own baked sway (`restEnds.endTrack`), held to
// the rig the felt's way (`restEnds.steering`).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { lampControls, MAX_DT, restingLamp, stepLamp, SWAY, type Lamp } from "../../components/table/lampRig.ts";
import { GLOSS_POINT_STEP, type GlossLight } from "../../components/table/cardGloss.ts";
import { createGlossTracks } from "../../components/table/glossTrackStore.ts";
import { DRIFT_CHECK_MS, DRIFT_PT, driftPt, endLamp, endTrack, isRested, placeOf, restLight, steering } from "../../components/table/restEnds.ts";
import { TRACK_SECONDS } from "../../lib/swayTable.ts";

const FRAME = 1 / 60;
/** A lamp at rest at `t` and `ph`, stepped frame by frame: what the track must equal. */
const resting = (t = 12.5, ph = 1.1): Lamp => Object.assign(restingLamp([437, 180, 1]), { t, ph });
describe("the gloss is the felt's while the lamp rests", () => {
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

  test("the backs stop posing their gloss once a glide is within the step a gloss shows, before the felt rests", () => {
    const s = restingLamp([200, 300, 1]);
    const value = <T,>(v: T) => ({ value: v, get: () => v }) as never;
    const light = value(restLight(s)) as { value: GlossLight };
    const tracks = createGlossTracks({ now: () => s, clock: () => s.t }, { rest: value(restLight(s)), light: light as never, ends: value(0) }, s);
    lampControls.setTarget(s, [700, 120, 1], false);
    let posesUnderStep = 0;
    let felt = 0;
    for (let n = 0; n < 60 * 25 && !isRested(s); n++) {
      stepLamp(s, FRAME, false);
      const shown = light.value;
      tracks.follow(s);
      const under = Math.abs(s.x - s.tx) < GLOSS_POINT_STEP && Math.abs(s.y - s.ty) < GLOSS_POINT_STEP;
      if (under && light.value !== shown) posesUnderStep += 1;
      if (under) felt += 1;
      if (!under) assert.equal(tracks.live(), true, "gliding further than a step is drawn by the backs");
    }
    assert.equal(isRested(s), true, "the felt rests");
    assert.ok(felt > 30, `the glide spends ${felt} frames under a step before the felt rests`);
    assert.equal(tracks.live(), false, "the fans draw the gloss at rest");
    assert.equal(posesUnderStep, 0, "no back is posed for a glide no gloss shows");
    lampControls.kick(s, false);
    tracks.follow(s);
    assert.equal(tracks.live(), true, "a kick is drawn by the backs");
  });

  test("a rested lamp sent under a step away is taken anew there, once", () => {
    const s = restingLamp([200, 300, 1]);
    const value = <T,>(v: T) => ({ value: v, get: () => v }) as never;
    const rest = value(restLight(s)) as { value: GlossLight };
    const tracks = createGlossTracks({ now: () => s, clock: () => s.t }, { rest: rest as never, light: value(restLight(s)), ends: value(0) }, s);
    let taken = 0;
    tracks.subscribe(() => void (taken += 1));
    lampControls.setTarget(s, [201.5, 300, 1], false);
    tracks.follow(s);
    assert.equal(tracks.live(), false, "a glide under a step is still drawn by the fans");
    assert.equal(tracks.get().tx, 201.5, "the fans bake at the new target");
    assert.deepEqual(rest.value, restLight(s), "the foil reads the new rest");
    for (let n = 0; n < 60 * 10; n++) {
      stepLamp(s, FRAME, false);
      tracks.follow(s);
    }
    assert.equal(taken, 1, "taken once for the move, not every frame of it");
  });

  test("a lamp that leaves its rest tells the fans and changes nothing they bake from; its settle does", () => {
    const s = restingLamp([200, 300, 1]);
    const value = <T,>(v: T) => ({ value: v, get: () => v }) as never;
    const tracks = createGlossTracks({ now: () => s, clock: () => s.t }, { rest: value(restLight(s)), light: value(restLight(s)), ends: value(0) }, s);
    let told = 0;
    tracks.subscribe(() => void (told += 1));
    const rested = tracks.get();
    lampControls.setTarget(s, [700, 120, 1], false);
    stepLamp(s, FRAME, false);
    tracks.follow(s);
    assert.equal(tracks.live(), true);
    assert.equal(told, 1, "told that the backs draw their own");
    assert.equal(tracks.get(), rested, "a gloss no one sees is not baked again");
    for (let n = 0; n < 60 * 25; n++) {
      stepLamp(s, FRAME, false);
      tracks.follow(s);
    }
    assert.equal(told, 2);
    assert.notEqual(tracks.get(), rested);
    assert.equal(tracks.get().tx, 700, "baked where the lamp settled");
  });

  test("the step the gloss holds still for is no more than the 2 pt the fan glide spec checks", () => {
    assert.ok(GLOSS_POINT_STEP <= 2);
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
