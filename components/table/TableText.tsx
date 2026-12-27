// Text inside the table, capped so it cannot outgrow its box.
//
// React Native multiplies every fontSize by the OS text setting — up to ~3.1x
// on iOS's Larger Accessibility Sizes — and leaves width, height and lineHeight
// alone. The table is built entirely from fixed boxes, so the cap is not a
// preference: a bare <Text> in here overflows. Setting it after the spread is
// what makes that structural — a caller cannot pass a larger multiplier in,
// and `grows` only lowers it.
//
// Capped lines shrink to fit their box rather than split a word across them
// (sq's "Vazhdo" came out "vazhd" over "O"): a phrase still wraps between its
// words, and a caller that sized its words deterministically is untouched
// while they fit. Uncapped sentences keep their size and wrap as before.
import { PixelRatio, StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { TABLE_FONT_SCALE_MAX, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { UNKERNED } from "@/lib/platform";

export function TableText({ style, grows = TABLE_FONT_SCALE_MAX, numberOfLines, adjustsFontSizeToFit, minimumFontScale = TEXT_FIT_MIN_SCALE, ...props }: TextProps & { grows?: number }) {
  const cap = Math.min(grows, TABLE_FONT_SCALE_MAX);
  // The OS setting grows the letters and leaves the line box behind, so at
  // the cap two lines would sit on each other: the line box grows by the
  // same share the letters actually got. At the usual setting nothing moves.
  const grown = Math.min(cap, PixelRatio.getFontScale());
  const lineHeight = grown > 1 ? (StyleSheet.flatten(style) as TextStyle | undefined)?.lineHeight : undefined;
  const led = typeof lineHeight === "number" ? { lineHeight: lineHeight * grown } : undefined;
  return (
    <Text
      {...props}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit ?? numberOfLines != null}
      minimumFontScale={minimumFontScale}
      style={UNKERNED || led ? [UNKERNED, style, led] : style}
      maxFontSizeMultiplier={cap}
    />
  );
}
