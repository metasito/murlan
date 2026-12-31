// Every window and safe area the table's layout rules are run over: the phones' own insets, and the
// gesture-bar cells small Androids add.
import type { EdgeInsets } from "../../components/tableFrame.ts";
import { INSETS as PHONE_INSETS } from "../e2e/helpers/phoneTable.ts";

export const INSETS: Record<string, EdgeInsets> = {
  ...PHONE_INSETS,
  "gesture 16": { top: 0, left: 0, bottom: 16, right: 0 },
  "gesture 24": { top: 0, left: 0, bottom: 24, right: 0 },
  "cutout and gesture 24": { top: 0, left: 48, bottom: 24, right: 48 },
};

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
