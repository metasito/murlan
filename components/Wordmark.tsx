import React from "react";
import { Image, Platform } from "react-native";
import { LOGO_ASPECT } from "@/components/homeCardField";
import { useTranslation } from "@/lib/i18n";

// On web, the URL public/index.html asks for early, so the page holds one copy of the file. `require` would give it a second.
const LOGO = Platform.OS === "web" ? { uri: "/logo.webp" } : (require("../public/logo.webp") as number);

/** The Murlan Royale logo, read by assistive tech as the game's name. */
export function Wordmark({ width, onLoad }: { width: number; onLoad?: () => void }) {
  const { t } = useTranslation();
  // The height is set, not left to `aspectRatio`: on web the image's intrinsic height wins over it.
  return (
    <Image
      source={LOGO}
      style={{ width, height: width / LOGO_ASPECT }}
      resizeMode="contain"
      onLoad={onLoad}
      accessibilityRole="image"
      accessibilityLabel={t("brand.logoLabel")}
    />
  );
}
