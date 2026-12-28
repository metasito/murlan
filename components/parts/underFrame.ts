// What is written under a framed figure, wherever one stands: the name on one line and a smaller line after it.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { FontSize, Spacing } from "../../lib/tokens.ts";

const LEADING = 1.25;
export const UNDER_FRAME = { gap: Spacing.sm, name: FontSize.md, line: FontSize.sm, leading: LEADING };

/** The same in a room drawn `k` times as large as on a phone, where a small phone's words get no smaller. */
export function underFrame(w: number, tall: number, k: number): { nameY: number; nameSize: number; keyY: number } {
  const read = Math.max(1, k);
  const nameSize = UNDER_FRAME.name * read;
  const nameY = w * tall + UNDER_FRAME.gap * read;
  return { nameY, nameSize, keyY: nameY + nameSize * UNDER_FRAME.leading };
}
