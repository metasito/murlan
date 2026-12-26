// The curves the camera and the table's own clocks move along.
//
// JSX-free, runtime imports none — docs/agents/checks.md, "Node's TypeScript loader".

export function clamp01(v: number): number {
  "worklet";
  return Math.min(1, Math.max(0, v));
}

export function mix(a: number, b: number, t: number): number {
  "worklet";
  return a + (b - a) * t;
}

/** How far `v` has come on the way between two values, held to its ends. */
export function along(v: number, from: number, to: number): number {
  "worklet";
  return clamp01((v - from) / (to - from));
}

export function smooth(v: number): number {
  "worklet";
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

export type Curve = "linear" | "in" | "out" | "outLong" | "inOut" | "inOutSoft" | "back";

const OVERSHOOT = 1.25;

export function eased(t: number, curve: Curve): number {
  "worklet";
  switch (curve) {
    case "in":
      return t * t * (1.6 * t - 0.6 * t * t);
    case "out":
      return 1 - (1 - t) ** 3;
    case "outLong":
      return 1 - (1 - t) ** 4;
    case "inOut":
      return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    case "inOutSoft":
      return t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    case "back":
      return 1 + (OVERSHOOT + 1) * (t - 1) ** 3 + OVERSHOOT * (t - 1) ** 2;
    default:
      return t;
  }
}
