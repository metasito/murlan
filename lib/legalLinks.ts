import { Linking } from "react-native";
import { LEGAL_PAGES, type LegalPage } from "@/shared/legalPages";
import { getApiUrl } from "./query-client";

/** On a tap, never during render: `getApiUrl` throws on a native build with no host, which has no page to open. Resolves false when nothing opened it. */
export async function openLegalPage(page: LegalPage): Promise<boolean> {
  try {
    await Linking.openURL(new URL(LEGAL_PAGES[page], getApiUrl()).href);
    return true;
  } catch {
    return false;
  }
}
