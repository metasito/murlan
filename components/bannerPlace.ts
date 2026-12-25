import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { CONTENT_H_PAD, HEADER_TABS_H, MENU_MAX_W, pageSides, WIDE_TOP } from "@/components/pageFrame";
import { stageChrome } from "@/components/rooms/stageChrome";
import { bannerTop, isTableRoute } from "@/components/tableFrame";
import { tableLayout } from "@/components/tableLayout";
import { useOrientedWindow, windowZoom } from "@/lib/device/orientation";
import { SCREEN_HEADER_H, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/** What a banner floats over the head of. */
export type BannerOver = "table" | "home" | "room" | "page" | "tabbed" | "tabbedLying";

const ROOMS = new Set(["lobby", "(online)", "room", "quickmatch"]);
/** Pages whose title row has a track or keys at its far end. */
const TABBED = new Set(["auth", "profile", "rules", "friends"]);
/** The same, but upright its track stands further down. */
const TABBED_LYING = new Set(["leaderboard"]);

export function bannerOver(pathname: string, segments: readonly string[]): BannerOver {
  if (isTableRoute(pathname)) return "table";
  const leaf = segments.filter((segment) => segment !== "index").at(-1);
  return leaf === undefined ? "home" : ROOMS.has(leaf) ? "room" : TABBED.has(leaf) ? "tabbed" : TABBED_LYING.has(leaf) ? "tabbedLying" : "page";
}

const EDGE = Spacing.cosy;
const GAP = Spacing.sm;
/** Of a title row lying down: the title keeps this much. */
const TITLE = 0.44;

/**
 * The strip a banner hangs in, in the window's points, and how large it is drawn: it stands in the strip's middle. Lying
 * down that is what the title or home's logo leaves free of their own row, to the far edge; under a row whose far end is
 * taken it is the line below. Upright, where things to press begin right under both, it is over the title beside the way
 * back, and over home's words: neither is pressed.
 */
export function useBannerPlace(over: BannerOver): { left: number; top: number; width: number; zoom: number } {
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  if (over === "table") {
    const layout = window.width > window.height ? tableLayout({ ...window, insets }) : null;
    return { left: EDGE, top: bannerTop(layout, insets.top) + GAP, width: window.width - 2 * EDGE, zoom: windowZoom(window) };
  }
  const zoom = windowZoom(window, over !== "home" && over !== "room");
  const width = window.width / zoom;
  const height = window.height / zoom;
  const lying = width > height;
  const tabs = over === "tabbed" || (over === "tabbedLying" && lying);
  const strip = (from: number, to: number, top: number) => ({ left: from * zoom, top: top * zoom, width: (to - from) * zoom, zoom });
  const beside = (from: number, to: number, top: number, row: number) =>
    tabs ? strip(lying ? from : EDGE, lying ? to : width - EDGE, top + row + GAP)
    : lying ? strip(from + (to - from) * TITLE, to, top)
    : strip(from + TOUCH_TARGET_MIN + GAP, width - EDGE, top);
  if (over === "home") {
    const { logo, words } = homeLayout({ width, height }, insets);
    return lying ? strip(logo.x + logo.w + GAP, width - EDGE - insets.right, logo.y) : strip(EDGE, width - EDGE, words.y);
  }
  if (over === "room") {
    const { back, x, span } = stageChrome({ width, height }, insets);
    return beside(x, x + span, back.y, back.h);
  }
  const { left, right } = pageSides(lying, insets);
  const x = Math.max(0, width - MENU_MAX_W) / 2;
  return beside(x + left, x + Math.min(width, MENU_MAX_W) - right, Math.max(insets.top, lying ? WIDE_TOP : CONTENT_H_PAD), SCREEN_HEADER_H + (tabs && !lying ? HEADER_TABS_H : 0));
}
