// The app is landscape everywhere: docs/adr/0037-every-touch-screen-is-landscape.md.

import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

/**
 * A browser window taller than wide, whose `body` public/index.html draws turned a quarter; that
 * stylesheet asks the same question (tests/ui-rules/orientation.test.ts).
 */
export const TURNED = "(orientation: portrait)";

let turned: MediaQueryList | undefined;

export function isTurned(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  turned ??= window.matchMedia?.(TURNED);
  return turned?.matches ?? false;
}

const watch = (changed: () => void) => {
  if (Platform.OS !== "web" || typeof window === "undefined") return () => {};
  const query = window.matchMedia?.(TURNED);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
};

/** `isTurned` for a render: a plain call there is one the React Compiler may keep from the first. */
export const useTurned = (): boolean => useSyncExternalStore(watch, isTurned, isTurned);

/**
 * While the page is turned, everything that reads a place in the window is answered in the turned
 * page's own: pointers, touches and element rects. Patched at the source, so that presses, gestures
 * and every measurement agree without knowing of it. A browser's own `elementFromPoint` takes the
 * answer back the other way.
 */
let installed = false;
export function installTurnedCoordinates(): void {
  if (installed || Platform.OS !== "web" || typeof MouseEvent === "undefined") return;
  installed = true;
  const wide = () => document.documentElement.clientWidth;

  for (const proto of [MouseEvent.prototype, typeof Touch === "undefined" ? null : Touch.prototype]) {
    if (!proto) continue;
    const real = (name: string) => Object.getOwnPropertyDescriptor(proto, name)?.get;
    const x = real("clientX");
    const y = real("clientY");
    const px = real("pageX");
    const py = real("pageY");
    if (!x || !y || !px || !py) continue;
    const answer = (name: string, own: () => number, across: (this: unknown) => number) =>
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: true,
        get() {
          return isTurned() ? across.call(this) : own.call(this);
        },
      });
    answer("clientX", x, function () { return y.call(this); });
    answer("clientY", y, function () { return wide() - x.call(this); });
    answer("pageX", px, function () { return y.call(this); });
    answer("pageY", py, function () { return wide() - x.call(this); });
  }

  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    const r = rect.call(this);
    return isTurned() ? new DOMRect(r.top, wide() - r.right, r.height, r.width) : r;
  };

  const at = document.elementFromPoint.bind(document);
  document.elementFromPoint = (x, y) => (isTurned() ? at(wide() - y, x) : at(x, y));
  const all = document.elementsFromPoint?.bind(document);
  if (all) document.elementsFromPoint = (x, y) => (isTurned() ? all(wide() - y, x) : all(x, y));
}
