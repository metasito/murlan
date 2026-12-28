export const DESIGN = { width: 874, height: 402 } as const;

/** Design points to the table's own: it stretches to the window it is given. */
export function designScale(width: number, height: number): { sx: number; sy: number } {
  "worklet";
  return { sx: width / DESIGN.width, sy: height / DESIGN.height };
}
