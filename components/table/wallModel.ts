// The wall of a room and the cloth of a table as one plane: standing it is the one, lying down the other, and on
// the way between the two it tips back with one rim round it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { along, eased, mix } from "../../lib/timeline/easing.ts";
import type { Rect } from "../tableLayout.ts";
import { clothOf, RIM_ART } from "./clothRect.ts";

/** The share of the way after which the plane lies still, and the light of the table itself comes up over it. */
export const LIES = 0.84;
/** How far it leans at the middle of its way, and from how many window heights off it is looked at. */
const LEAN = 48;
const FROM = 2.24;
/** Leaning towards the camera its foot would come up into the window: it reaches this much of the window further down. */
const FOOT = 0.42;
/** In shares of the way: the floor round the wall, and the wall's own picture giving way to the table's. */
const FLOOR = { from: 0.05, to: 0.3 };
const TURNS = { from: 0.18, to: 0.52 };

/** How far the wall is down when `gone` of the way is. */
export function wallDown(gone: number): number {
  "worklet";
  return eased(along(gone, 0, LIES), "inOutSoft");
}

/** How much the table under the plane is seen instead of it. */
export function tableLit(gone: number): number {
  "worklet";
  return along(gone, LIES, 1);
}

export function wallPose(k: number, height: number): { perspective: number; lean: number; wall: number; floor: number; shade: number } {
  "worklet";
  const tipped = Math.sin(Math.PI * k);
  return { perspective: FROM * height, lean: LEAN * tipped, wall: 1 - along(k, TURNS.from, TURNS.to), floor: along(k, FLOOR.from, FLOOR.to), shade: Math.min(1, tipped * 1.6) };
}

/** The cloth inside its rim, which is the wall's and the table's at once. */
export interface Sheet {
  x: number;
  y: number;
  right: number;
  foot: number;
  corner: number;
}

export const sheetOf = ({ x, y, w, h, corner }: Rect & { corner: number }): Sheet => ({ x, y, right: x + w, foot: y + h, corner });
export const tableSheet = (rim: Rect): Sheet => sheetOf(clothOf(rim));

/** The sheet with the wall `k` of the way down from `wall` to `table`. */
export function sheetAt(k: number, wall: Sheet, table: Sheet, height: number): Sheet {
  "worklet";
  return {
    x: mix(wall.x, table.x, k),
    y: mix(wall.y, table.y, k),
    right: mix(wall.right, table.right, k),
    foot: mix(wall.foot, table.foot, k) + FOOT * height * Math.sin(Math.PI * k),
    corner: mix(wall.corner, table.corner, k),
  };
}

/** The table's picture is drawn in these pieces, so its corners can be as round as the wall's: the rim and the cloth right under it keep the corners' measure, and only what is plain between them stretches. The last is all of it, for the floor outside the rim. */
export const PIECES = ["floor", "middle", "left", "right", "top", "topLeft", "topRight"] as const;
export type Piece = (typeof PIECES)[number];
/** How far the shadow of the rim reaches onto the cloth, short of the carved suit, in the picture's units. */
const UNDER = 20;
/** How far below the window the pieces reach, in corners. */
const BELOW = 0.6;

interface Span {
  from: number;
  to: number;
}

function lines(sheet: Sheet, table: Sheet): { across: number[]; down: number[] } {
  "worklet";
  const by = sheet.corner / table.corner;
  const unit = (table.corner / (RIM_ART.corner - RIM_ART.rim)) * by;
  const rim = RIM_ART.rim * unit;
  return {
    across: [sheet.x - rim, sheet.x + sheet.corner, sheet.right - sheet.corner, sheet.right + rim],
    down: [sheet.y - rim, sheet.y + UNDER * unit, sheet.y + sheet.corner, sheet.foot + BELOW * table.corner],
  };
}

const AT: Record<Piece, { across: [number, number]; down: [number, number] }> = {
  floor: { across: [0, 3], down: [0, 3] },
  middle: { across: [1, 2], down: [1, 3] },
  left: { across: [0, 1], down: [2, 3] },
  right: { across: [2, 3], down: [2, 3] },
  top: { across: [1, 2], down: [0, 1] },
  topLeft: { across: [0, 1], down: [0, 2] },
  topRight: { across: [2, 3], down: [0, 2] },
};

/** Where `piece` of the table's picture is on the table at rest, in window points. */
export function pieceBox(piece: Piece, table: Sheet): Rect {
  const { across, down } = lines(table, table);
  const at = AT[piece];
  const [x, y] = [across[at.across[0]], down[at.down[0]]];
  return { x, y, w: across[at.across[1]] - x, h: down[at.down[1]] - y };
}

function onto(from: { x: Span; y: Span }, to: { x: Span; y: Span }): [{ translateX: number }, { translateY: number }, { scaleX: number }, { scaleY: number }] {
  "worklet";
  return [
    { translateX: to.x.from - from.x.from },
    { translateY: to.y.from - from.y.from },
    { scaleX: (to.x.to - to.x.from) / (from.x.to - from.x.from) },
    { scaleY: (to.y.to - to.y.from) / (from.y.to - from.y.from) },
  ];
}

/** `piece` moved from the table at rest onto `sheet`, about its own upper left corner. */
export function pieceOnto(piece: Piece, table: Sheet, sheet: Sheet) {
  "worklet";
  const [from, to] = [lines(table, table), lines(sheet, table)];
  const { across: a, down: d } = AT[piece];
  return onto(
    { x: { from: from.across[a[0]], to: from.across[a[1]] }, y: { from: from.down[d[0]], to: from.down[d[1]] } },
    { x: { from: to.across[a[0]], to: to.across[a[1]] }, y: { from: to.down[d[0]], to: to.down[d[1]] } }
  );
}

/** The room's whole picture, whose cloth is `wall`, moved so that this lies on `sheet`; about the window's upper left corner. */
export function wallOnto(wall: Sheet, sheet: Sheet) {
  "worklet";
  const [by, down] = [(sheet.right - sheet.x) / (wall.right - wall.x), (sheet.foot - sheet.y) / (wall.foot - wall.y)];
  return [{ translateX: sheet.x - wall.x * by }, { translateY: sheet.y - wall.y * down }, { scaleX: by }, { scaleY: down }];
}
