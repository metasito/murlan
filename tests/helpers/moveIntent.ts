// The one test-side map from a `Move` to its socket intent, light enough
// for the black-box load harness (tests/soak/blackBox.ts), which must not
// import tests/helpers/client.ts and the server store modules behind it.
// `sendMove` there is the sending half; this is the naming half.
import type { Move } from "../../lib/game/gameEngine.ts";

export function moveIntent(
  move: Move,
  turn: string,
  intentId?: string
): { event: string; payload: Record<string, unknown> } {
  const id = intentId === undefined ? {} : { intentId };
  if (move.kind === "play") return { event: "game:play", payload: { cardIds: move.cardIds, turn, ...id } };
  if (move.kind === "pass") return { event: "game:pass", payload: { turn, ...id } };
  return { event: "game:exchange_give_card", payload: { cardId: move.cardId, turn, ...id } };
}
