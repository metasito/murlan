// What a key on the table's keyboard does, wherever focus is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

/** What holds focus: a hand card, nothing on the table, a control that answers its own keys, or a field being typed in. */
export type KeyFocus = "card" | "table" | "control" | "field";

export type TableKeyAction =
  | { kind: "step"; by: 1 | -1 }
  | { kind: "arrange"; by: 1 | -1 }
  | { kind: "play" }
  | { kind: "pass" }
  | { kind: "clear" }
  /** Taken from the focused card, and answered by nothing. */
  | { kind: "hold" };

const ARROWS: Record<string, 1 | -1> = { ArrowLeft: -1, ArrowRight: 1 };

/** Null leaves the key to whatever holds focus: a card toggles itself on Space, and on Enter while nothing is chosen. */
export function tableKey(
  key: { key: string; shift: boolean; modified: boolean; repeat: boolean },
  at: { focus: KeyFocus; chosen: boolean; onTurn: boolean }
): TableKeyAction | null {
  if (key.modified || at.focus === "field") return null;
  const by = ARROWS[key.key];
  if (by !== undefined) {
    if (key.shift) return at.focus === "card" ? { kind: "arrange", by } : null;
    return at.focus === "control" ? null : { kind: "step", by };
  }
  if (key.repeat) return null;
  if (key.key === "Escape") return at.chosen ? { kind: "clear" } : null;
  if (key.key === "Enter" && at.chosen && at.focus !== "control") {
    if (at.onTurn) return { kind: "play" };
    return at.focus === "card" ? { kind: "hold" } : null;
  }
  // On any turn, since PASSA itself knows whether it answers. Only from a card (WCAG 2.1.4): speech input types words at a page, and a pass cannot be taken back.
  if (key.key.toLowerCase() === "p" && at.focus === "card") return { kind: "pass" };
  return null;
}

/** `aria-keyshortcuts` for each control the keys stand in for. */
export const KEY_SHORTCUTS = {
  hand: "ArrowLeft ArrowRight Space Enter Escape Shift+ArrowLeft Shift+ArrowRight",
  play: "Enter",
  pass: "P",
} as const;
