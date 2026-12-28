// What a figure at the table does when something happens to it: which face it makes, for how long, and how it moves.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { isGrandTier, type ImpactTier } from "../impact.ts";
import type { Mood } from "../parts/Eyes.tsx";
import type { FlyDirection, OpponentSide } from "../seatLayout.ts";

/** `gloat`: it threw a bomb or a royal straight. `recoil`: somebody else did. `flinch`: its own high play was beaten. `hop`: a trick came to it, or its last card went. `puts`: a play of its own landed. The rest are what a player says with a reaction. */
export type Act = "nod" | "puts" | "gloat" | "recoil" | "flinch" | "hop" | "laugh" | "rage" | "awe";

interface Acting {
  mood: Mood;
  /** How long the face stays. */
  feels: number;
  moves: number;
}

const SAID = 1600;
const STRUCK = 700;
const PUT = 260;
export const ACTS: Readonly<Record<Act, Acting>> = {
  nod: { mood: "shut", feels: 180, moves: 180 },
  puts: { mood: "calm", feels: PUT, moves: PUT },
  gloat: { mood: "glad", feels: STRUCK, moves: STRUCK },
  recoil: { mood: "sour", feels: STRUCK, moves: STRUCK },
  flinch: { mood: "calm", feels: 380, moves: 380 },
  hop: { mood: "glad", feels: 1100, moves: 320 },
  laugh: { mood: "glad", feels: SAID, moves: SAID },
  rage: { mood: "cross", feels: SAID, moves: SAID },
  awe: { mood: "startled", feels: SAID, moves: SAID },
};

const REACH = { nod: 6, puts: 7, recoil: 10, flinch: 6, hop: 10 };
const HOP_GROWS = 0.08;
const TILTS = { recoil: 7, flinch: 5 };
/** How much larger a figure stands while it says something, how long it takes to grow, and what it does meanwhile. */
const SAYS = { grows: 0.15, in: 160, shakes: 3, bounces: 3, turns: 5 };

/** What the figure of `seat` does as a play lands, or null: `holdsOne` where it has a single card left. */
export function actAtLanding({ by, struck, tier, goingOut, catchUp }: { by: number; struck: number; tier: ImpactTier; goingOut: boolean; catchUp: boolean }, seat: number, holdsOne: boolean): Act | null {
  "worklet";
  if (catchUp) return null;
  if (isGrandTier(tier)) return by === seat ? "gloat" : "recoil";
  if (by !== seat) return struck === seat ? "flinch" : null;
  return goingOut ? "hop" : holdsOne ? "gloat" : "puts";
}

export type Watched = FlyDirection | "pile";
const PLACES: Readonly<Record<Watched, { x: number; y: number }>> = { left: { x: -1, y: -0.15 }, right: { x: 1, y: -0.15 }, top: { x: 0, y: -0.9 }, bottom: { x: 0, y: 1 }, pile: { x: 0, y: 0 } };
/** How far a figure's eyes go to look at something, in points of the furniture: to the edge of its visor, and `down` from the top seat, whose hand is right under them. */
const GLANCE = { x: 7.5, y: 2.6, down: 1.2 };
/** How far its head turns after them, in degrees. */
const HEAD_TURNS = 5;
/** Where the eyes of the figure on this side stand as it looks at `at`: at the play while the turn is its own. */
export function glance(side: OpponentSide, at: Watched): { x: number; y: number; head: number } {
  "worklet";
  const [from, to] = [PLACES[side], PLACES[at === side ? "pile" : at]];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const far = Math.hypot(dx, dy);
  return { x: (GLANCE.x * dx) / far, y: ((side === "top" ? GLANCE.down : GLANCE.y) * dy) / far, head: dx / far };
}

/** The turn of the head as it follows its eyes `head` of the way to one side, -1 to 1. Never a step aside too: it stays so for a whole turn, and the table's rim is close by. */
export function headTurn(head: number): number {
  "worklet";
  return HEAD_TURNS * head;
}

export interface ActPose { x: number; y: number; scale: number; rot: number }

/** Where an act has its figure `ms` after it began, in points of the furniture: at rest before, and once it is over. `away` is the way from the table's middle. */
export function actPose(act: Act, ms: number, away: { x: number; y: number }): ActPose {
  "worklet";
  const { moves } = ACTS[act];
  const k = ms / moves;
  if (k <= 0 || k >= 1) return { x: 0, y: 0, scale: 1, rot: 0 };
  const up = Math.sin(Math.PI * k);
  if (act === "nod") return { x: 0, y: REACH.nod * up, scale: 1, rot: 0 };
  // Thrown back at once, and slower home.
  const struck = Math.sin(Math.PI * Math.pow(k, 0.4));
  if (act === "recoil" || act === "flinch") return { x: away.x * REACH[act] * struck, y: away.y * REACH[act] * struck, scale: 1, rot: (away.x < 0 ? -1 : 1) * TILTS[act] * struck };
  if (act === "puts") return { x: -away.x * REACH.puts * struck, y: -away.y * REACH.puts * struck, scale: 1, rot: 0 };
  if (act === "gloat") return { x: 0, y: 0, scale: 1 + HOP_GROWS * struck, rot: 0 };
  if (act === "hop") return { x: 0, y: -REACH.hop * up, scale: 1 + HOP_GROWS * up, rot: 0 };
  const large = Math.min(1, ms / SAYS.in, (moves - ms) / SAYS.in);
  const fades = Math.max(0, 1 - ms / (moves * 0.6));
  const beat = Math.sin((ms / 1000) * 2 * Math.PI * 6) * fades;
  return {
    x: act === "rage" ? SAYS.shakes * beat : 0,
    y: act === "laugh" ? -SAYS.bounces * Math.abs(beat) : 0,
    scale: 1 + SAYS.grows * large,
    rot: act === "awe" ? -SAYS.turns * large : 0,
  };
}
