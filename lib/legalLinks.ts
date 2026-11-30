import { Linking } from "react-native";
import { LEGAL_PAGES, type LegalPage } from "@/shared/legalPages";
import { getApiUrl } from "./query-client";

/** On a tap, never during render: `getApiUrl` throws on a native build with no host, which has no page to open. */
export function openLegalPage(page: LegalPage): void {
  try {
    void Linking.openURL(new URL(LEGAL_PAGES[page], getApiUrl()).href).catch(() => {});
  } catch {}
}
