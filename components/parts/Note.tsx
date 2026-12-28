import React, { type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Slab } from "@/components/parts/Slab";
import { A11yArriving, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Enamel, enamelEdge, Font, FontSize, IconSize, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN, withEdge, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

const DISC = 26;
const GLYPH = { done: "checkmark", failed: "alert", wrong: "close" } as const;

/** What a sentence is about, before its first word: a gold disc for what is done, a red one for what failed or is not so, the glyph it is given on plain enamel for news. */
export function Mark({ of, children }: { of: "done" | "failed" | "wrong" | "waiting" | "news"; children?: ReactNode }) {
  return (
    <View style={[styles.disc, of !== "waiting" && styles[of === "wrong" ? "failed" : of]]} {...a11yHidden()}>
      {of === "waiting" ? (
        <ActivityIndicator size="small" color={Colors.accentText} />
      ) : of === "news" ? (
        children
      ) : (
        <Ionicons name={GLYPH[of]} size={IconSize.s} color={Enamel[of === "done" ? "gold" : "red"].ink} {...a11yHidden()} />
      )}
    </View>
  );
}

/**
 * One sentence on a piece of black enamel, about what just happened or is happening: announced, never landed on, by a live
 * region of its own. A place with nowhere to scroll passes `lines`; `onDismiss` adds a close box laid out at
 * its glyph's size, so one line keeps its height.
 */
export function Note({ of, children, onDismiss, lines, testID }: { of: "done" | "failed" | "waiting"; children: string; onDismiss?: () => void; lines?: number; testID?: string }) {
  const { t } = useTranslation();
  return (
    <View testID={testID}>
      <A11yArriving label={children} role={of === "failed" ? "alert" : "text"} />
      <Slab style={styles.slab}>
        <Mark of={of} />
        <Text {...a11yHidden()} style={styles.text} numberOfLines={lines} adjustsFontSizeToFit={lines != null} minimumFontScale={TEXT_FIT_MIN_SCALE}>
          {children}
        </Text>
        {onDismiss && (
          <Pressable onPress={onDismiss} style={pressDim(styles.close)} accessibilityRole="button" accessibilityLabel={t("common.close")}>
            <Ionicons name="close-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
          </Pressable>
        )}
      </Slab>
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { width: DISC, height: DISC, borderRadius: Radius.full, alignItems: "center", justifyContent: "center" },
  done: { backgroundColor: Enamel.gold.face, ...enamelEdge("gold", 0.5) },
  failed: { backgroundColor: Enamel.red.face, ...withEdge(`0px 1px 0px ${Enamel.red.side}`, Enamel.red.side, 1) },
  news: { ...Surface.sunk },
  slab: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.cosy, paddingVertical: Spacing.sm },
  text: { flexShrink: 1, flexGrow: 1, fontFamily: Font.text, fontSize: FontSize.sm, color: Enamel.slab.ink },
  close: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, margin: -(TOUCH_TARGET_MIN - IconSize.m) / 2, alignItems: "center", justifyContent: "center" },
});
