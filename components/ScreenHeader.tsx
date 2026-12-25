import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { HomeMode } from "@/components/homeMenuModel";
import { SlabKey } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { ModeObject } from "@/components/ModeObject";
import { OfflineLine, useConnectionClaim, useDeviceOffline } from "@/components/OfflineBanner";
import { fitSize } from "@/components/nameFit";
import { HEADER_TABS_H, usePage } from "@/components/pageFrame";
import { useFontScale } from "@/lib/device/orientation";
import { Enamel, Font, FontSize, IconSize, Menu, SCREEN_HEADER_H, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { leaveScreen } from "@/lib/goHome";
import { useInFront } from "@/lib/useInFront";
import { useTranslation } from "@/lib/i18n";

const OBJECT = 36;
/** The screen's views, beside the title: as wide as this, or this share of the page. */
const TABS = { w: 320, share: 0.46 };
/** A letter's share of its size, in the title's wide face. */
const LETTER = 0.62;

/** The row every menu screen opens with: a way back, the title in home's own face, and whatever that screen puts on the right. */
export function ScreenHeader({
  title,
  onBack,
  right,
  tabs,
  backLabel,
  subtitle: under,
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
  /** The track that turns to another view of this screen: at the far end of the row, or upright in a row of its own. */
  tabs?: React.ReactNode;
  backLabel?: string;
  /** The way to play this screen belongs to, shown by its thing beside the title. */
  object?: HomeMode;
}) {
  const { t } = useTranslation();
  const { lying, across } = usePage();
  // A notice hangs at the far end of the row; where that is taken, the row says itself what lasts.
  const taken = !!tabs || !!right;
  useConnectionClaim(useInFront() && taken);
  const offline = useDeviceOffline() && taken;
  const subtitle = offline ? <OfflineLine /> : under;
  const large = lying && !subtitle;
  const end = lying && tabs ? <View style={{ width: Math.min(TABS.w, across * TABS.share) }}>{tabs}</View> : right;
  const [room, setRoom] = useState(0);
  const full = large ? FontSize.xxl : FontSize.xl;
  const size = room && title ? fitSize(title.length, room, { letter: LETTER, least: FontSize.md, full }) : full;
  const tall = useFontScale() > 1;
  const bar = (
    <View style={[styles.bar, large && styles.barWide]} testID="screen-header">
      <SlabKey label={backLabel ?? t("common.back")} onPress={onBack ?? leaveScreen} style={styles.back}>
        <Ionicons name="chevron-back-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
      </SlabKey>
      {object && <ModeObject mode={object} size={OBJECT} />}
      <View style={styles.titleBlock} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
        {title ? (
          <Text style={[styles.title, { fontSize: size }]} numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">
            {title}
          </Text>
        ) : null}
        {typeof subtitle === "string" ? <Text style={styles.subtitle}>{subtitle}</Text> : subtitle}
      </View>
      {end ? <View style={[styles.rightSlot, tall && styles.rightTall]}>{end}</View> : null}
    </View>
  );
  if (lying || !tabs) return bar;
  return (
    <>
      {bar}
      <View style={styles.tabs}>{tabs}</View>
    </>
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
  tabs: { minHeight: HEADER_TABS_H },
  back: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN },
  titleBlock: { flex: 1, marginLeft: Spacing.cosy },
  title: { fontFamily: Font.display, color: Menu.words },
  subtitle: Type.caption,
  // A control's own margin must not grow the bar past the back target.
  rightSlot: { height: TOUCH_TARGET_MIN, justifyContent: "center" },
  /** Larger text makes the control taller than the back target, and the bar with it. */
  rightTall: { height: undefined, minHeight: TOUCH_TARGET_MIN },
});
