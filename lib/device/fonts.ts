import type { FontSource } from "expo-font";

/**
 * The faces `useFonts` waits for on native. app.json embeds them under these names, so it answers at
 * once, and loads them only in a binary built without them. Web resolves
 * lib/device/fonts.web.ts instead: the browser gets WOFF2 subsets through @font-face.
 */
export const APP_FONTS: Record<string, FontSource> = {
  SpecialGothic_Name: require("../../assets/fonts/SpecialGothic_Name.ttf"),
  SpecialGothic_Small: require("../../assets/fonts/SpecialGothic_Small.ttf"),
  SpecialGothic_Text: require("../../assets/fonts/SpecialGothic_Text.ttf"),
  SpecialGothic_Title: require("../../assets/fonts/SpecialGothic_Title.ttf"),
};
