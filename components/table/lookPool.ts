// PROTOTYPE (claude/table-look-proto): the one light a still look bakes, hung over the middle of the table.
import type { Pool } from "./lampRig.ts";

/** Halfway from the middle of the table toward the viewer's seat, where today's lamp spends most of a round. */
export function studioPool(centre: Pool, viewer: Pool): Pool {
  return [centre[0], (centre[1] + viewer[1]) / 2, (centre[2] + viewer[2]) / 2];
}
