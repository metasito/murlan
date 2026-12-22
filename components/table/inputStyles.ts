// The table's focus rings and hover, in CSS: a state the browser already knows costs no render, and
// nothing while it is off.
import { Colors, Layer } from "@/lib/theme";
import { byTestId } from "@/lib/focus";

const RING_W = 3;
/** Dark around the gold, so the ring reads on a card's paper as well as on the felt. */
const HALO_W = 5;
const CONTROL_RING_W = 2;
const HOVER_BRIGHTNESS = 1.12;

const HAND_CARD = '[data-testid^="hand-card-"]';
// The settings knob and the score pill are left out: the approved pictures are taken with the mouse resting on them.
const HOVERED = ["btn-gioca", "btn-passa", "btn-retry", "round-result-continue", "btn-new-match", "btn-home"];

const CSS = `
${byTestId("game-root")} [role="button"]:focus-visible { outline: ${CONTROL_RING_W}px solid ${Colors.goldLit}; outline-offset: ${CONTROL_RING_W}px; }
${HAND_CARD}:has(:focus-visible) { z-index: ${Layer.held} !important; }
${byTestId("game-root")} ${HAND_CARD} [role="button"]:focus-visible { outline: none; }
${HAND_CARD} :focus-visible > ${byTestId("card-box")} { outline: ${RING_W}px solid ${Colors.goldLit}; box-shadow: 0 0 0 ${HALO_W}px ${Colors.bg} !important; }
@media (hover: hover) and (pointer: fine) {
  ${HAND_CARD} [role="button"]:not([aria-disabled="true"]):not(:focus-visible):hover > ${byTestId("card-box")} { outline: ${CONTROL_RING_W}px solid ${Colors.gold}; }
  ${HOVERED.map((id) => `${byTestId(id)}:not([aria-disabled="true"]):hover`).join(", ")} { filter: brightness(${HOVER_BRIGHTNESS}); }
}`;

let installed = false;

/** Called rather than run on import: the production build drops a module nothing reads. Native has no document. */
export function installInputStyles(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
}
