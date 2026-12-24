import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import type { HomeMode } from "@/components/homeMenuModel";
import { SlabKey } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { ModeObject } from "@/components/ModeObject";
import { useIsLandscape } from "@/lib/device/orientation";
import { Enamel, Font, FontSize, IconSize, Menu, SCREEN_HEADER_H, Spacing, TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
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
    <View style={[styles.bar, large && styles.barWide]} testID="screen-header">
      <SlabKey label={backLabel ?? t("common.back")} onPress={onBack ?? leaveScreen} style={styles.back}>
        <Ionicons name="chevron-back-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
      </SlabKey>
      {object && <ModeObject mode={object} size={OBJECT} />}
      <View style={styles.titleBlock}>
        {title ? (
          <Text style={[styles.title, large && styles.titleLarge]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} accessibilityRole="header">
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
  /** What stands under it may rise out of its frame. */
  barWide: { marginBottom: Spacing.cosy },
  back: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN },
  titleBlock: { flex: 1, marginLeft: Spacing.cosy },
  title: { fontFamily: Font.display, fontSize: FontSize.xl, color: Menu.words },
  titleLarge: { fontSize: FontSize.xxl },
  subtitle: Type.caption,
  // A control's own margin must not grow the bar past the back target.
  rightSlot: { height: TOUCH_TARGET_MIN, justifyContent: "center" },
});
