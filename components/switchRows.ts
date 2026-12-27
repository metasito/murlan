// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";

/** How tall `count` switches are as rows one under the other in `room`, no taller than `most`; null where a finger has no room on one, and they stand two abreast. */
export function switchRow(room: number, count: number, most: number): number | null {
  const row = Math.min(most, room / count - Spacing.slim);
  return row < TOUCH_TARGET_MIN ? null : row;
}
