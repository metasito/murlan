// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CardGloss, Pewter } from "../../lib/tokens.ts";

export function foilGlintColor(ink: string): string {
  return ink === Pewter ? CardGloss.foil.silver : CardGloss.foil.gold;
}
