// Every catalogue at once, for the server, the phones and the tests. On web metro.config.js answers
// with catalogs.web.ts, which has English and downloads another when it is chosen.
import { en } from "../locales/en.ts";
import { it } from "../locales/it.ts";
import { sq } from "../locales/sq.ts";

export type Locale = "it" | "en" | "sq";

/** On web any but English is missing until `loadCatalog` has it: a client reads one through `translate`. */
export const catalogs: Record<Locale, Record<keyof typeof en, string>> = { it, en, sq };

/** The download of `locale`'s catalogue, or null when it is already here. A failed one can be asked for again. */
export const loadCatalog = (_locale: Locale): Promise<void> | null => null;
