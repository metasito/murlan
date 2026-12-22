import React from "react";
import { Image, Platform } from "react-native";
import { useTranslation } from "@/lib/i18n";

// On web, public/index.html's own URL, so the page holds one copy of the file. `require` would give it a second.
const LOGO = Platform.OS === "web" ? { uri: "/logo.webp" } : (require("../public/logo.webp") as number);
// The file's own proportions (900 × 507). The height is set, not left to `aspectRatio`: on web the
// image's intrinsic 507 px height wins over it.
export const LOGO_ASPECT = 900 / 507;

/** The Murlan Royale logo, read by assistive tech as the game's name. */
export function Wordmark({ width }: { width: number }) {
  const { t } = useTranslation();
  return (
    <Image
      source={LOGO}
      style={{ width, height: width / LOGO_ASPECT }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel={t("brand.logoLabel")}
    />
  );
}
