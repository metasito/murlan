import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, Radius, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

const ICON = 16;
const CLOSE_ICON = 16;

/**
 * The one error banner: white on the danger scrim. A body with nowhere to scroll passes `lines`. `onDismiss` adds a close box laid out at the icon's size, so a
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
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
      <Ionicons name="alert-circle-outline" size={ICON} color={Colors.white} {...a11yHidden()} />
      <Text style={styles.text} numberOfLines={lines}>
        {message ?? t("common.inlineError")}
      </Text>
      {onDismiss && (
        <Pressable
          onPress={onDismiss}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
        >
          <Ionicons name="close-outline" size={CLOSE_ICON} color={Colors.white} {...a11yHidden()} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.dangerScrim,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  text: { flex: 1, color: Colors.white, fontFamily: Font.inter, fontSize: FontSize.sm },
  close: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    margin: -(TOUCH_TARGET_MIN - CLOSE_ICON) / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
