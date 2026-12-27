// The pictures of a room's inside, and where their cloth lies.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
export type RoomShape = "wide" | "mid" | "tall";
interface Size { width: number; height: number }

/** Each picture's own width over its height: the one nearest a window is stretched to it. */
const SHAPES: Record<RoomShape, number> = { wide: 2.1, mid: 1.45, tall: 0.463 };

/** The cloth inside the innermost step of each picture, in shares of the window. */
const CLOTH: Record<RoomShape, { x: number; y: number; right: number; foot: number }> = {
  wide: { x: 0.0403, y: 0.169, right: 0.9597, foot: 0.979 },
  mid: { x: 0.0441, y: 0.1171, right: 0.9559, foot: 0.9829 },
  tall: { x: 0.0256, y: 0.076, right: 0.9744, foot: 0.969 },
};

/** How round it is, in shares of the window's shorter side. */
const CORNER = 0.062;

export function roomShape({ width, height }: Size): RoomShape {
  const off = (shape: RoomShape) => Math.abs(Math.log(width / height / SHAPES[shape]));
  return (Object.keys(SHAPES) as RoomShape[]).reduce((best, shape) => (off(shape) < off(best) ? shape : best));
}

/** The room's cloth in this window: what stands in a room stands on it, clear of its steps. */
export function roomCloth(window: Size): { x: number; y: number; w: number; h: number; corner: number } {
  const at = CLOTH[roomShape(window)];
  return { corner: CORNER * Math.min(window.width, window.height), x: at.x * window.width, y: at.y * window.height, w: (at.right - at.x) * window.width, h: (at.foot - at.y) * window.height };
}
