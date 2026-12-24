// tests/ui-rules/lampShape.test.ts — the shipped felt, rendered by CanvasKit round the seats every
// phone lays out, lights the seat on move above the rest, and every seat about the same (D1, Q3).
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { FlyDirection } from "../../components/seatLayout.ts";
import { FELT_SKSL, feltUniforms, type FeltUniforms } from "../../components/table/feltShader.ts";
import { LIGHT_ABOVE, designScale, lampPools, lightUniforms } from "../../components/table/lampRig.ts";
import { ANNULUS_OUTER, feltOnly, legibilityRing } from "../../components/table/legibilityRing.ts";
import { LAMP_FLOOR, LAMP_SYMMETRY, annulusLuminance, evenness, legibility } from "../../lib/diagnostics/lampLegibility.ts";
import { FeltGradients } from "../../lib/tokens.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { INSETS, phoneTable } from "../helpers/phoneTable.ts";

const require = createRequire(import.meta.url);

/** CanvasKit's CPU raster runs the felt at about 100k px/s; at 3 px a point the sides read up to 0.15 brighter. */
const PER_PT = 1;
const SEATS: readonly FlyDirection[] = ["bottom", "right", "top", "left"];
/** CI's raster is ~7× slower, so one phone: the squarest table, whose seats crowd the edges, measured worst. */
const TIGHTEST = PHONES.reduce((a, b) => (b.width / b.height < a.width / a.height ? b : a));

type CanvasKit = any;
let ck: CanvasKit;
let effect: any;

before(async () => {
  const init = require("canvaskit-wasm/bin/full/canvaskit.js");
  ck = await init({ locateFile: (f: string) => require.resolve(`canvaskit-wasm/bin/full/${f}`) });
  const errors: string[] = [];
  effect = ck.RuntimeEffect.Make(FELT_SKSL, (e: string) => errors.push(e));
  assert.ok(effect, `the felt does not compile as SkSL: ${errors.join("\n")}`);
});

function packed(values: FeltUniforms): Float32Array {
  const names = Array.from({ length: effect.getUniformCount() }, (_, i) => effect.getUniformName(i) as string);
  for (const name of Object.keys(values)) assert.ok(names.includes(name), `${name} is not a uniform of the shipped felt`);
  const floats = new Float32Array(effect.getUniformFloatCount());
  names.forEach((name, i) => {
    const v = values[name];
    if (v === undefined) throw new Error(`no value for ${name}`);
    const { slot } = effect.getUniform(i);
    if (typeof v === "number") floats[slot] = v;
    else floats.set(v, slot);
  });
  return floats;
}

type Point = { x: number; y: number };

/** The felt round each seat with the lamp at rest over `onMove`. */
function seatMeans(width: number, height: number, anchors: Record<FlyDirection, Point>, stops: readonly string[], onMove: FlyDirection) {
  const { sx, sy } = designScale(width, height);
  const [x, y, reach] = lampPools(anchors, width, height)[onMove];
  const floats = packed({
    ...feltUniforms(stops as never, PER_PT * Math.min(sx, sy)),
    uLamp: [x, y - LIGHT_ABOVE],
    uFlare: 0,
    ...lightUniforms(reach),
  });
  const surface = ck.MakeSurface(width * PER_PT, height * PER_PT);
  const canvas = surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.scale(PER_PT * sx, PER_PT * sy);
  const shader = effect.makeShader(floats);
  const paint = new ck.Paint();
  paint.setShader(shader);
  const r = ANNULUS_OUTER + 1;
  for (const a of Object.values(anchors)) canvas.drawOval(ck.XYWHRect(a.x / sx - r, a.y / sy - r, 2 * r, 2 * r), paint);
  const info = { width: width * PER_PT, height: height * PER_PT, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB };
  const data = canvas.readPixels(0, 0, info) as Uint8Array;
  paint.delete();
  shader.delete();
  surface.delete();
  const pixels = feltOnly({ width: info.width, height: info.height, data }, { width, height });
  const ring = legibilityRing({ width, height });
  return Object.fromEntries(SEATS.map((s) => [s, annulusLuminance(pixels, anchors[s], PER_PT, ring)])) as Record<FlyDirection, number>;
}

describe("the light round the seats, in the shipped SkSL", () => {
  for (const [felt, stops] of Object.entries(FeltGradients)) {
    test(`on ${felt}: the seat on move out-lights the rest, the same at every seat`, () => {
      const rows = [TIGHTEST].flatMap(({ name, width, height }) =>
        Object.entries(INSETS).map(([insets, edges]) => {
          const anchors = phoneTable(width, height, edges).anchors;
          const ratios = SEATS.map((s) => legibility(seatMeans(width, height, anchors, stops, s), s));
          return { at: `${name} at ${insets}`, ratios, even: evenness(ratios) };
        })
      );
      for (const { at, ratios, even } of rows) {
        SEATS.forEach((s, i) => assert.ok(ratios[i] >= LAMP_FLOOR, `${at}: ${s} on move reads ${ratios[i].toFixed(2)}× the brightest other seat, under ${LAMP_FLOOR}`));
        assert.ok(even >= LAMP_SYMMETRY, `${at}: the worst seat ÷ the best is ${even.toFixed(2)}, under ${LAMP_SYMMETRY}`);
      }
    });
  }
});
