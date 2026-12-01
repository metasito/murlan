import type { CombinationType } from "./game/gameEngine.ts";
import type { TFn, TranslationKey } from "./i18n.ts";

export const COMBO_NAME_KEYS: Record<CombinationType, TranslationKey> = {
  single: "term.combo.single",
  pair: "term.combo.pair",
  triple: "term.combo.triple",
  straight: "term.combo.straight",
  bomb: "term.combo.bomb",
  royal_straight: "term.combo.royalStraight",
};

/** A combination's name in the player's language. */
export function comboName(type: CombinationType, t: TFn): string {
  return t(COMBO_NAME_KEYS[type]);
}

/** The icon drawn beside the name of a combination that beats the rest; the name itself carries no glyph. */
export const comboMark = (type: CombinationType | undefined): "bomb" | "royal" | null =>
  type === "bomb" ? "bomb" : type === "royal_straight" ? "royal" : null;
