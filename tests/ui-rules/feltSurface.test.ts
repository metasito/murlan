// tests/ui-rules/feltSurface.test.ts — the table is one smooth surface in the player's colour: no pattern,
// opaque to every corner, dark at its edges, drawn by one body on Skia and on the web fallback, and by a
// CanvasKit at the version Skia pins.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { FELT_BODY, FELT_GLSL, FELT_SKSL, feltUniforms } from "../../components/table/feltShader.ts";
import { DESIGN, LIGHT_ABOVE, lightUniforms, TABLE_CENTRE } from "../../components/table/lampRig.ts";
import { CANVASKIT_VERSION } from "../../lib/canvaskit.ts";
import { FeltGradients } from "../../lib/tokens.ts";

const require = createRequire(import.meta.url);
const { width: W, height: H } = DESIGN;
/** Levels: the steepest fall of the light over a point, the dither and the rounding. A thread, a grain line or a rim is several times that. */
const NEXT_DOOR = 5;

type CK = any;
let ck: CK;
let effect: CK;

before(async () => {
  ck = await require("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f: string) => require.resolve(`canvaskit-wasm/bin/full/${f}`) });
  const errors: string[] = [];
  effect = ck.RuntimeEffect.Make(FELT_SKSL, (e: string) => errors.push(e));
  assert.ok(effect, `the felt does not compile as SkSL: ${errors.join("\n")}`);
});

/** The whole surface at a pixel a point, the lamp resting over the table's centre. */
function drawn(stops: readonly string[]): Uint8Array {
  const [x, y, reach] = TABLE_CENTRE;
  const values: Record<string, number | number[]> = { ...feltUniforms(stops as never, 1), uLamp: [x, y - LIGHT_ABOVE], uFlare: 0, ...lightUniforms(reach) };
  const flat = new Float32Array(effect.getUniformFloatCount());
  for (let i = 0; i < effect.getUniformCount(); i++) flat.set([values[effect.getUniformName(i)]].flat(), effect.getUniform(i).slot);
  const surface = ck.MakeSurface(W, H);
  const paint = new ck.Paint();
  const shader = effect.makeShader(flat);
  paint.setShader(shader);
  surface.getCanvas().drawRect(ck.XYWHRect(0, 0, W, H), paint);
  const data = surface.getCanvas().readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB }) as Uint8Array;
  [paint, shader, surface].forEach((o) => o.delete());
  return data;
}

describe("the table's surface", () => {
  test("Skia and the web fallback draw it with one body, at the CanvasKit version react-native-skia depends on", () => {
    assert.ok(FELT_SKSL.includes(FELT_BODY) && FELT_GLSL.includes(FELT_BODY));
    const skia = JSON.parse(fs.readFileSync(require.resolve("@shopify/react-native-skia/package.json"), "utf8"));
    assert.equal(CANVASKIT_VERSION, skia.dependencies["canvaskit-wasm"]);
  });

  for (const [name, stops] of Object.entries(FeltGradients))
    test(`${name}: smooth, opaque to the corners and dark at every edge`, () => {
      const px = drawn(stops);
      const at = (x: number, y: number) => [0, 1, 2, 3].map((c) => px[(y * W + x) * 4 + c]);
      const light = (x: number, y: number) => at(x, y).slice(0, 3).reduce((a, b) => a + b);
      let worst = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const here = at(x, y);
          assert.equal(here[3], 255, `the surface is see-through at ${x},${y}`);
          for (const [nx, ny] of [[x + 1, y], [x, y + 1]]) if (nx < W && ny < H) at(nx, ny).forEach((v, c) => (worst = Math.max(worst, Math.abs(v - here[c]))));
        }
      assert.ok(worst <= NEXT_DOOR, `two neighbouring pixels are ${worst} levels apart: something is drawn on the surface`);
      const centre = light(W >> 1, H >> 1);
      for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1], [0, H >> 1], [W - 1, H >> 1], [W >> 1, 0], [W >> 1, H - 1]])
        assert.ok(light(x, y) < centre / 2, `${x},${y} carries ${light(x, y)} of the centre's ${centre}`);
    });
});
