import { useEffect } from "react";
import { Platform } from "react-native";
import { byTestId, restoreFocus } from "@/lib/focus";
import { flushSync } from "@/lib/flushSync";
import { RAIL_TESTID } from "./chrome";
import type { SettledSelection } from "./selectionLeaves";
import { tableKey, type KeyFocus } from "./tableKeys";

const HAND = byTestId("hand-row");
const CARDS = `${HAND} [role="button"]`;
/** The hand's one tab stop. */
export const HAND_STOP = `${CARDS}[tabindex="0"]`;
/** For a dialog over the table, whose opener has gone by the time it closes. */
export const returnFocusToHand = () => restoreFocus([HAND_STOP]);
/** The same for one asked from the menu, whose key is the rail's first. */
export const returnFocusToMenu = () => restoreFocus([`${byTestId(RAIL_TESTID)} [role="button"]`, HAND_STOP]);
/** A dialog still fading in has no role yet. */
const LAYER_ABOVE = '[aria-modal="true"],[role="dialog"],[role="alertdialog"],[role="menu"]';
const FIELD = 'input,textarea,select,[contenteditable="true"]';
const CONTROL = 'button,a[href],[role="button"],[role="switch"],[role="slider"],[role="radio"],[role="tab"],[tabindex="0"]';

function focusOf(at: Element | null): KeyFocus {
  if (at?.matches(FIELD)) return "field";
  if (at?.matches(CARDS)) return "card";
  return at?.matches(CONTROL) ? "control" : "table";
}

/** The key's own button is pressed rather than its handler called, so a key does exactly what the tap would. */
function pressKey(testID: string) {
  const button = document.querySelector<HTMLElement>(byTestId(testID));
  if (button && !button.closest("[inert]")) button.click();
}

/** The table's keyboard on the web: one listener, for as long as the hand is the viewer's to play. */
export function useTableKeys(i: {
  enabled: boolean;
  onTurn: boolean;
  store: SettledSelection;
  onClear?: () => void;
  /** Moves the card at `index` one slot. */
  onArrange: (index: number, by: 1 | -1) => void;
}): void {
  const { enabled, onTurn, store, onClear, onArrange } = i;
  useEffect(() => {
    if (Platform.OS !== "web" || !enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const hand = document.querySelector(HAND);
      if (!hand || hand.closest("[inert]") || document.querySelector(LAYER_ABOVE)) return;
      const at = document.activeElement;
      const action = tableKey(
        { key: e.key, shift: e.shiftKey, modified: e.ctrlKey || e.metaKey || e.altKey, repeat: e.repeat },
        { focus: focusOf(at), chosen: store.get().ids.length > 0, onTurn }
      );
      if (action === null) return;
      e.preventDefault();
      e.stopPropagation();
      const cards = Array.from(document.querySelectorAll<HTMLElement>(CARDS));
      const index = cards.indexOf(at as HTMLElement);
      switch (action.kind) {
        case "step":
          if (index === -1) document.querySelector<HTMLElement>(HAND_STOP)?.focus();
          else cards[index + action.by]?.focus();
          break;
        case "arrange":
          // Committed at once: moving a focused node in the DOM drops its focus.
          flushSync(() => onArrange(index, action.by));
          cards[index].focus();
          break;
        case "play":
          pressKey("btn-gioca");
          break;
        case "pass":
          pressKey("btn-passa");
          break;
        case "clear":
          onClear?.();
          break;
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, onTurn, store, onClear, onArrange]);
}
