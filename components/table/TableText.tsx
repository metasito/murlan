// Text inside the table, capped so it cannot outgrow its box.
//
// React Native multiplies every fontSize and lineHeight by the OS text setting
// — up to ~3.1x on iOS's Larger Accessibility Sizes — and leaves width and
// height alone. The table is built entirely from fixed boxes, so the cap is not a
// preference: a bare <Text> in here overflows. Setting it after the spread is
// what makes that structural — a caller cannot pass a larger multiplier in,
// and `grows` only lowers it.
//
// Capped lines shrink to fit their box rather than split a word across them
// (sq's "Vazhdo" came out "vazhd" over "O"): a phrase still wraps between its
// words, and a caller that sized its words deterministically is untouched
// while they fit. Uncapped sentences keep their size and wrap as before.
import { Text, type TextProps } from "react-native";
import { TABLE_FONT_SCALE_MAX, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { UNKERNED } from "@/lib/platform";

export function TableText({ style, grows = TABLE_FONT_SCALE_MAX, numberOfLines, adjustsFontSizeToFit, minimumFontScale = TEXT_FIT_MIN_SCALE, ...props }: TextProps & { grows?: number }) {
  const cap = Math.min(grows, TABLE_FONT_SCALE_MAX);
  return (
    <Text
      {...props}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit ?? numberOfLines != null}
      minimumFontScale={minimumFontScale}
      style={UNKERNED ? [UNKERNED, style] : style}
      maxFontSizeMultiplier={cap}
    />
  );
}
