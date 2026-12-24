// The table's surface: one smooth field of the player's colour, lit where the lamp is and dark at the
// window's edges, as one body both a Skia runtime effect and the web fallback's WebGL bake compile. The
// body keeps GLSL's type names, which SkSL also accepts, so there is one copy of it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { FeltStops } from "../../lib/cosmetics.ts";

const UNIFORMS = `uniform vec2 uLamp;
uniform float uK,uFlare,uPoolR,uVigR;
uniform vec3 uS0,uS1,uS2,uS3,uS4;`;

/** `edge` is 0 at the design's centre and 1 at the middle of each side, past 1 in the corners; the last line is a dither of a level or so, without which a dark 8-bit gradient bands. */
export const FELT_BODY = `vec3 stops(float t){t=clamp(t,0.,1.)*4.;if(t<1.)return mix(uS0,uS1,t);if(t<2.)return mix(uS1,uS2,t-1.);if(t<3.)return mix(uS2,uS3,t-2.);return mix(uS3,uS4,t-3.);}
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec4 felt(vec2 p){
 vec2 v=(p-uLamp)*vec2(1.,1.15);
 float t=clamp((sqrt(dot(v,v)+1600.)-40.)/(uPoolR+uFlare*120.),0.,1.);
 vec3 col=stops(t)*.86+vec3(1.,.9,.74)*pow(1.-t,2.)*(.1+.35*uFlare);
 col*=1.-.45*smoothstep(uVigR*16./54.,uVigR,length(p-uLamp));
 vec2 q=abs(p-vec2(437.,201.))/vec2(437.,201.);
 q*=q;
 col+=uS2*.2*max(0.,1.-dot(q,vec2(.4,.75)));
 float edge=dot(q,q);
 col*=1.-.7*smoothstep(.7,1.5,edge);
 return vec4(col+(h21(floor(p*uK))-.5)/170.,1.);}`;

/** Skia's: `xy` arrives in the table's design points, the felt canvas scales it there. */
export const FELT_SKSL = `${UNIFORMS}\n${FELT_BODY}\nhalf4 main(vec2 xy){return half4(felt(xy));}`;

/** The fallback's one vertex stage: a strip of four corners at attribute 0, covering the target. */
export const QUAD_GLSL = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

/** WebGL's, `uPx` device pixels a point on each axis. */
export const FELT_GLSL = `precision highp float;\nuniform vec2 uRes,uPx;\n${UNIFORMS}\n${FELT_BODY}\nvoid main(){gl_FragColor=felt(vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uPx);}`;

const SETTLED = `uniform shader uA,uB;
uniform float uLean;
half4 settled(vec2 p){half4 b=uB.eval(p)*uLean;return b+uA.eval(p)*(1.-b.a);}`;

/**
 * A settled lamp's felt: lit at either end of its sway, `uA` and `uB`, `uB` laid over `uA` at `uLean`.
 */
export const REST_SKSL = `${SETTLED}\nhalf4 main(vec2 p){return settled(p);}`;

/**
 * The settled felt `uW` of the way to the felt lit where the lamp is: children `uA`, `uB`. No branch on
 * `uW`: a masked rasteriser such as SwiftShader runs both sides of one, so the felt draws `REST_SKSL` alone at 0.
 */
export const HAND_SKSL = `${UNIFORMS}\n${SETTLED}\nuniform float uW;\n${FELT_BODY}\nhalf4 main(vec2 p){return mix(settled(p),half4(felt(p)),uW);}`;

/** Which of a settled felt's draws shows, each one shader: its cross alone while none of it is lit, the hand-over otherwise. */
export function settledDraws(weight: number): { cross: number; hand: number } {
  "worklet";
  return weight > 0 ? { cross: 0, hand: 1 } : { cross: 1, hand: 0 };
}

/** Below this the flare draws nothing an 8-bit felt shows. */
export const FLARE_SEEN = 0.005;
const FLARE_LIT = 0.25;

/** How much of a settled felt a flare of `f` lights live: all of it from `FLARE_LIT` up, none under `FLARE_SEEN`, smoothly between. */
export function flareShare(f: number): number {
  "worklet";
  const t = Math.min(1, Math.max(0, (f - FLARE_SEEN) / (FLARE_LIT - FLARE_SEEN)));
  return t * t * (3 - 2 * t);
}

export type FeltUniforms = Record<string, number | number[]>;

function rgb(hex: string): number[] {
  "worklet";
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

/** Every uniform but the lamp's. `k` is device pixels per design point: the dither's grain. */
export function feltUniforms(stops: FeltStops, k: number): FeltUniforms {
  const out: FeltUniforms = { uK: k };
  stops.forEach((s, i) => (out[`uS${i}`] = rgb(s)));
  return out;
}

/** How dark the lamp's level takes the table at level 0. */
export const SHADE_MAX = 0.85;

export function levelShade(level: number): number {
  "worklet";
  return (1 - level) * SHADE_MAX;
}
