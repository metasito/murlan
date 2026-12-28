import { useEffect, useRef } from "react";

/** What an Escape can close, the newest last. */
const layers: { readonly current: () => void }[] = [];

function onKeyUp(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.isComposing) return;
  const { value, type } = e.target as Partial<HTMLInputElement>;
  if (value && type !== "checkbox") return;
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
  layers.at(-1)?.current();
}

/**
 * From the first layer on and never taken off, so heard before the listener of a react-native-web Modal opened
 * over one: the dialog one Escape closes must still be there when `onKeyUp` looks for it, or the layer behind it
 * closes on the same key.
 */
let listening = false;
function listen() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("keyup", onKeyUp);
}

/** While `active`, Escape calls `onEscape`, unless a dialog or a layer opened since is over it, or words are being typed. */
export function useEscapeToClose(onEscape: () => void, active = true) {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    if (!active) return;
    listen();
    layers.push(latest);
    return () => {
      layers.splice(layers.indexOf(latest), 1);
    };
  }, [active]);
}
