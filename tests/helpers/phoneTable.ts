// The table layout GameTable.tsx builds for a window and its safe-area insets, at the scale it
// takes from the window. tests/e2e/lampSeats.spec.ts measures the laid-out
// table; where the two disagree, the spec is right and this is stale.
import type { EdgeInsets } from "../../components/tableFrame.ts";
import { tableLayout, type TableLayout } from "../../components/tableLayout.ts";

export const NO_INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 };

/** Plan 3 L9: none, a landscape iPhone with its Dynamic Island and home bar, and the island alone; then a landscape Android with a status bar over a side cutout. */
export const INSETS: Record<string, EdgeInsets> = {
  "0/0": NO_INSETS,
  "62/21/62": { top: 0, left: 62, bottom: 21, right: 62 },
  "62/0": { top: 0, left: 62, bottom: 0, right: 0 },
  "24/48/0/48": { top: 24, left: 48, bottom: 0, right: 48 },
  "gesture 16": { top: 0, left: 0, bottom: 16, right: 0 },
  "gesture 24": { top: 0, left: 0, bottom: 24, right: 0 },
  "cutout and gesture 24": { top: 0, left: 48, bottom: 24, right: 48 },
};

/** Every window the table is laid out for: the phones, and the small Androids between them. */
export const WINDOWS: readonly { width: number; height: number }[] = [
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 720, height: 360 },
  { width: 844, height: 390 },
  { width: 874, height: 402 },
  { width: 932, height: 430 },
  { width: 956, height: 440 },
];

export function phoneTable(width: number, height: number, insets: EdgeInsets = NO_INSETS): TableLayout {
  return tableLayout({ width, height, insets });
}
