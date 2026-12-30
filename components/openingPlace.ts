// Where the logo stands while the opening builds it. public/index.html draws the still word in the
// same place before any script runs; tests/e2e/firstPaint.spec.ts holds the two together.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

type Quad = readonly [x: number, y: number, w: number, h: number];

/** public/logo.webp, the finished logo with its hat, in the units of components/openingArt.ts. */
export const FINISHED: Quad = [-216, -345, 2093, 1363];
/** public/word.webp, the same without the hat. */
export const WORD: Quad = [124, 92, 1752, 926];

/** How much of the window the finished logo may take, and how far down the word's middle stands: the hat needs room over it. */
const ROOM = { ofWidth: 0.57, ofHeight: 0.76, y: 0.555 };

/** Points to one unit of the logo, and the finished logo's middle: the word stands in the middle of the window, the hat to its left. */
export function openingPlace({ width, height }: { width: number; height: number }) {
  const [fx, fy, fw, fh] = FINISHED;
  const u = Math.min((width * ROOM.ofWidth) / fw, (height * ROOM.ofHeight) / fh);
  return { u, cx: width / 2 + (fx + fw / 2 - WORD[0] - WORD[2] / 2) * u, cy: height * ROOM.y + (fy + fh / 2 - WORD[1] - WORD[3] / 2) * u };
}

export function wordBox(window: { width: number; height: number }) {
  const { u } = openingPlace(window);
  const [, , w, h] = WORD;
  return { left: (window.width - w * u) / 2, top: window.height * ROOM.y - (h * u) / 2, width: w * u, height: h * u };
}
