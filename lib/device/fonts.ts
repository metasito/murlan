import type { FontSource } from "expo-font";

/**
 * The faces `useFonts` loads, on the platforms that load fonts through it. Web resolves
 * lib/device/fonts.web.ts instead: the browser gets WOFF2 subsets through @font-face.
 */
export const APP_FONTS: Record<string, FontSource> = {
  SpecialGothic_Name: require("../../assets/fonts/SpecialGothic_Name.ttf"),
  SpecialGothic_Small: require("../../assets/fonts/SpecialGothic_Small.ttf"),
  SpecialGothic_Text: require("../../assets/fonts/SpecialGothic_Text.ttf"),
  SpecialGothic_Title: require("../../assets/fonts/SpecialGothic_Title.ttf"),
};
