// The rim's light as the app draws it: a few still pictures laid along it, each lit by the brightest of the rim it covers and gone
// at the next one's middle, so that a light that comes by passes from one to the next. The web strokes the same knots with one gradient
// (particleLayer.web.tsx).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";
import { RIM_ART } from "./clothRect.ts";
import { rimAt, RIM_RUN, RIM_TURNS } from "./lampLight.ts";
import { KNOTS } from "./rimBand.ts";

/** What each picture covers, in the rim's units (`BOXES`, scripts/art/table/finish.py): a straight's about its own middle, the others' from the rim's top left corner. */
export const RIM_BOXES = { along: { x: -75, y: -13, w: 150, h: 26 }, into: { x: -6, y: 22, w: 54, h: 155 }, round: { x: -6, y: -6, w: 108, h: 108 } } as const;
export type RimPicture = keyof typeof RIM_BOXES;

/** `s`: its middle along the rim. `x`, `y`: the picture's middle, `over` it is turned over before it is turned. `long`: how much longer than drawn. */
export interface RimLightPlace { s: number; art: RimPicture; x: number; y: number; turn: number; over: boolean; long: number }

const { from, to } = RIM_TURNS;
const UPRIGHT = 3;
const ACROSS = 5;

const straight = (s: number, space: number): RimLightPlace => ({ s, art: "along", ...rimAt(s), over: false, long: space / (RIM_BOXES.along.w / 2) });
const middleOf = (art: RimPicture) => ({ x: RIM_BOXES[art].x + RIM_BOXES[art].w / 2, y: RIM_BOXES[art].y + RIM_BOXES[art].h / 2 });
const left = (): RimLightPlace[] => {
  const [into, round] = [middleOf("into"), middleOf("round")];
  return [
    ...Array.from({ length: UPRIGHT - 1 }, (_, i) => straight(((i + 1) * from) / UPRIGHT, from / UPRIGHT)),
    { s: from, art: "into", ...into, turn: 0, over: false, long: 1 },
    { s: (from + to) / 2, art: "round", ...round, turn: 0, over: false, long: 1 },
    // The corner's other end is the first one, mirrored about the corner's own slant.
    { s: to, art: "into", x: into.y, y: into.x, turn: -90, over: true, long: 1 },
  ];
};
const across = (RIM_RUN - 2 * to) / ACROSS;
export const RIM_LIGHTS: readonly RimLightPlace[] = [
  ...left(),
  ...Array.from({ length: ACROSS - 1 }, (_, i) => straight(to + (i + 1) * across, across)),
  ...left().reverse().map((l): RimLightPlace => ({ ...l, s: RIM_RUN - l.s, x: RIM_ART.rimW - l.x, turn: -l.turn, over: l.art !== "along" && !l.over })),
];

/** Where each lies in the window, by its middle. */
export const rimLightsIn = (rim: Pick<Rect, "x" | "y" | "w">) => {
  const unit = rim.w / RIM_ART.rimW;
  return RIM_LIGHTS.map(({ art, x, y, turn, over, long }) => ({ art, x: rim.x + x * unit, y: rim.y + y * unit, w: RIM_BOXES[art].w * long * unit, h: RIM_BOXES[art].h * unit, turn, over }));
};

export interface Lit { light: number; colour: string }
export const DARK: Lit = { light: 0, colour: "#ffffff" };

/** How far to either side a light takes what the rim has, and how many knots that is. */
const COVERS = 76;
const KNOTS_COVERED = Math.ceil((COVERS / RIM_RUN) * (KNOTS - 1));

/** How brightly and in what colour the light at `s` shows its stretch of the rim (`layBands`): as its own middle or the brightest knot in it, less the farther off that is, or a light shorter than the way between two would fall between them. */
export function litAt(knots: Float32Array, s: number): Lit {
  "worklet";
  const at = (s / RIM_RUN) * (KNOTS - 1);
  const own = Math.min(KNOTS - 2, Math.floor(at));
  let light = knots[4 * own + 3] * (1 - at + own) + knots[4 * own + 7] * (at - own);
  let of = Math.round(at);
  for (let i = Math.max(0, Math.ceil(at) - KNOTS_COVERED); i <= Math.min(KNOTS - 1, Math.floor(at) + KNOTS_COVERED); i++) {
    const off = ((i - at) * RIM_RUN) / (KNOTS - 1) / COVERS;
    const here = knots[4 * i + 3] * (1 - off * off);
    if (here > light) [light, of] = [here, i];
  }
  if (light === 0) return DARK;
  return { light, colour: `rgb(${Math.round(255 * knots[4 * of])},${Math.round(255 * knots[4 * of + 1])},${Math.round(255 * knots[4 * of + 2])})` };
}
