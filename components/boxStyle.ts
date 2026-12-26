// JSX-free, no runtime import — docs/agents/checks.md, "Node's TypeScript loader".
interface Box { x: number; y: number; w: number; h: number }

/** A box as the style that lays a view on it, `unit` times as large. */
export function boxStyle({ x, y, w, h }: Box, unit = 1) {
  "worklet";
  return { left: x * unit, top: y * unit, width: w * unit, height: h * unit };
}

/** The same for a view that brings no style of its own. */
export const absoluteBox = (box: Box, unit = 1) => ({ position: "absolute" as const, ...boxStyle(box, unit) });
