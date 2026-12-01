// Stands in for lib/localeCatalogs.ts: Jest runs without --experimental-vm-modules, so its import() rejects.
import type { Catalog, Locale } from '@/shared/i18nCore';
import { catalogs } from '@/shared/i18n';

export const loadCatalog = async (locale: Locale): Promise<Catalog> => catalogs[locale];
