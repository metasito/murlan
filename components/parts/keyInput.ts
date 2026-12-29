// What a mouse over a key and the keyboard on it look like, in CSS: a state the browser already knows
// costs no render, and nothing while it is off. The ring is every control's: with no weight, so a field and the
// table's cards (components/table/inputStyles.ts) draw their own over it. It takes its corner from the control focused,
// which has none where its face is a child of it, and so is given a key's.
import type { ViewProps } from "react-native";
import { byTestId } from "@/lib/focus";
import { CHANNELS } from "@/lib/harnessChannels";
import { Colors, Radius } from "@/lib/theme";

const RING_W = 2;
const HOVER_BRIGHTNESS = 1.12;
/** Unlit under a resting mouse, as the table's approved look was drawn (ADR-0022). */
const RESTED_ON = [`${byTestId("control-rail-layer")} *`, byTestId("score-pill")];
const KEY = `[${CHANNELS.key}]:not([aria-disabled="true"])${RESTED_ON.map((resting) => `:not(${resting})`).join("")}`;

const CSS = `
:where(html[data-by-key] :focus-visible) { outline: ${RING_W}px solid ${Colors.goldLit}; outline-offset: ${RING_W}px; }
${/* A corner also cuts what a press reaches: a bar is pressed to its very end. */ ""}:where(html[data-by-key] :focus-visible:not([role="slider"])) { border-radius: ${Radius.key}px; }
[${CHANNELS.key}], ${byTestId("card-box")}, ${byTestId("card-box-back")} { -webkit-user-select: none; user-select: none; }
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
