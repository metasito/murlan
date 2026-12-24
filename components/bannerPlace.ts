import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { MENU_MAX_W, pageSides } from "@/components/pageFrame";
import { stageChrome } from "@/components/rooms/stageChrome";
import { bannerTop, isTableRoute } from "@/components/tableFrame";
import { tableLayout } from "@/components/tableLayout";
import { useOrientedWindow, windowZoom } from "@/lib/device/orientation";
import { Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/** What a banner floats over the head of. */
export type BannerOver = "table" | "home" | "room" | "page";

const ROOMS = new Set(["lobby", "(online)", "room", "quickmatch"]);

export function bannerOver(pathname: string, segments: readonly string[]): BannerOver {
  if (isTableRoute(pathname)) return "table";
  const leaf = segments.filter((segment) => segment !== "index").at(-1);
  return leaf === undefined ? "home" : ROOMS.has(leaf) ? "room" : "page";
}

const EDGE = Spacing.cosy;
const GAP = Spacing.sm;
/** Of the window's top, so that one of three lines ends where a page begins. */
const HEAD_GAP = Spacing.xs;
const WIDEST = 340;
/** Of a head lying down: what stands at its far end keeps the rest. */
const SHARE = 0.47;

/**
 * Where a banner hangs, in the window's points, and how large it is drawn. Off the table it is no wider than
 * what the head it covers has free of keys: beside the way back, or on home over the logo.
 */
export function useBannerPlace(over: BannerOver): { left: number; top: number; width: number; zoom: number } {
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  if (over === "table") {
    const layout = window.width > window.height ? tableLayout({ ...window, insets }) : null;
    return { left: EDGE, top: bannerTop(layout, insets.top) + GAP, width: window.width - 2 * EDGE, zoom: windowZoom(window) };
  }
  const zoom = windowZoom(window, over === "page");
  const width = window.width / zoom;
  const height = window.height / zoom;
  const lying = width > height;
  const place = (left: number, w: number) => ({ left: left * zoom, top: insets.top + HEAD_GAP * zoom, width: Math.min(WIDEST, w) * zoom, zoom });
  if (over === "home") {
    const room = lying ? homeLayout({ width, height }, insets).cards.front.x : width;
    const wide = Math.min(WIDEST, room - 2 * EDGE);
    return place(lying ? EDGE : (width - wide) / 2, wide);
  }
  const { left, right } = pageSides(lying, insets);
  const { back, x, span } = over === "room" ? stageChrome({ width, height }, insets) : { back: { w: TOUCH_TARGET_MIN }, x: left + Math.max(0, width - MENU_MAX_W) / 2, span: Math.min(width, MENU_MAX_W) - left - right };
  const from = back.w + GAP;
  return place(x + from, lying ? span * SHARE : span - from);
}
