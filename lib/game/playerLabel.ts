import type { TranslationKey, TranslationParams } from "../../shared/i18n.ts";

/** Who the HUD names for a seat: the viewer as themselves, anyone else by name. */
export const playerLabel = (viewers: boolean, name: string, t: (key: TranslationKey, params?: TranslationParams) => string): string =>
  viewers ? t("gameShared.you") : name;
