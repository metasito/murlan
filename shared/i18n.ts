// The half of the localisation layer with no runtime behind it: the catalogues,
// and rendering one key in one locale.
//
// Split from lib/i18n.ts so the server can reach it. lib/i18n.ts imports
// AsyncStorage and React to hold the *active* locale, neither of which exists
// under Node — and server/socket/push.ts has to translate, because a notification is
// rendered by the OS with no client in the loop to do it.
//
// The client imports shared/i18nCore.ts instead: a runtime import of this module puts every
// catalogue in the web first load (tests/ui-rules/i18n.test.ts).
import { en } from "../locales/en.ts";
import { it } from "../locales/it.ts";
import { sq } from "../locales/sq.ts";
import { translateFrom, type Catalog, type Locale, type TranslationKey, type TranslationParams } from "./i18nCore.ts";

export * from "./i18nCore.ts";

export const catalogs: Record<Locale, Catalog> = { it, en, sq };

export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
  return translateFrom(catalogs[locale], key, params);
}
