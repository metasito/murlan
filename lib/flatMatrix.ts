// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

type Turn = `${number}deg`;
export type Op =
  | { translateX: number }
  | { translateY: number }
  | { perspective: number }
  | { rotateX: Turn }
  | { rotateY: Turn }
  | { rotateZ: Turn }
  | { scale: number };

/** `a` and `b`, two columns of a column-major 4×4, turned into `p·a + q·b` and `r·a + s·b`. */
function turned(m: number[], a: number, b: number, p: number, q: number, r: number, s: number) {
  "worklet";
  for (let i = 0; i < 4; i++) {
    const [x, y] = [m[a + i], m[b + i]];
    m[a + i] = p * x + q * y;
    m[b + i] = r * x + s * y;
  }
}

/** The one matrix `ops` come to for a flat view, with every point of it left at one depth. */
export function flatMatrix(ops: readonly Op[]): number[] {
  "worklet";
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const op of ops) {
    if ("translateX" in op) turned(m, 12, 0, 1, op.translateX, 0, 1);
    else if ("translateY" in op) turned(m, 12, 4, 1, op.translateY, 0, 1);
    else if ("perspective" in op) turned(m, 8, 12, 1, -1 / op.perspective, 0, 1);
    else if ("scale" in op) turned(m, 0, 4, op.scale, 0, 0, op.scale);
    else {
      const [axis, by] = "rotateX" in op ? ([0, op.rotateX] as const) : "rotateY" in op ? ([1, op.rotateY] as const) : ([2, op.rotateZ] as const);
      const angle = (parseFloat(by) * Math.PI) / 180;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      if (axis === 0) turned(m, 4, 8, c, s, -s, c);
      else if (axis === 1) turned(m, 0, 8, c, -s, s, c);
      else turned(m, 0, 4, c, s, -s, c);
    }
  }
  // A flat view has no depth to put in, and nothing reads the depth that comes out but to sort.
  [m[2], m[6], m[14]] = [0, 0, 0];
  [m[8], m[9], m[10], m[11]] = [0, 0, 1, 0];
  return m;
}
