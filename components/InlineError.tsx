import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Slab } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, IconSize, pressDim, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/**
 * The one error banner: white on black enamel, with a red mark. A body with nowhere to scroll passes `lines`. `onDismiss` adds a close box laid out at the icon's size, so a
 * single-line message keeps its height.
 */
export function InlineError({
  message,
  onDismiss,
  lines,
  testID,
}: {
  /** Falls back to the generic sentence. */
  message?: string;
  onDismiss?: () => void;
  /** Caps the message; unset shows it in full. */
  lines?: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
    <Slab style={styles.banner}>
      <Ionicons name="alert-circle-outline" size={IconSize.m} color={Colors.dangerDim} {...a11yHidden()} />
      <Text style={styles.text} numberOfLines={lines}>
        {message ?? t("common.inlineError")}
      </Text>
      {onDismiss && (
        <Pressable
          onPress={onDismiss}
          style={pressDim(styles.close)}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
        >
          <Ionicons name="close-outline" size={IconSize.m} color={Colors.dangerInk} {...a11yHidden()} />
        </Pressable>
      )}
    </Slab>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  text: { flex: 1, color: Colors.dangerInk, fontFamily: Font.text, fontSize: FontSize.sm },
  close: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    margin: -(TOUCH_TARGET_MIN - IconSize.m) / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
