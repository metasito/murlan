import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTextRoom } from "@/components/textRoom";
import { stageChrome } from "@/components/rooms/stageChrome";
import { useIsLandscape, useOrientedWindow, useZoom } from "@/lib/device/orientation";
import { Spacing } from "@/lib/theme";

/** The widest a page grows on a large window. */
const ACROSS_MAX = 1060;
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
  /** The title row: where it begins, the way back's size and what is between that and the title, the title's size, and how large a key's edge is drawn. */
  head: { y: number; back: number; gap: number; title: number; k: number };
  /** Where what is under the title row begins. */
  top: number;
  /** The slab's own width. */
  slab: number;
  left: number;
  right: number;
}

export function usePage(): Page {
  const lying = useIsLandscape();
  const insets = useSafeAreaInsets();
  const { width, height } = useOrientedWindow();
  const needs = SLAB_NEEDS * useTextRoom();
  // A page is drawn over `zoom` of the window's points each, and its head stands where a room's does in the window.
  const zoom = useZoom();
  const { k, span, back, title, first, last } = stageChrome({ width: width * zoom, height: height * zoom }, insets);
  // A room lying down has nothing above it to keep clear of; a page may.
  const lower = Math.max(0, insets.top - back.y);
  const across = Math.min(ACROSS_MAX, span / zoom);
  const spared = across - ASIDE_GAP - needs;
  const wished = Math.min(ASIDE.w, across * ASIDE.share);
  const top = (first + lower) / zoom;
  const w = lying ? Math.max(ASIDE.least, Math.min(wished, spared)) : across;
  const foot = Math.max(insets.bottom / zoom, height - last / zoom);
  const side = (width - across) / 2;
  return {
    lying,
    spare: lying && spared >= wished,
    w,
    h: height - top - foot,
    foot,
    across,
    head: { y: (back.y + lower) / zoom, back: back.h / zoom, gap: (title.x - back.x - back.w) / zoom, title: title.size / zoom, k: k / zoom },
    top,
    slab: lying ? across - ASIDE_GAP - w : across,
    left: side,
    right: side,
  };
}
