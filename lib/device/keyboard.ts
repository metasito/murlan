import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";
import { useOrientedWindow, useZoom } from "@/lib/device/orientation";
import { isTurned } from "@/lib/device/turned";

/**
 * What a `KeyboardAvoidingView` should do about the IME.
 *
 * Android is always `padding`: edge-to-edge has been unconditional since Expo
 * SDK 54, so the framework no longer pads the window for the keyboard and
 * `adjustResize` reflows nothing on its own.
 *
 * iOS stands down when a `ScrollView` inside carries
 * `automaticallyAdjustKeyboardInsets` and has already moved the field, and pads
 * for the containers that have no such scroller. On web both are inert.
 */
export function keyboardBehavior({
  contentAdjustsInsets,
}: {
  contentAdjustsInsets: boolean;
}): "padding" | undefined {
  if (Platform.OS === "ios") return contentAdjustsInsets ? undefined : "padding";
  return "padding";
}

/** Whether the keyboard stands over the page. On web it never says so: there the window itself gets lower. */
export function useKeyboardUp(): boolean {
  const [up, setUp] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const heard = [Keyboard.addListener("keyboardDidShow", () => setUp(true)), Keyboard.addListener("keyboardDidHide", () => setUp(false))];
    return () => heard.forEach((one) => one.remove());
  }, []);
  return up;
}

/** Less than this is a browser's own bar coming or going. */
const KEYBOARD_LEAST = 100;
const UNZOOMED = 1.05;

/** What a browser's keyboard leaves of the page. Safari lays its own over it and pushes the page up; where the window itself gets lower there is nothing to tell. */
function browserLeaves(): { from: number; to: number } | null {
  const seen = window.visualViewport;
  // ponytail: a turned page keeps its height, and the browser pans to the field itself.
  if (isTurned() || !seen || seen.scale > UNZOOMED || document.documentElement.clientHeight - seen.height < KEYBOARD_LEAST) return null;
  return { from: seen.pageTop, to: seen.pageTop + seen.height };
}

/** The part of the window a keyboard leaves free, in the points of the page this is asked in; null while there is none. */
export function useKeyboardLeaves(): { from: number; to: number } | null {
  const [left, setLeft] = useState<{ from: number; to: number } | null>(null);
  const [keys, setKeys] = useState<{ height: number; screenY: number } | null>(null);
  const { height } = useOrientedWindow();
  const zoom = useZoom();
  useEffect(() => {
    if (Platform.OS !== "web") {
      const came = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
      const went = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
      const heard = [Keyboard.addListener(came, (e) => setKeys(e.endCoordinates)), Keyboard.addListener(went, () => setKeys(null))];
      return () => heard.forEach((one) => one.remove());
    }
    const seen = window.visualViewport;
    if (!seen) return;
    const read = () =>
      setLeft((was) => {
        const now = browserLeaves();
        return was && now && was.from === now.from && was.to === now.to ? was : now;
      });
    read();
    seen.addEventListener("resize", read);
    seen.addEventListener("scroll", read);
    return () => {
      seen.removeEventListener("resize", read);
      seen.removeEventListener("scroll", read);
    };
  }, []);
  // Android's height leaves out the navigation bar, which the page is drawn behind; an iPhone that cross-fades its keyboard says it is at 0.
  if (Platform.OS !== "web") return keys && keys.height > 0 ? { from: 0, to: Platform.OS === "ios" ? height - keys.height : keys.screenY } : null;
  return left && { from: left.from / zoom, to: left.to / zoom };
}
