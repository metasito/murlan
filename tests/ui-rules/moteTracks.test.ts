// tests/ui-rules/moteTracks.test.ts — the motes' and the moth's tracks against the mockup's own `lampStep` and `drawAir`.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { MOTES, MOTE_ALPHA, TWINKLE_S, createAir, moteAlpha, moteCone, stepAir, twinkle, type Air } from "../../components/table/air.ts";
import { LOOP_TWINKLES, moteDelayMs, offTickMs, buildMoteLoops, createLoopCache, loopAlpha, loopKeyframes, loopPlace, lightAt, swayFrom, buildFlight, mothAt, FLIGHT_S, stillAlphas, type RestLight } from "../../components/table/moteTracks.ts";
import { LAMP_TARGETS, SWAY, lampControls, restingLamp, stepLamp } from "../../components/table/lampRig.ts";
import { fixtureBlock, fixtureLine, runFixture } from "../helpers/lanternFixture.ts";
import { mulberry32 } from "../support/game.ts";

const DT = 1 / 60;
const ALPHA_WITHIN = 0.05;

interface Drawn {
  alpha: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
}

function mockup(seed: number) {
  const rng = mulberry32(seed);
  const drawn: Drawn[] = [];
  let fill = "";
  const c = {
    set fillStyle(v: string) {
      fill = v;
    },
    beginPath() {},
    fill() {},
    arc: (x: number, y: number, r: number) => drawn.push({ alpha: Number(/,([\d.]+)\)$/.exec(fill)![1]), x, y, rx: r, ry: r }),
    ellipse: (x: number, y: number, rx: number, ry: number) => drawn.push({ alpha: 1, x, y, rx, ry }),
  };
  const ctx = runFixture(
    [
      fixtureLine("const W=874"),
      fixtureLine("const clamp="),
      fixtureLine("const lamp={m:"),
      fixtureLine("function resetLamp"),
      fixtureBlock("function lampStep", "if(m.x>870)m.x=64;}}"),
      fixtureBlock("function drawAir", "c.fill();}}}}"),
    ],
    { simT: 0, R: (a: number, b: number) => a + rng() * (b - a) }
  );
  (ctx.resetLamp as () => void)();
  const lamp = ctx.lamp as { ph: number; m: { x: number; y: number }[] };
  return {
    lamp,
    frame(): Drawn[] {
      ctx.simT = (ctx.simT as number) + DT;
      (ctx.lampStep as (dt: number) => void)(DT);
      drawn.length = 0;
      (ctx.drawAir as (c: unknown) => void)(c);
      return [...drawn];
    },
    time: () => ctx.simT as number,
  };
}

const LIGHT: RestLight = { x: 437, ly: 292 - 40, level: 1, r: 1, ph: 0, t: 0 };

describe("under reduced motion", () => {
  test("the same motes are lit, still", () => {
    const air = createAir(mulberry32(1261));
    assert.ok(stillAlphas(air, LIGHT).filter((a) => a > 0.017).length > 5);
  });
});

describe("the moth's flight against drawAir", () => {
  test("follows the mockup's body, 4 s from its onset, the light swaying under it", () => {
    const m = mockup(7);
    let onset = -1;
    let phase = 0;
    let phaseAt = 0;
    const body: { s: number; x: number; y: number }[] = [];
    for (let n = 1; n < 60 * 40 && (onset < 0 || body.length < 60 * FLIGHT_S - 2); n++) {
      const drawn = m.frame();
      const wings = drawn.filter((d) => d.alpha === 1 && d.ry === 2);
      if (wings.length === 2) {
        if (onset < 0) {
          onset = m.time();
          phase = m.lamp.ph;
          phaseAt = m.time();
        }
        body.push({ s: m.time() - onset, x: (wings[0].x + wings[1].x) / 2, y: wings[0].y });
      } else if (onset < 0) {
        phase = m.lamp.ph;
        phaseAt = m.time();
      }
    }
    assert.ok(onset > 0, "the mockup sent no moth");
    const stops = buildFlight({ x: 437, ly: 252, ph: phase, t: phaseAt });
    let worst = 0;
    for (const b of body) {
      const p = mothAt([{ s: 0, stops }], Math.min(FLIGHT_S, b.s))!;
      worst = Math.max(worst, Math.hypot(p.mx - b.x, p.my - b.y));
    }
    assert.ok(worst < 1.5, `${worst} pt off the mockup's moth`);
  });

  test("the wings beat at the mockup's 38 rad/s over 3 to 7 pt, and the shadow breathes at 40 rad/s over 16 to 25", () => {
    const stops = buildFlight(LIGHT);
    const peaks = (v: number[]) => v.filter((x, i) => i > 0 && i < v.length - 1 && x > v[i - 1] && x >= v[i + 1]).length;
    const wing = stops.map((s) => s.wing * 7);
    const spread = stops.map((s) => s.spread * 25);
    assert.ok(Math.min(...wing) < 3.3 && Math.max(...wing) <= 7 && Math.max(...wing) > 6.5, `${Math.min(...wing)} to ${Math.max(...wing)}`);
    assert.ok(Math.min(...spread) < 16.8 && Math.max(...spread) <= 25 && Math.max(...spread) > 24, `${Math.min(...spread)} to ${Math.max(...spread)}`);
    assert.ok(Math.abs(peaks(wing) - (FLIGHT_S * 38) / Math.PI) <= 3, `${peaks(wing)} beats`);
    assert.ok(Math.abs(peaks(spread) - (FLIGHT_S * 40) / Math.PI) <= 3, `${peaks(spread)} breaths`);
  });
});

describe("the mote light after a freeze", () => {
  test("is the rig's light within half a point over a track, once the lamp has frozen for 2.7 s and settled", () => {
    const rig = restingLamp([437, 292, 1]);
    for (let n = 0; n < 60 * 20; n++) stepLamp(rig, DT, false);
    lampControls.freeze(rig, 1);
    for (let n = 0; n < 60 * 2.7; n++) stepLamp(rig, DT, false);
    lampControls.freeze(rig, 0);
    for (let n = 0; n < 60 * 5; n++) stepLamp(rig, DT, false);
    const light: RestLight = { x: rig.tx, ly: rig.ty - 40, level: 1, r: 1, ph: rig.ph, t: rig.t };
    const sway = swayFrom(light);
    let worst = 0;
    for (let n = 1; n <= 60 * 40; n++) {
      stepLamp(rig, DT, false);
      worst = Math.max(worst, Math.abs(rig.lx - lightAt(light, sway, n * DT).lx));
    }
    assert.ok(worst < 0.5, `${worst} pt off the rig`);
  });
});

describe("a mote as a loop", () => {
  const air = createAir(mulberry32(1261));
  const loops = buildMoteLoops(air, 30);
  const keyframesOf = (k: object | null) => Object.entries((k ?? {}) as Record<string, { opacity: number }>);

  test("jumps back at alpha 0: its first and last stops are dark and its twinkle is at a zero", () => {
    for (const loop of loops) {
      assert.ok(twinkle(loop.z, loop.ph) <= 2e-4, `mote ${loop.i} starts at twinkle ${twinkle(loop.z, loop.ph)}`);
      assert.ok(twinkle(loop.z + loop.L, loop.ph) <= 2e-4, `mote ${loop.i} ends at twinkle ${twinkle(loop.z + loop.L, loop.ph)}`);
      const kf = keyframesOf(loopKeyframes(loop, LIGHT));
      if (!kf.length) continue;
      assert.equal(kf[0]![1].opacity, 0);
      assert.equal(kf[kf.length - 1]![1].opacity, 0);
    }
    assert.ok(loops.some((l) => loopKeyframes(l, LIGHT)), "no mote is lit");
  });

  test("lasts whole twinkles and whole steps of the hold", () => {
    for (const loop of loops) {
      assert.ok(Math.abs(loop.L * 30 - Math.round(loop.L * 30)) < 1e-9, `mote ${loop.i}: ${loop.L * 30} steps`);
      assert.ok(Math.abs(loop.L - LOOP_TWINKLES[loop.i % 6]! * TWINKLE_S) <= 1 / 60 + 1e-9, `mote ${loop.i}: ${loop.L} s`);
    }
  });

  test("every stop falls on a step of the hold, so the motes change on the same frames", () => {
    const hold = { hz: 30, fn: (n: number) => n };
    for (const loop of loops) {
      const kf = loopKeyframes(loop, LIGHT, hold);
      for (const [key] of keyframesOf(kf)) {
        const steps = (parseFloat(key) / 100) * loop.L * 30;
        assert.ok(Math.abs(steps - Math.round(steps)) < 0.01, `mote ${loop.i}: stop ${key} is at step ${steps}`);
      }
    }
  });

  test("drifts within 0.5 pt of the mockup's over its loop, wraps included", () => {
    const m = mockup(1261);
    const frames = Math.round(Math.max(...loops.map((l) => l.z + l.L)) / DT);
    const want = loops.map((l) => ({ l, at: new Map<number, number>() }));
    for (const w of want) for (let s = 0; s < w.l.L; s += 0.37) w.at.set(Math.round((w.l.z + s) / DT), s);
    let worst = 0;
    for (let n = 1; n <= frames; n++) {
      m.frame();
      for (const { l, at } of want) {
        const s = at.get(n);
        if (s === undefined) continue;
        const [a, b] = (() => {
          let k = 0;
          while (k < l.drift.length - 2 && l.drift[k + 1]!.t <= s) k++;
          return [l.drift[k]!, l.drift[k + 1]!];
        })();
        const u = b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0;
        const [x, y] = [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u];
        const mine = m.lamp.m[l.i];
        if (Math.abs(x - mine.x) > 100 || Math.abs(y - mine.y) > 100) continue;
        worst = Math.max(worst, Math.hypot(x - mine.x, y - mine.y));
      }
    }
    assert.ok(worst < 0.5, `${worst} pt`);
  });

  test("is drawAir's alpha under the unswayed light within 0.05, and the sway's share of it is at most 0.06", () => {
    const sim: Air = { t: 0, m: Float64Array.from(air.m), mothAt: Infinity, mothT: -1 };
    const lamp = { lx: LIGHT.x, ly: LIGHT.ly, level: LIGHT.level, f: 0, r: LIGHT.r, freeze: 0 };
    const wanted = new Map<number, { l: (typeof loops)[number]; s: number }[]>();
    for (const l of loops) for (let s = 0; s < l.L; s += 1.3) (wanted.get(Math.round((l.z + s) / DT)) ?? wanted.set(Math.round((l.z + s) / DT), []).get(Math.round((l.z + s) / DT))!).push({ l, s });
    const last = Math.max(...wanted.keys());
    let off = 0;
    let swayShare = 0;
    for (let n = 1; n <= last; n++) {
      stepAir(sim, DT, { freeze: 0 }, false, () => 0);
      for (const { l, s } of wanted.get(n) ?? []) {
        const mine = loopAlpha(l, LIGHT, s);
        const draw = moteAlpha(sim, l.i, lamp);
        off = Math.max(off, Math.abs(mine - draw));
        const [x, y] = [sim.m[l.i * 6], sim.m[l.i * 6 + 1]];
        for (const side of [-1, 1]) swayShare = Math.max(swayShare, Math.abs(moteCone(x, y, { ...lamp, lx: LIGHT.x + side * SWAY }) - moteCone(x, y, lamp)) * MOTE_ALPHA);
      }
    }
    assert.ok(off <= ALPHA_WITHIN, `${off} off drawAir`);
    assert.ok(swayShare <= 0.06, `the sway moves a mote's alpha by ${swayShare}`);
  });

  test("keeps every mote's steps on one grid: its place and its length are whole steps", () => {
    const rng = mulberry32(5);
    for (let k = 0; k < 200; k++) {
      const now = rng() * 500;
      for (const loop of loops) {
        const place = loopPlace(loop, now, 30);
        assert.ok(Math.abs(place * 30 - Math.round(place * 30)) < 1e-9, `mote ${loop.i} at ${now}: ${place}`);
        assert.ok(place >= 0 && place < loop.L);
      }
    }
  });

  test("moves its place with the air's clock, and by nothing while that clock stands still", () => {
    for (const loop of loops.slice(0, 6)) {
      const [a, b] = [loopPlace(loop, 100, 30), loopPlace(loop, 103, 30)];
      assert.ok(Math.abs((((b - a - 3) % loop.L) + loop.L) % loop.L) < 1 / 30 + 1e-9 || Math.abs((((b - a - 3) % loop.L) + loop.L) % loop.L - loop.L) < 1 / 30 + 1e-9, `mote ${loop.i}`);
      assert.equal(loopPlace(loop, 100, 30), a);
    }
  });

  test("starts every mote part-way round its loop, and no two seams together, so no wrap storm follows a build", () => {
    const seams = loops.map((l) => (l.L - loopPlace(l, 0, 30)));
    for (const [k, loop] of loops.entries()) {
      const place = loopPlace(loop, 0, 30);
      assert.ok(place >= 0.1 * loop.L && place <= 0.9 * loop.L, `mote ${loop.i} starts at ${place} of ${loop.L}`);
      assert.ok(seams[k]! >= 0.1 * loop.L);
    }
    const inFirstTen = seams.filter((s) => s < 10).length;
    assert.ok(inFirstTen <= 3, `${inFirstTen} motes cross their seam within 10 s`);
  });

  test("builds nothing for a lamp target it has met, and keeps no more than it was told", () => {
    let built = 0;
    const cache = createLoopCache(loops, LAMP_TARGETS.length, (l, light, hold) => (built++, loopKeyframes(l, light, hold)));
    const targets = LAMP_TARGETS.map((_, k) => ({ ...LIGHT, x: 100 + k * 150 }));
    for (const t of targets) cache(t);
    assert.equal(built, LAMP_TARGETS.length * MOTES);
    for (const t of targets) cache(t);
    assert.equal(built, LAMP_TARGETS.length * MOTES, "a second lap built again");
    cache({ ...LIGHT, x: 999 });
    cache(targets[0]!);
    assert.equal(built, (LAMP_TARGETS.length + 2) * MOTES, "a sixth target did not push the oldest out");
  });
});

describe("the offset that keeps the motes' steps off the frame tick", () => {
  const STEP_MS = 1000 / 30;
  /** How far, in ticks, the nearest of the first hundred step boundaries falls from a tick when each mote's delay is shifted by `off`. */
  const nearestTick = (frameMs: number, off: number) => {
    let worst = 1;
    for (let k = 0; k < 100; k++) {
      const phase = (((k * STEP_MS - off) % frameMs) + frameMs) % frameMs;
      worst = Math.min(worst, Math.min(phase, frameMs - phase) / frameMs);
    }
    return worst;
  };

  for (const hz of [60, 90, 120, 144]) {
    test(`at ${hz} Hz no step falls within a tenth of a tick of one, and with no offset one falls on it`, () => {
      const frameMs = 1000 / hz;
      assert.ok(nearestTick(frameMs, 0) < 1e-6, `${nearestTick(frameMs, 0)} ticks`);
      assert.ok(nearestTick(frameMs, offTickMs(frameMs)) >= 0.099, `${nearestTick(frameMs, offTickMs(frameMs))} ticks`);
    });
  }

  test("starts every mote the same distance off the tick, whatever its place, and moves them all together when the interval is measured", () => {
    const loops = buildMoteLoops(createAir(mulberry32(1261)), 30);
    for (const frameMs of [1000 / 60, 1000 / 120, 1000 / 144]) {
      const phases = new Set(loops.map((l) => Math.round((moteDelayMs(loopPlace(l, 7.3, 30), frameMs) + loopPlace(l, 7.3, 30) * 1000) * 1e6)));
      assert.equal(phases.size, 1, `${phases.size} different offsets at ${frameMs} ms`);
      assert.ok(Math.abs([...phases][0]! / 1e6 + offTickMs(frameMs)) < 1e-6);
    }
    assert.notEqual(moteDelayMs(1, 1000 / 60), moteDelayMs(1, 1000 / 120));
  });

  test("falls back to 60 Hz for an interval that is not a display's", () => {
    for (const bad of [0, -1, NaN, Infinity, 2, 100]) assert.equal(offTickMs(bad), 1000 / 120);
  });
});
