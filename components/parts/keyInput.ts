// What a mouse over a key and the keyboard on it look like, in CSS: a state the browser already knows
// costs no render, and nothing while it is off. The table's cards have their own (components/table/inputStyles.ts).
import type { ViewProps } from "react-native";
import { byTestId } from "@/lib/focus";
import { CHANNELS } from "@/lib/harnessChannels";
import { Colors } from "@/lib/theme";

const RING_W = 2;
const HOVER_BRIGHTNESS = 1.12;
/** The approved pictures of the table are taken with the mouse resting on these. */
const RESTED_ON = [`${byTestId("control-rail-layer")} *`, byTestId("score-pill")];
const KEY = `[${CHANNELS.key}]:not([aria-disabled="true"])${RESTED_ON.map((resting) => `:not(${resting})`).join("")}`;

const CSS = `
[${CHANNELS.key}]:focus-visible { outline: ${RING_W}px solid ${Colors.goldLit}; outline-offset: ${RING_W}px; }
@media (hover: hover) and (pointer: fine) { ${KEY}:hover { filter: brightness(${HOVER_BRIGHTNESS}); } }
${/* A browser fills a field in and tells the page only once it is touched. */ ""}input:autofill ~ ${byTestId("field-label")} { transform: none !important; }
${/* Its own ground is not to be overridden, only cut to the letters, which are filled over it. */ ""}input:autofill { -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: ${Colors.text}; caret-color: ${Colors.text}; }`;

/** On whatever is pressed as a key. The cast is for web-only `dataSet`. */
export const IS_KEY = { dataSet: { key: "" } } as ViewProps;

/** Called rather than run on import: the production build drops a module nothing reads. Native has no document. */
export function installKeyStyles(): void {
  if (typeof document === "undefined") return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
}
