import { Linking } from "react-native";
import type { Locale } from "@/lib/i18n";
import { LEGAL_PAGES, type LegalPage } from "@/shared/legalPages";
import { getApiUrl } from "./query-client";

/** In the game's language, which need not be the browser's. On a tap, never during render: `getApiUrl` throws on a native build with no host, which has no page to open. Resolves false when nothing opened it. */
export async function openLegalPage(page: LegalPage, locale: Locale): Promise<boolean> {
  try {
    await Linking.openURL(new URL(`${LEGAL_PAGES[page]}?lang=${locale}`, getApiUrl()).href);
    return true;
  } catch {
    return false;
  }
}
