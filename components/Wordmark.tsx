import React from "react";
import { Image } from "react-native";
import { useTranslation } from "@/lib/i18n";

const LOGO = require("../assets/images/logo.png") as number;
// The PNG's own proportions (900 × 507). The height is set, not left to `aspectRatio`: on web the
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
