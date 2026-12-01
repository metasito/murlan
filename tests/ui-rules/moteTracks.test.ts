// tests/ui-rules/moteTracks.test.ts — the motes' and the moth's tracks against the mockup's own `lampStep` and `drawAir`.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { MOTES, MOTE_ALPHA, TWINKLE_S, createAir, moteAlpha, moteCone, stepAir, twinkle, type Air } from "../../components/table/air.ts";
import { LOOP_TWINKLES, buildMoteLoops, createLoopCache, loopAlpha, loopKeyframes, loopPlace, lightAt, swayFrom, advanceAir, buildFlight, buildMoteTracks, buildMoth, rebuildTracks, REBUILD_LEAD_S, mothAt, mothKeyframes, FLIGHT_S, litAt, SPAN_S, stillAlphas, trackAlpha, moteKeyframes, type MoteTrack, type MoteTracks, type RestLight } from "../../components/table/moteTracks.ts";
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

/** Where the track puts the mote `s` seconds in: linear between its stops. */
function trackAt(track: MoteTrack, s: number): { x: number; y: number } {
  const stops = track.drift;
  let k = 0;
  while (k < stops.length - 2 && stops[k + 1].t <= s) k++;
  const [a, b] = [stops[k], stops[k + 1]];
  const u = b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

const LIGHT: RestLight = { x: 437, ly: 292 - 40, level: 1, r: 1, ph: 0, t: 0 };

/** The worst a mote's alpha track is off `drawAir`, over every mote at each of `at` seconds, with the build at `from`. */
function worstAlpha(seed: number, from: number, at: number[], plant?: (t: MoteTracks) => void): number {
  const m = mockup(seed);
  const air: Air = createAir(mulberry32(seed));
  advanceAir(air, from);
  for (let n = 0; n < Math.round(from / DT); n++) m.frame();
  const tracks = buildMoteTracks(air, { ...LIGHT, ph: m.lamp.ph, t: m.time() });
  plant?.(tracks);
  const byMote = new Map(tracks.motes.map((t) => [t.i, t]));
  let worst = 0;
  const steps = new Set(at.map((s) => Math.round((from + s) / DT)));
  const last = Math.max(...steps);
  for (let n = Math.round(from / DT) + 1; n <= last; n++) {
    const drawn = m.frame();
    if (!steps.has(n)) continue;
    const s = n * DT - from;
    for (let i = 0; i < MOTES; i++) {
      const at = m.lamp.m[i];
      const hit = drawn.find((d) => d.x === at.x && d.y === at.y);
      const track = byMote.get(i);
      const got = track ? trackAlpha(tracks, track, s) : 0;
      const want = hit?.alpha ?? 0;
      worst = Math.max(worst, Math.abs(got - want));
    }
  }
  return worst;
}

describe("the mote tracks against drawAir", () => {
  const AT = [0.5, 1, 7.3, 20, 33.3, 45.9, 58, 59.9];
  test("every mote's alpha is within 0.05 of drawAir's over a whole span", () => {
    assert.ok(worstAlpha(1261, 0, AT) <= ALPHA_WITHIN);
    assert.ok(worstAlpha(4242, 0, AT) <= ALPHA_WITHIN);
  });
  test("a track rebuilt mid-way, from the air advanced to then, still is", () => {
    assert.ok(worstAlpha(1261, 37.25, [0.5, 3, 20, SPAN_S - 1]) <= ALPHA_WITHIN);
  });
  test("a track whose cone is read at the wrong height is red", () => {
    const worst = worstAlpha(1261, 0, AT, (t) => {
      for (const m of t.motes) m.cone = m.cone.map((c, k) => ({ t: c.t, v: c.v * (k % 2 ? 0.8 : 1.2) }));
    });
    assert.ok(worst > ALPHA_WITHIN, `planted defect only ${worst} off`);
  });
  test("a mote's drift stays within 0.5 pt of the mockup's, wraps included", () => {
    const m = mockup(1261);
    const air = createAir(mulberry32(1261));
    const tracks = buildMoteTracks(air, LIGHT);
    let worst = 0;
    for (let n = 1; n <= (SPAN_S - 1) * 60; n++) {
      m.frame();
      if (n % 97) continue;
      const s = n * DT;
      for (const t of tracks.motes) {
        const p = trackAt(t, s);
        const at = m.lamp.m[t.i];
        if (Math.abs(p.x - at.x) > 100 || Math.abs(p.y - at.y) > 100) continue;
        worst = Math.max(worst, Math.hypot(p.x - at.x, p.y - at.y));
      }
    }
    assert.ok(worst < 0.5, `${worst} pt`);
  });
  test("some motes are lit, and the motes the light never reaches have no track", () => {
    const tracks = buildMoteTracks(createAir(mulberry32(1261)), LIGHT);
    assert.ok(litAt(tracks, 0) > 5);
    assert.ok(tracks.motes.length <= MOTES);
    assert.ok(SPAN_S >= 30);
  });
  test("one keyframe set per mote, as the compositor interpolates it, is within 0.05 of drawAir and 0.5 pt of the mockup's place", () => {
    const m = mockup(1261);
    const air = createAir(mulberry32(1261));
    const tracks = buildMoteTracks(air, LIGHT);
    const sets = tracks.motes.map((tr) => {
      const kf = moteKeyframes(tracks, tr) as unknown as Record<string, { opacity: number; transform: { translateX: number; translateY: number }[] }>;
      return { i: tr.i, r: tr.r, stops: Object.entries(kf).map(([k, v]) => ({ t: (parseFloat(k) / 100) * SPAN_S, o: v.opacity, x: v.transform[0].translateX, y: v.transform[1].translateY })).sort((a, b) => a.t - b.t) };
    });
    assert.ok(Math.max(...sets.map((s) => s.stops.length)) < 700, "a set grows with the span, not past it");
    let worstA = 0;
    let worstP = 0;
    const times = new Set([1.5, 7.3, 20.2, 33.3, 45.9, 58.2].map((s) => Math.round(s / DT)));
    for (let n = 1; n <= Math.max(...times); n++) {
      const drawn = m.frame();
      if (!times.has(n)) continue;
      const s = n * DT;
      for (const { i, r, stops } of sets) {
        let k = 0;
        while (k < stops.length - 2 && stops[k + 1].t <= s) k++;
        const [a, b] = [stops[k], stops[k + 1]];
        const u = b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0;
        const o = a.o + (b.o - a.o) * u;
        const at = m.lamp.m[i];
        const hit = drawn.find((d) => d.x === at.x && d.y === at.y);
        worstA = Math.max(worstA, Math.abs(o - (hit?.alpha ?? 0)));
        const x = a.x + (b.x - a.x) * u + r;
        const y = a.y + (b.y - a.y) * u + r;
        if (Math.abs(x - at.x) < 100 && Math.abs(y - at.y) < 100) worstP = Math.max(worstP, Math.hypot(x - at.x, y - at.y));
      }
    }
    assert.ok(worstA <= ALPHA_WITHIN, `${worstA} off drawAir`);
    assert.ok(worstP < 0.5, `${worstP} pt`);
  });
  test("under reduced motion the same motes are lit, still", () => {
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

  test("the moth is scheduled 6 to 10 s in, then 10 to 15 s apart, hidden between flights", () => {
    const rng = mulberry32(5);
    const { flights, next } = buildMoth(LIGHT, 0, 8, rng);
    assert.equal(flights[0].s, 8);
    for (let i = 1; i < flights.length; i++) {
      const gap = flights[i].s - flights[i - 1].s;
      assert.ok(gap >= 10 && gap <= 15, `gap ${gap}`);
    }
    assert.ok(next >= SPAN_S - FLIGHT_S);
    assert.equal(mothAt(flights, 4), null);
    assert.ok(mothAt(flights, 10));
    assert.equal(mothAt(flights, 13), null);
    const kf = mothKeyframes(flights, "body") as Record<string, { opacity: number }>;
    assert.equal(Object.values(kf).filter((k) => k.opacity === 1).length, flights.length * flights[0].stops.length);
  });

  test("the wings beat at the mockup's 38 rad/s over 3 to 7 pt, and the shadow breathes at 40 rad/s over 16 to 25", () => {
    const { stops } = buildMoth(LIGHT, 0, 8, mulberry32(3)).flights[0];
    const peaks = (v: number[]) => v.filter((x, i) => i > 0 && i < v.length - 1 && x > v[i - 1] && x >= v[i + 1]).length;
    const wing = stops.map((s) => s.wing * 7);
    const spread = stops.map((s) => s.spread * 25);
    assert.ok(Math.min(...wing) < 3.3 && Math.max(...wing) <= 7 && Math.max(...wing) > 6.5, `${Math.min(...wing)} to ${Math.max(...wing)}`);
    assert.ok(Math.min(...spread) < 16.8 && Math.max(...spread) <= 25 && Math.max(...spread) > 24, `${Math.min(...spread)} to ${Math.max(...spread)}`);
    assert.ok(Math.abs(peaks(wing) - (FLIGHT_S * 38) / Math.PI) <= 3, `${peaks(wing)} beats`);
    assert.ok(Math.abs(peaks(spread) - (FLIGHT_S * 40) / Math.PI) <= 3, `${peaks(spread)} breaths`);
  });

  test("a rebuild before the track's end picks each mote up where the outgoing track has it", () => {
    const air = createAir(mulberry32(1261));
    const first = buildMoteTracks(air, LIGHT);
    const now = SPAN_S - REBUILD_LEAD_S;
    const next = rebuildTracks(air, LIGHT, now, air.mothAt, mulberry32(2));
    let compared = 0;
    for (const m of next.tracks.motes) {
      const old = first.motes.find((o) => o.i === m.i);
      if (!old) continue;
      const was = trackAt(old, now);
      const at = m.drift[0];
      assert.ok(Math.hypot(was.x - at.x, was.y - at.y) < 0.5, `mote ${m.i} jumps ${Math.hypot(was.x - at.x, was.y - at.y).toFixed(1)} pt`);
      compared++;
    }
    assert.ok(compared > 20, `${compared} motes compared`);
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

  /** The rig and the sway the layer plays: a track built at 5 s, a link-hold freeze of `hold` s ten seconds into it, the air's clock stopped across it. */
  function frozenMidTrack(hold: number, rebuildOnThaw: boolean): number {
    const rig = restingLamp([437, 292, 1]);
    const lightOf = (): RestLight => ({ x: rig.tx, ly: rig.ty - 40, level: 1, r: 1, ph: rig.ph, t: rig.t });
    for (let n = 0; n < 60 * 5; n++) stepLamp(rig, DT, false);
    let light = lightOf();
    let sway = swayFrom(light);
    const air = createAir(mulberry32(1261));
    advanceAir(air, 5);
    let tracks = buildMoteTracks(air, light);
    for (let n = 0; n < 60 * 10; n++) stepLamp(rig, DT, false);
    lampControls.freeze(rig, 1);
    for (let n = 0; n < Math.round(60 * hold); n++) stepLamp(rig, DT, false);
    lampControls.freeze(rig, 0);
    let clock = 10;
    if (rebuildOnThaw) {
      const next = rebuildTracks(air, lightOf(), air.t + clock, air.mothAt, mulberry32(2));
      tracks = next.tracks;
      light = lightOf();
      sway = swayFrom(light);
      clock = 0;
    }
    assert.ok(tracks.motes.length > 20);
    let worst = 0;
    for (let n = 1; n <= 60 * 40; n++) {
      stepLamp(rig, DT, false);
      worst = Math.max(worst, Math.abs(rig.lx - lightAt(light, sway, clock + n * DT).lx));
    }
    return worst;
  }

  for (const hold of [2.7, 10]) {
    test(`stays the rig's light within half a point when a ${hold} s freeze falls mid-track and the layer rebuilds on the thaw`, () => {
      const worst = frozenMidTrack(hold, true);
      assert.ok(worst < 0.5, `${worst} pt off the rig`);
    });

    test(`is off the rig by more than half a point after a ${hold} s freeze mid-track when nothing is rebuilt`, () => {
      const worst = frozenMidTrack(hold, false);
      assert.ok(worst > 0.5, `only ${worst} pt off the rig`);
    });
  }
});

describe("a mote track held at 30 Hz", () => {
  const tracks = buildMoteTracks(createAir(mulberry32(1261)), LIGHT);
  type Frame = { opacity: number; transform: { translateX: number; translateY: number }[]; animationTimingFunction?: number };
  const stopsOf = (kf: object) =>
    Object.entries(kf as Record<string, Frame>)
      .map(([k, f]) => ({ t: (parseFloat(k) / 100) * SPAN_S, f }))
      .sort((a, b) => a.t - b.t);
  const at = (stops: ReturnType<typeof stopsOf>, s: number, held: boolean) => {
    let k = 0;
    while (k < stops.length - 2 && stops[k + 1]!.t <= s) k++;
    const [a, b] = [stops[k]!, stops[k + 1]!];
    if (b.t - a.t < 0.02) return null;
    const u = b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0;
    const w = held ? Math.floor(u * (a.f.animationTimingFunction ?? 1)) / (a.f.animationTimingFunction ?? 1) : u;
    return {
      o: a.f.opacity + (b.f.opacity - a.f.opacity) * w,
      x: a.f.transform[0]!.translateX + (b.f.transform[0]!.translateX - a.f.transform[0]!.translateX) * w,
      y: a.f.transform[1]!.translateY + (b.f.transform[1]!.translateY - a.f.transform[1]!.translateY) * w,
    };
  };

  test("stays within 0.3 pt and 0.02 alpha of the linear one", () => {
    let dp = 0;
    let da = 0;
    for (const tr of tracks.motes.slice(0, 8)) {
      const linear = stopsOf(moteKeyframes(tracks, tr));
      const held = stopsOf(moteKeyframes(tracks, tr, { hz: 30, fn: (n) => n }));
      for (let ms = 0; ms < SPAN_S * 1000; ms += 7) {
        const [l, h] = [at(linear, ms / 1000, false), at(held, ms / 1000, true)];
        if (!l || !h) continue;
        if (Math.abs(l.x - h.x) > 100 || Math.abs(l.y - h.y) > 100) continue;
        dp = Math.max(dp, Math.hypot(l.x - h.x, l.y - h.y));
        da = Math.max(da, Math.abs(l.o - h.o));
      }
    }
    assert.ok(dp <= 0.3, `${dp} pt`);
    assert.ok(da <= 0.02, `${da} alpha`);
  });

  test("steps each segment by its length at the rate", () => {
    const tr = tracks.motes[0]!;
    const stops = stopsOf(moteKeyframes(tracks, tr, { hz: 30, fn: (n) => n }));
    assert.ok(stops.length > 100);
    stops.slice(0, -1).forEach((s, k) => assert.equal(s.f.animationTimingFunction, Math.max(1, Math.round((stops[k + 1]!.t - s.t) * 30)), `stop ${k}`));
    assert.equal(stops[stops.length - 1]!.f.animationTimingFunction, undefined);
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
