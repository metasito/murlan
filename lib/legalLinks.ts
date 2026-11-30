import { Linking } from "react-native";
import { LEGAL_PAGES, type LegalPage } from "@/shared/legalPages";
import { getApiUrl } from "./query-client";

/** Called on a tap, never during render: `getApiUrl` throws on a native build with no host set. */
export function openLegalPage(page: LegalPage): Promise<unknown> {
  return Linking.openURL(new URL(LEGAL_PAGES[page], getApiUrl()).href);
}
