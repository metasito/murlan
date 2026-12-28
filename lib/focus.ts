// Keyboard focus on the web, which moves with a player who is driving by key or screen reader and
// never for one on a mouse or a finger. Native has no DOM, and every function here does nothing.

const inDom = typeof document !== "undefined";
const PRESSED_BY_KEY = 'button,[role="button"]';

// Until something is pressed nobody is known to need focus, and a page that opens with a ring drawn reads as a bug.
let byPointer = true;
let pressed: Element | null = null;
/** The name of the last control used, by whatever. Not the control: home gives a card's own element another way to play. */
let used: string | null | undefined;
/** public/index.html draws no browser's own ring until this says the player is on the keys. */
function drivenBy(pointer: boolean): void {
  byPointer = pointer;
  document.documentElement.toggleAttribute("data-by-key", !pointer);
}
const nameOf = (e: Event) => (e.target as Element).closest("[aria-label]")?.getAttribute("aria-label");
if (inDom) {
  document.addEventListener(
    "pointerdown",
    (e) => {
      drivenBy(true);
      pressed = e.target as Element;
    },
    true
  );
  document.addEventListener(
    "keydown",
    (e) => {
      drivenBy(false);
      // Not only its click: a control that is drawn anew on the press never has one.
      if (e.key === "Enter" || e.key === " ") used = nameOf(e);
    },
    true
  );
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
  document.addEventListener(
    "click",
    (e) => {
      if (e.detail === 0) drivenBy(false);
      used = nameOf(e);
    },
    true
  );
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

/**
 * What puts focus back once a screen is in front again: on the control with the name of the one that led
 * away from it, which the screen may have drawn anew. Call as the screen goes behind another.
 */
export function rememberFocus(): () => () => void {
  const name = used;
  return () => {
    if (!name || byPointer) return () => {};
    const id = setTimeout(() => {
      if (!focusLost()) return;
      for (const control of document.querySelectorAll<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`)) {
        if (!control.closest('[aria-hidden="true"]')) control.focus({ preventScroll: true });
        if (document.activeElement === control) return;
      }
    }, 0);
    return () => clearTimeout(id);
  };
}

const FRAME_MS = 16;
const FOCUS_TRIES = 30;
const TAKES_FOCUS = 'button:not(:disabled),input,textarea,a[href],[tabindex="0"]';

/** The first control of a layer that has just opened, where nothing in it holds focus once it stands: react-native-web looks for one before what the layer holds can take it. */
export function focusFirstIn(layer: string): () => void {
  if (!inDom) return () => {};
  let tries = 0;
  const look = () => {
    const open = [...document.querySelectorAll<HTMLElement>(layer)].at(-1);
    if (!open || open.contains(document.activeElement)) return;
    open.querySelector<HTMLElement>(TAKES_FOCUS)?.focus();
    // Reanimated keeps what fades in hidden for its first frames, and nothing hidden takes focus.
    if (!open.contains(document.activeElement) && ++tries < FOCUS_TRIES) id = setTimeout(look, FRAME_MS);
  };
  let id = setTimeout(look, 0);
  return () => clearTimeout(id);
}

/** `focusFirstIn` the screen just opened, for a player driving by key. */
export const focusScreen = (): (() => void) => (byPointer ? () => {} : focusFirstIn('[role="main"],[role="dialog"]'));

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
