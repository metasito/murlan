// The rail's settings sheet — focus mode, the mid-round subset of sound,
// music and vibration, the left-handed swap, and the exit flow. Anchored
// beside the rail rather than as a React Native Modal: the rail's own menu
// knob has to stay tappable to close it, and a full-screen modal would take
// the tap away from it along with everything else.

import { Fragment, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, { SlideInLeft } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { RAIL_TESTID } from "./chrome";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { TableText } from "./TableText";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Font, FontSize, IconSize, Layer, makeShadow, Motion, Radius, Scrim, Spacing, Tracking, withAlpha } from "@/lib/theme";
import { SettingsHairline, SettingsRow } from "@/components/SettingsRow";
import { SwitchVisual } from "@/components/SwitchVisual";
import { Slider } from "@/components/Slider";
import { volumeText } from "@/lib/audioLevel";
import { uiFeedback } from "@/lib/device/feedback";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useSettings } from "@/context/SettingsContext";
import { hapticsAvailable } from "@/lib/platform";
import { a11yDialog, a11yHidden, a11yTabStop, useFocusTrap } from "@/lib/a11y";

const SHEET_TESTID = "settings-sheet";

/**
 * Closes on Escape, but only when nothing sits above the sheet already — a
 * react-native-web Modal (the exit confirmation) wires its own Escape
 * handler onto itself while `active`, and both listeners otherwise fire on
 * the same keypress, closing the confirmation *and* the sheet behind it in
 * one tap of a key the player only meant for the dialog on top.
 */
function useEscapeToClose(onEscape: () => void) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      onEscape();
    };
    document.addEventListener("keyup", handler);
    return () => document.removeEventListener("keyup", handler);
  }, [onEscape]);
}

/**
 * Android's back gesture is the system's own "dismiss what is on top", which a
 * React Native Modal answers for free. This sheet is not one, so unanswered the
 * gesture reaches the router and pops the whole game screen out from behind a
 * sheet the player only meant to close.
 */
function useBackToClose(onBack: () => void) {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
}

/** The sheet's rows are laid out at their own scale, so the switch follows it. */
const SWITCH_SCALE = 34 / 52;

const SHEET_W = 228;
const SHEET_SHADOW = 34;
const SHEET_SHADOW_Y = 12;
const TITLE_LEADING = 1.25;
const FOOT_LEADING = 1.35;
const EXIT_EDGE = 1.5;
/** How much of the row list's own foot fades to nothing, the scroll affordance
 * that stands in for a scrollbar the sheet never shows. */
const ROWS_FADE_H = 32;

// Deep enough behind the felt's own greens that no card back or table felt
// reads as part of it, which is the whole reason those pickers stay out of
// this sheet.
const SHEET_GRADIENT = ["#04120C", "#010805"] as const;
const GROUP_FILL = Colors.bgSurface;
// React Native has no CSS `mask` on either platform, so the fade paints the
// group's own fill over the rows it covers.
const ROWS_FADE_GRADIENT = [withAlpha(GROUP_FILL, 0), GROUP_FILL] as const;
// Leaving is reversible behind its confirmation, so it reads as a warning
// rather than the solid alarm of a delete.
const EXIT_EDGE_COLOR = withAlpha(Colors.danger, 0.6);
const EXIT_FILL = withAlpha(Colors.danger, 0.08);

export interface GameSettingsSheetProps {
  /** The rail's own width — the sheet and its veil both start at its outer edge. */
  rail: number;
  topPad: number;
  bottomPad: number;
  scale: number;
  /** The rail's menu knob closes the sheet too; this is every other way out. */
  onClose: () => void;
  onExit: () => void;
  /** A row only this table offers, after the shared ones. */
  extra?: ReactNode;
}

/** Above the felt, the seats and the HUD chips; below the exit confirmation, which is a real Modal. */
const SHEET_Z = Layer.sheet;

export function GameSettingsSheet({
  rail,
  topPad,
  bottomPad,
  scale,
  onClose,
  onExit,
  extra,
}: GameSettingsSheetProps) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  // Read here rather than in `GameTable` so that only the sheet — a subtree
  // that exists solely while the player has it open — depends on the provider
  // being mounted above it; the table reads its two through `useTableChoices`.
  const {
    soundVolume,
    setSoundVolume,
    musicVolume,
    setMusicVolume,
    hapticsEnabled,
    setHapticsEnabled,
    focusMode,
    setFocusMode,
    playOnLeft,
    setPlayOnLeft,
  } = useSettings();
  useEscapeToClose(onClose);
  useBackToClose(onClose);
  // The veil covers pixels and nothing else, so without this the hand, PASSA
  // and GIOCA all stay in the tab order behind it.
  useFocusTrap([SHEET_TESTID, RAIL_TESTID]);
  const [rowsH, setRowsH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const titleSize = tableFontSize(FontSize.lg, scale);
  const footSize = tableFontSize(FontSize.xs, scale);

  const toggle = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, on: boolean, set: (v: boolean) => void, extra: { hint?: string; a11yLabel?: string; a11yHint?: string }) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale} onPress={() => set(!on)} checked={on} {...extra}>
      <SwitchVisual on={on} scale={scale * SWITCH_SCALE} />
    </SettingsRow>
  );
  const volume = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, a11yLabel: string, value: number, onChange: (v: number) => void) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale} stacked>
      <Slider value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
    </SettingsRow>
  );

  const rows = [
    toggle("left", "return-down-back-outline", t("gameSettingsSheet.playOnLeft"), playOnLeft, setPlayOnLeft, {
      hint: t("gameSettingsSheet.playOnLeftHint"),
      a11yHint: t("gameSettingsSheet.playOnLeftA11yHint"),
    }),
    volume("sounds", soundVolume === 0 ? "volume-mute-outline" : "volume-high-outline", t("settings.sounds"), t("settings.volumeA11yLabel"), soundVolume, setSoundVolume),
    volume("music", "musical-notes-outline", t("settings.music"), t("settings.musicVolumeA11yLabel"), musicVolume, setMusicVolume),
    hapticsAvailable &&
      toggle("haptics", "phone-portrait-outline", t("settings.haptics"), hapticsEnabled, setHapticsEnabled, {
        a11yLabel: t("settings.hapticsA11yLabel"),
        a11yHint: t("settings.hapticsA11yHint"),
      }),
    extra,
    toggle("focus", "eye-outline", t("gameSettingsSheet.focusMode"), focusMode, setFocusMode, {
      hint: t("gameSettingsSheet.focusModeHint"),
      a11yHint: t("gameSettingsSheet.focusModeA11yHint"),
    }),
  ].filter(Boolean);

  return (
    <>
      {/* Starts at the rail's own outer edge, never under it — the menu knob
          that opened this has to stay reachable to close it again. */}
      <Pressable
        testID="settings-veil"
        onPress={onClose}
        {...a11yHidden()}
        {...a11yTabStop(false)}
        style={[
          sheetStyles.veil,
          { left: rail, right: 0, zIndex: SHEET_Z },
        ]}
      />
      {/* The slide starts a screen-width left; unclipped, it covers the knob mid-tap. */}
      <View style={[sheetStyles.sheetClip, { left: rail, zIndex: SHEET_Z + 1 }]}>
        <Animated.View
          testID={SHEET_TESTID}
          {...a11yDialog(t("gameSettingsSheet.title"))}
          entering={
            reduceMotion
              ? undefined
              : SlideInLeft.duration(Motion.duration.shift)
          }
          style={[
            sheetStyles.sheetPos,
            {
              top: topPad,
              bottom: bottomPad,
              width: SHEET_W * scale,
            },
          ]}
        >
          <LinearGradient
            colors={SHEET_GRADIENT}
            style={[
              sheetStyles.sheet,
              { borderRadius: Radius.lg * scale, padding: Spacing.cosy * scale, gap: Spacing.cosy * scale },
              makeShadow(Colors.shadow, 0, SHEET_SHADOW_Y * scale, 0.6, SHEET_SHADOW * scale, 12),
            ]}
          >
            <TableText
              numberOfLines={1}
              style={[
                sheetStyles.header,
                {
                  fontSize: titleSize,
                  lineHeight: titleSize * TITLE_LEADING,
                  letterSpacing: Tracking.title * scale,
                  paddingHorizontal: Spacing.xs * scale,
                  paddingTop: Spacing.xs * scale,
                },
              ]}
            >
              {t("gameSettingsSheet.title")}
            </TableText>

            {/* Sized to its rows and free to shrink: the sheet's own height is
                fixed by `top`/`bottom`, so the list is the one part that gives,
                and scrolls once it has to. */}
            <View style={[sheetStyles.group, { borderRadius: Radius.md * scale, paddingHorizontal: Spacing.sm * scale }]}>
              <ScrollView
                testID="settings-rows"
                style={sheetStyles.rows}
                showsVerticalScrollIndicator={false}
                onLayout={(e) => setRowsH(e.nativeEvent.layout.height)}
                onContentSizeChange={(_, h) => setContentH(h)}
                onScroll={(e) => setScrollY(e.nativeEvent.contentOffset.y)}
                scrollEventThrottle={16}
              >
                {rows.map((row, i) => (
                  <Fragment key={i}>
                    {i > 0 && <SettingsHairline scale={scale} />}
                    {row}
                  </Fragment>
                ))}
              </ScrollView>
              {contentH > rowsH + 1 && scrollY + rowsH < contentH - 1 && (
                <LinearGradient
                  testID="settings-rows-fade"
                  pointerEvents="none"
                  colors={ROWS_FADE_GRADIENT}
                  style={[sheetStyles.rowsFade, { height: ROWS_FADE_H * scale }]}
                />
              )}
            </View>

            <Pressable
              testID="settings-exit"
              onPress={() => {
                uiFeedback("light");
                onExit();
              }}
              accessibilityRole="button"
              accessibilityLabel={t("gameSettingsSheet.exit")}
              style={({ pressed }) => [
                sheetStyles.exit,
                {
                  gap: Spacing.sm * scale,
                  paddingHorizontal: Spacing.md * scale,
                  // The floor is physical, never `TOUCH_TARGET_MIN * scale`: a
                  // scaled box shrinks straight through it on a small phone.
                  minHeight: physicalTouchTarget(scale),
                },
                pressed && sheetStyles.exitPressed,
              ]}
            >
              <Ionicons name="log-out-outline" size={tableFontSize(IconSize.m, scale)} color={Colors.dangerDim} {...a11yHidden()} />
              <TableText
                {...a11yHidden()}
                numberOfLines={2}
                style={[sheetStyles.exitLabel, { fontSize: tableFontSize(FontSize.md, scale) }]}
              >
                {t("gameSettingsSheet.exit")}
              </TableText>
            </Pressable>

            <TableText
              style={[sheetStyles.foot, { fontSize: footSize, lineHeight: footSize * FOOT_LEADING }]}
            >
              {t("gameSettingsSheet.footnote")}
            </TableText>
          </LinearGradient>
        </Animated.View>
      </View>
    </>
  );
}

const sheetStyles = StyleSheet.create({
  // Both horizontal edges are set per render: the veil starts at the rail's
  // outer edge and runs to the far one, whichever side the rail is on.
  veil: {
    position: "absolute",
    top: 0,
    bottom: 0,
    backgroundColor: Scrim.medium,
  },
  sheetClip: { position: "absolute", top: 0, right: 0, bottom: 0, overflow: "hidden", pointerEvents: "box-none" },
  sheetPos: { position: "absolute", left: 0 },
  sheet: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  header: { fontFamily: Font.rajdhaniBold, color: Colors.text, flexShrink: 0 },
  group: {
    flexShrink: 1,
    minHeight: 0,
    backgroundColor: GROUP_FILL,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  rows: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  rowsFade: { position: "absolute", left: 0, right: 0, bottom: 0, pointerEvents: "none" },
  exit: {
    flexShrink: 0,
    marginTop: "auto",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.full,
    borderWidth: EXIT_EDGE,
    borderColor: EXIT_EDGE_COLOR,
    backgroundColor: EXIT_FILL,
  },
  exitPressed: { backgroundColor: Colors.redMuted },
  exitLabel: { fontFamily: Font.rajdhaniBold, color: Colors.dangerDim, flexShrink: 1 },
  foot: { fontFamily: Font.inter, color: Colors.textMuted, textAlign: "center", flexShrink: 0 },
});
