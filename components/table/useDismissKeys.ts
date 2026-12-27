import { useEffect, useRef } from "react";

/** What an Escape can close, the newest last. */
const layers: { readonly current: () => void }[] = [];

// Heard before any react-native-web Modal's own listener, which is added as that opens: the dialog one
// Escape closes must still be there when this looks for it, or the layer behind it closes on the same key.
if (typeof document !== "undefined")
  document.addEventListener("keyup", (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    const { value, type } = e.target as Partial<HTMLInputElement>;
    if (value && type !== "checkbox") return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    layers.at(-1)?.current();
  });

/** While `active`, Escape calls `onEscape`, unless a dialog or a layer opened since is over it, or words are being typed. */
export function useEscapeToClose(onEscape: () => void, active = true) {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    if (!active) return;
    layers.push(latest);
    return () => {
      layers.splice(layers.indexOf(latest), 1);
    };
  }, [active]);
}
