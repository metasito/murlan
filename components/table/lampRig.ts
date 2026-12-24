// The table's design window, and the light the browser harness measures a card's shadow against.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
export { DESIGN, designScale } from "./designScale.ts";

/** Design points; reach 1 is the size of the light on the page the owner tuned. */
export type Pool = readonly [x: number, y: number, reach: number];

/** The light hangs this far above the pool it throws. */
export const LIGHT_ABOVE = 40;
