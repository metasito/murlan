// tests/ui-rules/feltDeferred.test.ts — a settled lamp's felt is two bakes crossed, handed over to and
// from the felt lit live. On CanvasKit's CPU raster the hand-over has to land on either exactly.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { FELT_SKSL, FLARE_SEEN, HAND_SKSL, REST_SKSL, feltUniforms, flareShare, settledDraws, type FeltUniforms } from "../../components/table/feltShader.ts";
import { LIGHT_ABOVE, SWAY, TABLE_CENTRE, lampControls, lightUniforms, restingLamp, stepLamp } from "../../components/table/lampRig.ts";
import { FeltGradients } from "../../lib/tokens.ts";

const require = createRequire(import.meta.url);

/** Device pixels per design point on each axis: DPR 1, a DPR 2 phone, between, past it, and a window wider than the table. The felt's `uK` is the lesser. */
type Density = readonly [gx: number, gy: number];
const DENSITIES: Density[] = [[1, 1], [2, 2], [2.2, 2.2], [2.5, 2.5], [3, 3], [2.5, 2.2]];
const kOf = ([gx, gy]: Density) => Math.min(gx, gy);
const TARGET = [610, 290] as const;
const TILE = 32;
/** Design points: the felt's dark corner, and round the lamp. */
const TILES = [[0, 0], [TARGET[0] - TILE / 2, TARGET[1] - TILE / 2]] as const;
const FELTS = ["verde", "blu", "bordeaux", "notte"] as const;

const LEVEL = 1 / 255;

type CK = any;
let ck: CK;
let live: CK;
let rest: CK;
let hand: CK;

before(async () => {
  const init = require("canvaskit-wasm/bin/full/canvaskit.js");
  ck = await init({ locateFile: (f: string) => require.resolve(`canvaskit-wasm/bin/full/${f}`) });
  const make = (sksl: string, name: string) => {
    const errors: string[] = [];
    const effect = ck.RuntimeEffect.Make(sksl, (e: string) => errors.push(e));
    assert.ok(effect, `${name} does not compile as SkSL: ${errors.join("\n")}`);
    return effect;
  };
  live = make(FELT_SKSL, "the felt");
  rest = make(REST_SKSL, "the settled felt");
  hand = make(HAND_SKSL, "the hand-over");
});

function flat(effect: CK, values: FeltUniforms): Float32Array {
  const out = new Float32Array(effect.getUniformFloatCount());
  for (let i = 0; i < effect.getUniformCount(); i++) {
    const name = effect.getUniformName(i);
    const v = values[name];
    assert.ok(v !== undefined, `no value for ${name}`);
    out.set(typeof v === "number" ? [v] : v, effect.getUniform(i).slot);
  }
  return out;
}

type Layer = [shader: CK, alpha: number];

/** The tile at `origin`, `TILE` points square, drawn at `g` device pixels a point: each layer over the last, at its paint's alpha. */
function draw(surface: CK, [gx, gy]: Density, origin: readonly [number, number], layers: CK | Layer[]) {
  const canvas = surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.save();
  canvas.scale(gx, gy);
  canvas.translate(-origin[0], -origin[1]);
  for (const [shader, alpha] of Array.isArray(layers) ? layers : [[layers, 1] as Layer]) {
    const paint = new ck.Paint();
    paint.setShader(shader);
    paint.setAlphaf(alpha);
    canvas.drawRect(ck.XYWHRect(origin[0], origin[1], TILE, TILE), paint);
    paint.delete();
  }
  canvas.restore();
  surface.flush();
}

const sides = ([gx, gy]: Density) => [Math.round(TILE * gx), Math.round(TILE * gy)] as const;

function floats(g: Density, origin: readonly [number, number], shader: CK | Layer[]): Float32Array {
  const [width, height] = sides(g);
  const info = { width, height, colorType: ck.ColorType.RGBA_F32, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB };
  const mem = ck.Malloc(Float32Array, width * height * 4);
  const surface = ck.MakeRasterDirectSurface(info, mem, width * 16);
  draw(surface, g, origin, shader);
  const out = Float32Array.from(mem.toTypedArray());
  surface.delete();
  ck.Free(mem);
  return out;
}

/** A tile as the felt bakes it: an 8-bit surface, read back nearest at the pixel it was baked on. */
function baked(g: Density, origin: readonly [number, number], shader: CK): CK {
  const [width, height] = sides(g);
  const place = ck.Matrix.multiply(ck.Matrix.translated(origin[0], origin[1]), ck.Matrix.scaled(1 / g[0], 1 / g[1]));
  const surface = ck.MakeSurface(width, height);
  draw(surface, g, origin, shader);
  const image = surface.makeImageSnapshot();
  const child = image.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Nearest, ck.MipmapMode.None, place);
  surface.delete();
  image.delete();
  return child;
}

/** A settled felt's tile: its ends baked as the canvas bakes them, the live felt with the lamp `lean` of the way across its sway, and the shaders that lay them. */
function settledTile(stops: readonly string[], g: Density, lean: number, origin: readonly [number, number], flare = 0.4) {
  const [tx, ty] = TARGET;
  const base = { ...feltUniforms(stops as never, kOf(g)), ...lightUniforms(1) };
  const own = (dx: number, flare: number) => live.makeShader(flat(live, { ...base, uLamp: [tx + dx, ty - LIGHT_ABOVE], uFlare: flare }));
  const ends = [-SWAY, SWAY].map((dx) => {
    const shader = own(dx, 0);
    const child = baked(g, origin, shader);
    shader.delete();
    return child;
  });
  const lit = own((2 * lean - 1) * SWAY, flare);
  const values: FeltUniforms = { ...base, uLamp: [tx + (2 * lean - 1) * SWAY, ty - LIGHT_ABOVE], uFlare: flare, uLean: lean };
  const settled = rest.makeShaderWithChildren(flat(rest, { uLean: lean }), ends);
  const handed = (w: number) => hand.makeShaderWithChildren(flat(hand, { ...values, uW: w }), ends);
  const free = () => [lit, settled, ...ends].forEach((s) => s.delete());
  return { ends, lit, settled, handed, free };
}

/** The felt at `w`, through the draws `settledDraws` picks. */
function felt(g: Density, origin: readonly [number, number], tile: ReturnType<typeof settledTile>, w: number): Float32Array {
  const d = settledDraws(w);
  const handed = tile.handed(w);
  const out = floats(g, origin, [
    [tile.settled, d.cross],
    [handed, d.hand],
  ]);
  handed.delete();
  return out;
}

const worstApart = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe("a settled lamp's felt", () => {
  test("a settled felt at rest is one shader of its two ends' reads, so a masked rasteriser never runs the live felt", () => {
    assert.equal(REST_SKSL.match(/\.eval\(/g)?.length, 2);
    for (const term of ["felt(", "uW", "if("]) assert.ok(!REST_SKSL.includes(term), `the settled felt carries ${term}`);
    for (const w of [0, 0.01, 0.5, 1]) assert.ok(settledDraws(w).cross + settledDraws(w).hand === 1, `w ${w} draws the felt ${settledDraws(w).cross + settledDraws(w).hand} times`);
    assert.deepEqual(settledDraws(0), { cross: 1, hand: 0 });
  });

  test("a fading flare hands a settled felt back to its cross a twentieth at a time, from all of it to none", () => {
    const lamp = restingLamp(TABLE_CENTRE);
    lampControls.flare(lamp, false);
    const shares: number[] = [];
    for (let frame = 0; frame < 600; frame++) {
      stepLamp(lamp, 1 / 60, false);
      shares.push(flareShare(lamp.f));
    }
    assert.equal(shares[0], 1);
    assert.equal(shares.at(-1), 0);
    assert.equal(flareShare(FLARE_SEEN), 0);
    const steps = shares.slice(1).map((s, i) => shares[i] - s);
    assert.ok(steps.every((d) => d >= 0), "the share rises while the flare fades");
    assert.ok(Math.max(...steps) < 1 / 20, `a frame hands back ${Math.max(...steps)} of the felt`);
  });

  test("the settled felt is its two ends crossed at 0, the live felt at 1, and the line between them", () => {
    const lean = 0.3;
    for (const g of DENSITIES) {
      for (const origin of TILES) {
        const tile = settledTile(FeltGradients.verde, g, lean, origin);
        const main = floats(g, origin, [
          [tile.ends[0], 1],
          [tile.ends[1], lean],
        ]);
        const lit = floats(g, origin, tile.lit);
        const at = (w: number) => felt(g, origin, tile, w);
        for (const w of [0, 0.01, 0.5, 0.99, 1]) {
          const off = at(w).reduce((m, v, i) => Math.max(m, Math.abs((1 - w) * main[i] + w * lit[i] - v)), 0);
          assert.ok(off < 1e-5, `w ${w}, g ${g}, tile (${origin}): ${(off / LEVEL).toFixed(3)} levels off`);
        }
        const span = worstApart(main, lit);
        for (const [a, b] of [[1, 1 - 1 / 60], [1 / 60, 0]]) {
          const step = worstApart(at(a), at(b));
          assert.ok(step <= span / 60 + 1e-5, `g ${g}, tile (${origin}): w ${a} to ${b} steps ${(step / LEVEL).toFixed(3)} levels, ${(span / 60 / LEVEL).toFixed(3)} at most`);
        }
        tile.free();
      }
    }
  });

  test("a settled felt's crossed ends stay as close to the live felt at its lean as they are, and never drift further", () => {
    const MEAN_CEILING = 0.76;
    const WORST_CEILING = 2.73;
    let sum = 0;
    let n = 0;
    let worst = 0;
    for (const name of FELTS) {
      for (const g of DENSITIES) {
        for (const lean of [0.25, 0.5, 0.75]) {
          const origin = TILES[1];
          const tile = settledTile(FeltGradients[name], g, lean, origin, 0);
          const cross = floats(g, origin, tile.settled);
          const lit = floats(g, origin, tile.handed(1));
          for (let i = 0; i < cross.length; i++) {
            if (i % 4 === 3) continue;
            const d = Math.abs(cross[i] - lit[i]) / LEVEL;
            sum += d;
            n++;
            worst = Math.max(worst, d);
          }
          tile.free();
        }
      }
    }
    console.log(`crossed ends from the live felt: mean ${(sum / n).toFixed(3)}, worst ${worst.toFixed(3)} levels`);
    assert.ok(sum / n <= MEAN_CEILING, `mean ${(sum / n).toFixed(3)} levels, ceiling ${MEAN_CEILING}`);
    assert.ok(worst <= WORST_CEILING, `worst ${worst.toFixed(3)} levels, ceiling ${WORST_CEILING}`);
  });
});
