// Keyboard focus on the web, which moves with a player who is driving by key or screen reader and
// never for one on a mouse or a finger. Native has no DOM, and every function here does nothing.

const inDom = typeof document !== "undefined";
const PRESSED_BY_KEY = 'button,[role="button"]';

// Until something is pressed nobody is known to need focus, and a page that opens with a ring drawn reads as a bug.
let byPointer = true;
let pressed: Element | null = null;
/** public/index.html draws no browser's own ring until this says the player is on the keys. */
function drivenBy(pointer: boolean): void {
  byPointer = pointer;
  document.documentElement.toggleAttribute("data-by-key", !pointer);
}
if (inDom) {
  document.addEventListener(
    "pointerdown",
    (e) => {
      drivenBy(true);
      pressed = e.target as Element;
    },
    true
  );
  document.addEventListener("keydown", () => drivenBy(false), true);
  // A key still down after its press moved focus would press whatever focus landed on: the cover that hides the next player's hand.
  document.addEventListener(
    "keydown",
    (e) => {
      if (!e.repeat || (e.key !== "Enter" && e.key !== " ") || !(e.target as Element).matches(PRESSED_BY_KEY)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );
  // A screen reader's activation is a click no pointer pressed.
  document.addEventListener("click", (e) => e.detail === 0 && drivenBy(false), true);
}

/** Whether focus is on nothing a player can use: the body, or a control that has since been withdrawn. */
function focusLost(): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || at.closest("[inert]") !== null;
}

/** Puts lost focus on the first of `selectors` that can take it. A focus standing on a live control is left there. */
export function restoreFocus(selectors: readonly string[]): void {
  if (!inDom || byPointer || !focusLost()) return;
  for (const selector of selectors) {
    document.querySelector<HTMLElement>(selector)?.focus();
    if (!focusLost()) return;
  }
}

/** Lets go of a control inside something a screen reader is told is not there. */
export function leaveHidden(): void {
  if (!inDom) return;
  const at = document.activeElement as HTMLElement | null;
  if (at?.closest('[aria-hidden="true"]')) at.blur();
}

/** Puts focus in the layer a player driving by key has just opened, on `selector`. */
export function enterFocus(selector: string): void {
  if (inDom && !byPointer) document.querySelector<HTMLElement>(selector)?.focus();
}

const TAKES_FOCUS = 'button:not(:disabled),input,textarea,a[href],[tabindex="0"]';

/** The first control of a layer that has just opened, where nothing in it holds focus once it stands: react-native-web looks for one before what the layer holds can take it. */
export function focusFirstIn(layer: string): () => void {
  if (!inDom) return () => {};
  const id = setTimeout(() => {
    const open = [...document.querySelectorAll<HTMLElement>(layer)].at(-1);
    if (open && !open.contains(document.activeElement)) open.querySelector<HTMLElement>(TAKES_FOCUS)?.focus();
  }, 0);
  return () => clearTimeout(id);
}

/**
 * Calls `left` when focus moves out of `layer`, to another control or off the page. A pointer press in the
 * layer or on its `opener` is left to its own click: Safari focuses no button it presses.
 */
export function onFocusLeft(layer: string, opener: string, left: () => void): () => void {
  if (!inDom) return () => {};
  const onFocusOut = (e: FocusEvent) => {
    const from = e.target as Element;
    const to = e.relatedTarget as Element | null;
    if (!from.closest(layer) || to?.closest(layer)) return;
    if (byPointer && pressed?.closest(`${layer},${opener}`)) return;
    // A window that loses focus keeps its element, and gives focus back to it.
    if (to === null && document.activeElement === from) return;
    left();
  };
  document.addEventListener("focusout", onFocusOut);
  return () => document.removeEventListener("focusout", onFocusOut);
}

/** One card of the hand, whichever it is. */
export const HAND_CARD = '[data-testid^="hand-card-"]';
export const byTestId = (id: string) => `[data-testid="${id}"]`;
