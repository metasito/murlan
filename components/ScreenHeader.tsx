// The bar every menu screen opens with: a way back, a centred title, and
// whatever that screen puts on the right.
//
// The title is centred by balancing the back control with a spacer, both at
// the TOUCH_TARGET_MIN width the control itself takes.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import { IconButton } from "@/components/IconButton";
import { Colors, FontSize, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";

/** A typed URL or an opened link can start the stack here, with nothing under it. */
export function leaveScreen() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

export function ScreenHeader({
  title,
  onBack,
  right,
  backLabel,
}: {
  /** Omitted only where the screen has no name to give — see app/auth.tsx. */
  title?: string;
  /** Defaults to going back. Pass one where leaving needs a confirmation. */
  onBack?: () => void;
  /** Sits opposite the back control; the spacer that centres the title if absent. */
  right?: React.ReactNode;
  backLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.bar}>
      <IconButton
        name="chevron-back"
        label={backLabel ?? t("common.back")}
        onPress={onBack ?? leaveScreen}
      />
      {title === undefined ? <View style={styles.fill} /> : (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      )}
      {right ?? <View style={styles.balance} />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    paddingBottom: Spacing.sm,
    marginBottom: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    flex: 1,
    textAlign: "center",
    ...Type.heading,
    fontSize: FontSize.xl,
    letterSpacing: 0.5,
  },
  fill: { flex: 1 },
  balance: { width: TOUCH_TARGET_MIN },
});
