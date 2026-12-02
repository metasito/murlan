import { Platform } from "react-native";
import Constants from "expo-constants";

/**
 * Where a native build is updated. Android is derived from the package in
 * app.json; iOS has none until `ascAppId` in eas.json is a real App Store
 * Connect id, so it is null there and the caller falls back to a reload.
 */
export function storeListingUrl(): string | null {
  if (Platform.OS !== "android") return null;
  const id = Constants.expoConfig?.android?.package;
  return id ? `market://details?id=${id}` : null;
}
