import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsLandscape, useOrientedWindow } from "@/lib/device/orientation";
import { SCREEN_HEADER_H, Spacing } from "@/lib/theme";

export const CONTENT_H_PAD = 20;
/** A window lying down keeps this clear at both sides and over the title row, and this under the slab. */
export const WIDE_MARGIN = 46;
export const WIDE_TOP = 16;
export const WIDE_FOOT = 14;
/** The widest a menu's page grows on a large window. */
export const MENU_MAX_W = 840;
const ASIDE_W = 290;
/** On a small phone lying down, this share of the page. */
const ASIDE_SHARE = 0.4;
/** Narrower than this, a phone lying down is a small one. */
export const NARROW_FROM = 750;

/** What there is for the thing beside the slab, and whether the window lies down for it to stand there. */
export function useAside(): { lying: boolean; w: number; h: number } {
  const lying = useIsLandscape();
  const insets = useSafeAreaInsets();
  const { width, height } = useOrientedWindow();
  return {
    lying,
    w: lying ? (width < NARROW_FROM ? (width - 2 * WIDE_MARGIN) * ASIDE_SHARE : ASIDE_W) : Math.min(width, MENU_MAX_W) - 2 * CONTENT_H_PAD,
    h: height - Math.max(insets.top, WIDE_TOP) - SCREEN_HEADER_H - Spacing.cosy - Math.max(insets.bottom, WIDE_FOOT),
  };
}
