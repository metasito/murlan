import { Linking } from "react-native";
import { api, getApiUrl } from "./query-client";

/** Not the share sheet: it carries the JSON in one Binder transaction, which Android caps near 1 MB. The browser downloads it from a single-use link. */
export async function saveAccountExport(): Promise<void> {
  const { path } = await api("POST users/me/export/link");
  await Linking.openURL(new URL(path, getApiUrl()).href);
}
