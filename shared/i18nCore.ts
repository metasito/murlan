// shared/i18n.ts without the it and sq catalogues: what the client imports, so a player downloads
// only the language they use (lib/i18n.ts loads the others on demand).
import { en } from "../locales/en.ts";

export type TranslationKey = keyof typeof en;
export type Locale = "it" | "en" | "sq";
export type TranslationParams = Record<string, string | number>;
export type Catalog = Record<TranslationKey, string>;

export const SUPPORTED_LOCALES: Locale[] = ["it", "en", "sq"];
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (SUPPORTED_LOCALES as string[]).includes(value);
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** Replaces every `{{name}}` placeholder in `template` with `params[name]`. */
export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

/** A template's literal runs and, between them, the names of its placeholders, in order. */
export function templateParts(template: string): { runs: string[]; slots: string[] } {
  const parts = template.split(PLACEHOLDER);
  return { runs: parts.filter((_, i) => i % 2 === 0), slots: parts.filter((_, i) => i % 2 === 1) };
}

/** Renders `key` from `catalog`, through `en` where the catalogue lacks it or is not loaded. */
export function translateFrom(catalog: Catalog | undefined, key: TranslationKey, params?: TranslationParams): string {
  return interpolate(catalog?.[key] ?? en[key] ?? key, params);
}
