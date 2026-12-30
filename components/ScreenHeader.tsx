import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { HomeMode } from "@/components/homeMenuModel";
import { SlabKey } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { useNamePlace } from "@/components/bannerPlace";
import { ModeObject } from "@/components/ModeObject";
import { OfflineLine, useConnectionClaim, useDeviceOffline } from "@/components/OfflineBanner";
import { fitSize, stepDown } from "@/components/nameFit";
import { HEADER_TABS_H, usePage } from "@/components/pageFrame";
import { useFontScale } from "@/lib/device/orientation";
import { Enamel, Font, FontSize, IconSize, Menu, Spacing, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { useScreenKeys } from "@/components/useScreenKeys";
import { leaveScreen } from "@/lib/goHome";
import { useInFront } from "@/lib/useInFront";
import { useTranslation } from "@/lib/i18n";

const OBJECT = 36;
/** Of the title's size, where it has a line under it. */
const OVER_LINE = 0.82;
/** The screen's views, beside the title: as wide as this, or this share of the page. */
const TABS = { w: 320, share: 0.56 };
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
  bare = false,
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
  /** The way back and nothing else: what it leads out of stands beside it. */
  bare?: boolean;
}) {
  const { t } = useTranslation();
  const page = usePage();
  const { lying, across, head } = page;
  const inFront = useInFront();
  useScreenKeys(onBack ?? leaveScreen, inFront);
  // What lasts is said in the row itself: a slab hung over the page would cover it for as long.
  useConnectionClaim(inFront);
  const offline = useDeviceOffline();
  const subtitle = bare ? undefined : offline ? <OfflineLine /> : under;
  const end = lying && tabs ? <>{right}<View style={{ width: Math.min(TABS.w, across * TABS.share) }}>{tabs}</View></> : right;
  const [room, setRoom] = useState(0);
  const [titled, setTitled] = useState(0);
  const full = subtitle ? stepDown(head.title * OVER_LINE) : head.title;
  const fit = room && title ? fitSize(title.length, room, { letter: LETTER, least: FontSize.md, full }) : full;
  const size = fit < full ? stepDown(fit) : full;
  const named = useNamePlace(inFront && !bare && room > 0, {
    left: page.left + head.back + (object ? head.gap + OBJECT : 0) + head.gap,
    width: room,
    taken: subtitle ? undefined : Math.min(room, titled),
    k: head.k,
    size,
    middle: head.y + head.back / 2,
  });
  const tall = useFontScale() > 1;
  const bar = (
    <View style={[styles.bar, lying && !tall ? { height: head.back } : { minHeight: head.back }, { marginBottom: bare ? 0 : page.top - head.y - head.back }]} testID="screen-header">
      <SlabKey label={backLabel ?? t("common.back")} onPress={onBack ?? leaveScreen} k={head.k} style={{ width: head.back, height: head.back }}>
        <Ionicons name="chevron-back-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
      </SlabKey>
      {object && <View style={{ marginLeft: head.gap }}><ModeObject mode={object} size={OBJECT} /></View>}
      {!bare && (
        <Animated.View style={[styles.titleBlock, { marginLeft: head.gap }, named]} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
          {title ? (
            <Text onLayout={(e) => setTitled(e.nativeEvent.layout.width)} style={[styles.title, { fontSize: size }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} accessibilityRole="header">
              {title}
            </Text>
          ) : null}
          {typeof subtitle === "string" ? <Text style={styles.subtitle}>{subtitle}</Text> : subtitle}
        </Animated.View>
      )}
      {end ? <View style={[styles.rightSlot, { marginLeft: head.gap }, tall && styles.rightTall]}>{end}</View> : null}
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
  },
  tabs: { minHeight: HEADER_TABS_H },
  titleBlock: { flex: 1 },
  title: { alignSelf: "flex-start", maxWidth: "100%", fontFamily: Font.display, color: Menu.words },
  subtitle: { ...Type.body, color: Menu.line },
  // A control's own margin must not grow the bar past the back target.
  rightSlot: { height: TOUCH_TARGET_MIN, flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  /** Larger text makes the control taller than the back target, and the bar with it. */
  rightTall: { height: undefined, minHeight: TOUCH_TARGET_MIN },
});
