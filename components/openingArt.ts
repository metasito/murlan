// The opening's pictures, all in one file (assets/images/home/opening.webp), and where each stands in
// the logo. `cut` is in the file's pixels; every other number is in the logo's own units, 2000 to the
// width of its dark plate, from the plate's top left corner.

export type Quad = readonly [x: number, y: number, w: number, h: number];

export interface Piece {
  cut: Quad;
  box: Quad;
}

export const SHEET = { w: 926, h: 1149 };

export const PLATE: Piece = { cut: [3, 3, 806, 426], box: [124, 92, 1752, 926] };

/** MURLAN, then ROYALE. */
export const LETTERS: readonly Piece[] = [
  { cut: [3, 742, 166, 202], box: [161, 164, 361, 440] },
  { cut: [424, 432, 126, 218], box: [520, 118, 274, 473] },
  { cut: [553, 432, 121, 218], box: [812, 107, 264, 474] },
  { cut: [677, 432, 76, 218], box: [1090, 109, 166, 473] },
  { cut: [756, 432, 136, 212], box: [1255, 131, 296, 460] },
  { cut: [341, 742, 137, 195], box: [1553, 181, 298, 424] },
  { cut: [382, 947, 147, 144], box: [150, 623, 319, 312] },
  { cut: [644, 742, 149, 151], box: [460, 607, 323, 329] },
  { cut: [3, 947, 134, 150], box: [782, 606, 292, 325] },
  { cut: [140, 947, 148, 149], box: [1073, 607, 322, 324] },
  { cut: [291, 947, 88, 147], box: [1401, 613, 192, 320] },
  { cut: [532, 947, 117, 144], box: [1595, 621, 255, 314] },
];

/** The first letter with the corner cut away that the hat would otherwise not hide. */
export const FIRST_UNDER_HAT: Piece = { cut: [172, 742, 166, 202], box: [161, 164, 361, 440] };

/** The hat turns and lands about its band's middle, given from its own top left corner. */
export const HAT = { cut: [3, 432, 418, 307], w: 909, h: 668, pivot: { x: 510, y: 554 } } as const;
export const SEAT = { x: 312, y: 201 };

/** The suits that fly out as the hat lands. */
export const SUIT_CUTS: readonly Quad[] = [
  [652, 947, 42, 46],
  [697, 947, 45, 46],
  [745, 947, 35, 46],
  [783, 947, 46, 46],
  [832, 947, 42, 46],
  [877, 947, 45, 46],
  [3, 1100, 35, 46],
  [41, 1100, 46, 46],
  [90, 1100, 42, 46],
  [135, 1100, 45, 46],
  [183, 1100, 35, 46],
  [221, 1100, 46, 46],
];
export const GLOW_CUT: Quad = [481, 742, 160, 160];

/** public/logo.webp, the finished logo with its hat, over the same plate. */
export const FINISHED: Quad = [-216, -345, 2093, 1363];
