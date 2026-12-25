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
const ASIDE = { w: 204, share: 0.28, least: 140 };
const SLAB_NEEDS = 286;
/** The row of a screen's views under its title, where the window stands upright. */
export const HEADER_TABS_H = 60;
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
  /** From there to the window's near edge. */
  foot: number;
  /** From side to side, for a screen with no slab. */
  across: number;
  /** Where what is under the title row begins. */
  top: number;
  /** The slab's own width. */
  slab: number;
  left: number;
  right: number;
}

/** The middle of the title row, from the window's upper edge. */
export const titleMiddle = ({ top, lying }: Page): number => top - (lying ? Spacing.cosy : Spacing.xs) - SCREEN_HEADER_H / 2;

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
  const top = Math.max(insets.top, lying ? WIDE_TOP : CONTENT_H_PAD) + SCREEN_HEADER_H + (lying ? Spacing.cosy : Spacing.xs);
  const w = lying ? Math.max(ASIDE.least, Math.min(wished, spared)) : across;
  const foot = Math.max(insets.bottom, lying ? WIDE_FOOT : CONTENT_H_PAD);
  return {
    lying,
    spare: lying && spared >= wished,
    w,
    h: height - top - foot,
    foot,
    across,
    top,
    slab: lying ? across - ASIDE_GAP - w : across,
    left,
    right,
  };
}
