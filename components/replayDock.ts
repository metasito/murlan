// How the replay transport spends the dock's width: the full row where there is room, and a
// compact one (no restart, no jump, no counter text) where the scrub bar would be squeezed.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";

export const MIN_SCRUB_W = 120;
export const COUNTER_W = 88;
const FULL_KEYS = 8;
const COMPACT_KEYS = 6;

function scrubWidth(dockW: number, compact: boolean): number {
  const keys = compact ? COMPACT_KEYS : FULL_KEYS;
  const gap = compact ? Spacing.xs : Spacing.sm;
  const items = keys + (compact ? 0 : 1) + 1;
  const pad = 2 * (compact ? Spacing.sm : Spacing.md);
  return dockW - pad - keys * TOUCH_TARGET_MIN - (compact ? 0 : COUNTER_W) - (items - 1) * gap;
}

export function transportPlan(dockW: number): { compact: boolean; scrubW: number } {
  const compact = scrubWidth(dockW, false) < MIN_SCRUB_W;
  return { compact, scrubW: scrubWidth(dockW, compact) };
}
