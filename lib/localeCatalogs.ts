import { en } from "../locales/en.ts";
import type { Catalog, Locale } from "../shared/i18nCore.ts";

const LOADERS: Record<Locale, () => Promise<Catalog>> = {
  en: () => Promise.resolve(en),
  it: () => import("../locales/it.ts").then((m) => m.it),
  sq: () => import("../locales/sq.ts").then((m) => m.sq),
};

/** `locale`'s catalogue; on web every one but en is a chunk of its own, fetched on the first call. */
export function loadCatalog(locale: Locale): Promise<Catalog> {
  return LOADERS[locale]();
}
