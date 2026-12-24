import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTextRoom } from "@/components/textRoom";
import { useIsLandscape, useOrientedWindow } from "@/lib/device/orientation";
import { SCREEN_HEADER_H, Spacing } from "@/lib/theme";

export const CONTENT_H_PAD = 20;
/** A window lying down keeps this clear at both sides and over the title row, and this under the slab. */
export const WIDE_MARGIN = 46;
export const WIDE_TOP = 16;
export const WIDE_FOOT = 14;
/** The widest a menu's page grows on a large window. */
export const MENU_MAX_W = 840;
/** The thing beside the slab: as wide as this, or this share of the page, as long as the slab keeps the width its words need. */
const ASIDE = { w: 290, share: 0.4, least: 140 };
const SLAB_NEEDS = 286;
export const ASIDE_GAP = Spacing.lg;

/** The room a page has, from its window, the safe area and the size of its text. */
export interface Page {
  /** The window lies down: the thing a screen is known by stands beside the slab, and otherwise over it. */
  lying: boolean;
  /** Whether that thing has more than what is left of a slab that needs all it has. */
  spare: boolean;
  /** For the thing. */
  w: number;
  h: number;
  /** The slab's own width. */
  slab: number;
  left: number;
  right: number;
}

/** What a page keeps free at either side. */
export function pageSides(lying: boolean, { left, right }: { left: number; right: number }): { left: number; right: number } {
  const margin = lying ? WIDE_MARGIN : CONTENT_H_PAD;
  return { left: Math.max(left + CONTENT_H_PAD, margin), right: Math.max(right + CONTENT_H_PAD, margin) };
}

export function usePage(): Page {
  const lying = useIsLandscape();
  const insets = useSafeAreaInsets();
  const { width, height } = useOrientedWindow();
  const needs = SLAB_NEEDS * useTextRoom();
  const { left, right } = pageSides(lying, insets);
  const across = Math.min(width, MENU_MAX_W) - left - right;
  const spared = across - ASIDE_GAP - needs;
  const wished = Math.min(ASIDE.w, across * ASIDE.share);
  const w = lying ? Math.max(ASIDE.least, Math.min(wished, spared)) : across;
  return {
    lying,
    spare: lying && spared >= wished,
    w,
    h: height - Math.max(insets.top, WIDE_TOP) - SCREEN_HEADER_H - Spacing.cosy - Math.max(insets.bottom, WIDE_FOOT),
    slab: lying ? across - ASIDE_GAP - w : across,
    left,
    right,
  };
}
