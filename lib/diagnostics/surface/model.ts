// One deal and one bomb as 52 sprites and 3 shades over a still table: the same poses for every way of drawing them.
export type ProofScene = "deal" | "bomb";
export type ProofWay = "views" | "gl" | "2d" | "skia";
export interface ProofProps { way: ProofWay; scene: ProofScene; w: number; h: number }
/** Middle, turn in radians, scale. */
export interface ProofPose { x: number; y: number; turn: number; scale: number }

export const CARD = { w: 84, h: 118 };
export const HAND = 13;
export const CARDS = 52;
export const SHADES = 3;
export const PROOF_MS: Record<ProofScene, number> = { deal: 2700, bomb: 2400 };
/** The atlas: a cell for each face and one for the back, at three pixels a point. */
export const CELL = { w: 256, h: 358, across: 7 };
export const ATLAS = { w: CELL.w * CELL.across, h: CELL.h * 2 + 8 };
export const BACK_CELL = HAND;

export const FACES = [
  require("../../../assets/images/cards/faces/4_of_clubs.webp"),
  require("../../../assets/images/cards/faces/5_of_clubs.webp"),
  require("../../../assets/images/cards/faces/6_of_clubs.webp"),
  require("../../../assets/images/cards/faces/7_of_clubs.webp"),
  require("../../../assets/images/cards/faces/8_of_clubs.webp"),
  require("../../../assets/images/cards/faces/9_of_clubs.webp"),
  require("../../../assets/images/cards/faces/10_of_clubs.webp"),
  require("../../../assets/images/cards/faces/jack_of_clubs.webp"),
  require("../../../assets/images/cards/faces/king_of_clubs.webp"),
  require("../../../assets/images/cards/faces/king_of_diamonds.webp"),
  require("../../../assets/images/cards/faces/king_of_hearts.webp"),
  require("../../../assets/images/cards/faces/king_of_spades.webp"),
  require("../../../assets/images/cards/faces/ace_of_clubs.webp"),
] as number[];
export const BACK = require("../../../assets/images/cards/back_oro.webp") as number;
export const TABLE = require("../../../assets/images/table/cloth_verde.webp") as number;

const KINGS = 8;
const DEAL_STAGGER = 40;
const DEAL_FLIGHT = 420;
const BOMB_FLIGHT = 460;
const BOMB_STAGGER = 70;
const CLOSE_MS = 400;
const LIFT = 34;

export const isFace = (i: number): boolean => i < HAND;
export const movesIn = (scene: ProofScene, i: number): boolean => scene === "deal" || i < HAND;

function slot(i: number, left: number, w: number, h: number): ProofPose {
  "worklet";
  if (i < HAND) return { x: w / 2 + (i - left) * 42, y: h - 48, turn: (i - left) * 0.02, scale: 1 };
  const side = Math.floor((i - HAND) / HAND);
  const k = ((i - HAND) % HAND) - 6;
  if (side === 0) return { x: w / 2 + k * 9, y: 46, turn: k * 0.03, scale: 0.5 };
  return { x: side === 1 ? 96 : w - 96, y: h * 0.42 + k * 8, turn: Math.PI / 2 + k * 0.03, scale: 0.5 };
}

const ease = (k: number): number => {
  "worklet";
  const t = Math.min(1, Math.max(0, k));
  return 1 - (1 - t) * (1 - t) * (1 - t);
};

/** Where card `i` is `ms` into the scene. */
export function proofPose(scene: ProofScene, i: number, ms: number, w: number, h: number): ProofPose {
  "worklet";
  const lies = slot(i, 6, w, h);
  if (scene === "deal") {
    const k = ease((ms - i * DEAL_STAGGER) / DEAL_FLIGHT);
    return { x: w / 2 + (lies.x - w / 2) * k, y: h * 0.4 + (lies.y - h * 0.4) * k - LIFT * 4 * k * (1 - k), turn: lies.turn + (1 - k) * 2.4, scale: lies.scale * (0.6 + 0.4 * k) };
  }
  if (i >= HAND) return lies;
  const thrown = i - KINGS;
  if (thrown >= 0 && thrown < 4) {
    const k = ease((ms - thrown * BOMB_STAGGER) / BOMB_FLIGHT);
    return { x: lies.x + (w / 2 + (thrown - 1.5) * 34 - lies.x) * k, y: lies.y + (h * 0.42 - lies.y) * k - LIFT * 6 * k * (1 - k), turn: lies.turn + (1 - k) * k * 5 + thrown * 0.05 * k, scale: 1 + 1.6 * k * (1 - k) - 0.1 * k };
  }
  const k = ease((ms - BOMB_FLIGHT) / CLOSE_MS);
  const closed = slot(i > KINGS ? i - 4 : i, 4, w, h);
  return { x: lies.x + (closed.x - lies.x) * k, y: lies.y, turn: lies.turn + (closed.turn - lies.turn) * k, scale: 1 };
}

/** How dark shade `s` lies over the whole table. */
export function proofShade(scene: ProofScene, s: number, ms: number): number {
  "worklet";
  const at = (ms - (scene === "deal" ? s * 700 : BOMB_FLIGHT + s * 60)) / (scene === "deal" ? 700 : 1500);
  if (at <= 0 || at >= 1) return 0.04;
  return 0.04 + 0.4 * Math.sin(Math.PI * at);
}
