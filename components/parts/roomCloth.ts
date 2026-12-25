// The pictures of a room's inside, and where their cloth lies.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
export type RoomShape = "wide" | "mid" | "tall";
interface Size { width: number; height: number }

/** Each picture's own width over its height: the one nearest a window is stretched to it. */
const SHAPES: Record<RoomShape, number> = { wide: 2.1, mid: 1.45, tall: 0.463 };

/** The cloth between the innermost steps of the pictures that lie down, in shares of the window. */
const CLOTH = { wide: { x: 0.119, y: 0.179, right: 0.88, foot: 0.833 }, mid: { x: 0.156, y: 0.2, right: 0.844, foot: 0.814 } } as const;

export function roomShape({ width, height }: Size): RoomShape {
  const off = (shape: RoomShape) => Math.abs(Math.log(width / height / SHAPES[shape]));
  return (Object.keys(SHAPES) as RoomShape[]).reduce((best, shape) => (off(shape) < off(best) ? shape : best));
}

/** The room's cloth in a window that lies down. */
export function roomCloth(window: Size): { x: number; y: number; w: number; h: number } {
  const at = CLOTH[roomShape(window) === "wide" ? "wide" : "mid"];
  return { x: at.x * window.width, y: at.y * window.height, w: (at.right - at.x) * window.width, h: (at.foot - at.y) * window.height };
}
