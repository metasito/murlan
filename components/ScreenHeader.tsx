import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import type { HomeMode } from "@/components/homeMenuModel";
import { IconButton } from "@/components/IconButton";
import { ModeObject } from "@/components/ModeObject";
import { useIsLandscape } from "@/lib/device/orientation";
import { Colors, FontSize, IconSize, SCREEN_HEADER_H, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";

/** A typed URL or an opened link can start the stack here, with nothing under it. */
export function leaveScreen() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

const OBJECT = 36;

/** The row every menu screen opens with: a way back, the title in home's own face, and whatever that screen puts on the right. */
export function ScreenHeader({
  title,
  onBack,
  right,
  backLabel,
  subtitle,
  object,
}: {
  /** Omitted where the body below already names the screen. */
  title?: string;
  /** A string is set as a caption; a node is placed as given. */
  subtitle?: React.ReactNode;
  /** Defaults to going back. Pass one where leaving needs a confirmation. */
  onBack?: () => void;
  /** Sits at the far end of the row. */
  right?: React.ReactNode;
  backLabel?: string;
  /** The way to play this screen belongs to, shown by its thing beside the title. */
  object?: HomeMode;
}) {
  const { t } = useTranslation();
  const large = useIsLandscape() && !subtitle;
  return (
    <View style={styles.bar} testID="screen-header">
      <IconButton
        name="chevron-back-outline"
        color={Colors.text}
        style={styles.back}
        label={backLabel ?? t("common.back")}
        onPress={onBack ?? leaveScreen}
      />
      {object && <ModeObject mode={object} size={OBJECT} />}
      <View style={[styles.titleBlock, !!object && styles.besideObject]}>
        {title ? (
          <Text style={[styles.title, large && styles.titleLarge]} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        ) : null}
        {typeof subtitle === "string" ? <Text style={styles.subtitle}>{subtitle}</Text> : subtitle}
      </View>
      {right ? <View style={styles.rightSlot}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    minHeight: SCREEN_HEADER_H,
    marginBottom: Spacing.xs,
  },
  // The arrow, not the box round it, stands on the screen's margin.
  back: { marginLeft: (IconSize.l - TOUCH_TARGET_MIN) / 2 },
  titleBlock: { flex: 1 },
  besideObject: { marginLeft: Spacing.sm },
  title: Type.heading,
  titleLarge: { fontSize: FontSize.xxl },
  subtitle: Type.caption,
  // A control's own margin must not grow the bar past the back target.
  rightSlot: { height: TOUCH_TARGET_MIN, justifyContent: "center" },
});
