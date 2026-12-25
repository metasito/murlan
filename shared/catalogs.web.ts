import { en } from "../locales/en.ts";
import type { catalogs as Catalogs, Locale, loadCatalog as LoadCatalog } from "./catalogs.ts";

export type { Locale };

const here: Partial<typeof Catalogs> = { en };
export const catalogs = here as typeof Catalogs;

const DOWNLOADS = {
  it: async () => (await import("../locales/it.ts")).it,
  sq: async () => (await import("../locales/sq.ts")).sq,
};
const coming: Partial<Record<Locale, Promise<void>>> = {};

export const loadCatalog: typeof LoadCatalog = (locale) => {
  if (locale === "en" || here[locale]) return null;
  return (coming[locale] ??= DOWNLOADS[locale]().then(
    (catalog) => void (here[locale] = catalog),
    (error: unknown) => {
      delete coming[locale];
      throw error;
    }
  ));
};
