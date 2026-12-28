// The focus rings and hover of a hand's cards, the table's and the tutorial's, in CSS, as of every key (components/parts/keyInput.ts).
import { Colors, Layer } from "@/lib/theme";
import { byTestId, HAND_CARD } from "@/lib/focus";

const RING_W = 3;
/** Dark around the gold, so the ring reads on a card's paper as well as on the felt. */
const HALO_W = 5;
const CONTROL_RING_W = 2;

const CSS = `
${/* A drag that starts beside a card is no selection of the names round it. */ ""}${byTestId("game-root")} { -webkit-user-select: none; user-select: none; }
${byTestId("game-root")} [role="button"]:focus-visible { outline: ${CONTROL_RING_W}px solid ${Colors.goldLit}; outline-offset: ${CONTROL_RING_W}px; }
${HAND_CARD}:has(:focus-visible) { z-index: ${Layer.held} !important; }
${HAND_CARD} [role="button"]:focus-visible { outline: none; }
${HAND_CARD} :focus-visible ${byTestId("card-box")} { outline: ${RING_W}px solid ${Colors.goldLit}; box-shadow: 0 0 0 ${HALO_W}px ${Colors.bg} !important; }
@media (hover: hover) and (pointer: fine) {
  ${HAND_CARD} [role="button"]:not([aria-disabled="true"]):not(:focus-visible):hover ${byTestId("card-box")} { outline: ${CONTROL_RING_W}px solid ${Colors.gold}; }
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
