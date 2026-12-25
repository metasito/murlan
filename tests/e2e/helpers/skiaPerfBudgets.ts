// A target (RULES.md 52), set by docs/adr/0018-the-skia-table-is-held-to-counted-budgets.md and moved by docs/adr/0025-the-old-tables-targets-retire.md.

/** Per window of tests/e2e/skiaPerf.spec.ts: between them, every draw and style write the counters see. */
export interface WindowBudget {
  /** WebGL draw calls on the page's canvases, per frame. */
  glDrawsPerFrame: number;
  /** 2D clears, image draws and fills on the page's canvases, through the window. */
  canvas2dDraws: number;
  /** Draws on canvases outside the document, through the window. */
  offscreenDraws: number;
  readPixels: number;
  /** Style attribute writes anywhere under `game-root`, through the window. */
  styleWrites: number;
  /** Of `styleWrites`, those inside a card's view. */
  cardStyles?: number;
  /** Of `cardStyles`, the least a window that played must show: fewer and nothing moved. */
  cardStylesFloor?: number;
  /** Elements in the document, the most any frame of the window counted. */
  domNodes: number;
  /** The least `domNodes` a window that saw the table reads: about 90% of what it measured. */
  domNodesFloor: number;
  /** Of `domNodes`, those with a computed transform, the most any frame counted. */
  transformed: number;
  transformedFloor: number;
}

/** One set over two tables, the canvas felt and the still picture: each ceiling is over the higher count, each floor under the lower. */
export const BUDGETS = {
  rest: { glDrawsPerFrame: 0, canvas2dDraws: 0, offscreenDraws: 0, readPixels: 0, styleWrites: 0, domNodes: 652, domNodesFloor: 577, transformed: 127, transformedFloor: 74 },
  turn: { glDrawsPerFrame: 7.7, canvas2dDraws: 7067, offscreenDraws: 10, readPixels: 6, styleWrites: 2843, cardStyles: 952, cardStylesFloor: 467, domNodes: 766, domNodesFloor: 622, transformed: 155, transformedFloor: 83 },
} as const satisfies Record<string, WindowBudget>;
