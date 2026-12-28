import { Layer } from "../../lib/tokens.ts";
import type { PlayRole } from "./trick.ts";

const ROLE_RANK: Record<PlayRole, number> = { buried: 0, beaten: 1, top: 2 };
const SWEPT_Z = Layer.sheet;

/** A pile play's `zIndex`: resting by its role, the sweep over the moments, a flight over the sweep. */
export function pileGroupZ(flying: boolean, sweep: boolean, role: PlayRole): number {
  return flying ? SWEPT_Z + ROLE_RANK.top + 1 : (sweep ? SWEPT_Z : Layer.table) + ROLE_RANK[role];
}
