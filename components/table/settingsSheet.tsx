// The rail's settings sheet — focus mode, the mid-round subset of sound,
// music and vibration, the left-handed swap, and the exit flow. Anchored
// beside the rail rather than as a React Native Modal: the rail's own menu
// knob has to stay tappable to close it, and a full-screen modal would take
// the tap away from it along with everything else.

import { Fragment, useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { RAIL_TESTID } from "./chrome";
import { useBackToClose, useEscapeToClose } from "./useDismissKeys";
import { pastPhone } from "@/components/seatLayout";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { TableText } from "./TableText";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Font, FontSize, IconSize, Layer, Menu, PanelEdge, pressDim, Radius, Scrim, Spacing, TOUCH_TARGET_MIN, withAlpha } from "@/lib/theme";
import { useRoomMode } from "@/components/roomMode";
import { SheetIn } from "@/components/sheetMotion";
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

/** The sheet's rows are laid out at their own scale, so the switch follows it. */
const SWITCH_SCALE = 34 / 52;

const SHEET_W = 228;
const TITLE_LEADING = 1.25;
const FOOT_LEADING = 1.35;
const EXIT_EDGE = 1.5;
/** How much of the row list's own foot fades to nothing, the scroll affordance
 * that stands in for a scrollbar the sheet never shows. */
const ROWS_FADE_H = 32;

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
  const mode = useRoomMode();
  const [surface, group] = [Menu.dialog[mode], Menu.dialogWell[mode]];
  const [rowsH, setRowsH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const titleSize = tableFontSize(FontSize.lg, scale);
  const target = physicalTouchTarget(scale);
  const footSize = tableFontSize(FontSize.xs, scale);

  const toggle = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, on: boolean, set: (v: boolean) => void, extra: { hint?: string; a11yLabel?: string; a11yHint?: string }) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale} onPress={() => set(!on)} checked={on} {...extra}>
      <SwitchVisual on={on} scale={scale * SWITCH_SCALE} />
    </SettingsRow>
  );
  const volume = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, a11yLabel: string, value: number, onChange: (v: number) => void) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale} stacked>
      <Slider scale={pastPhone(scale)} value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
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
      {/* Two halves: the menu knob that opened this has to stay lit and reachable to close it again. */}
      <Pressable testID="settings-veil-edge" onPress={onClose} {...a11yHidden()} {...a11yTabStop(false)} style={[sheetStyles.veil, { left: 0, width: rail, zIndex: Layer.rail - 1 }]} />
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
              : SheetIn.left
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
          <View style={[sheetStyles.sheet, { backgroundColor: surface, borderRadius: Radius.lg * scale, paddingHorizontal: Spacing.md * scale, paddingTop: Spacing.xs * scale, paddingBottom: Spacing.cosy * scale, gap: Spacing.sm * scale }]}>
            <View style={[sheetStyles.titleRow, { minHeight: target }]}>
              <TableText numberOfLines={1} style={[sheetStyles.title, { fontSize: titleSize, lineHeight: titleSize * TITLE_LEADING }]}>
                {t("gameSettingsSheet.title")}
              </TableText>
              <Pressable
                testID="settings-close"
                onPress={() => {
                  uiFeedback("light");
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel={t("settings.closeA11yLabel")}
                style={pressDim([sheetStyles.close, { width: target, height: target, marginRight: -Spacing.sm * scale }])}
              >
                <Ionicons name="close-outline" size={tableFontSize(IconSize.l, scale)} color={Colors.text} {...a11yHidden()} />
              </Pressable>
            </View>

            {/* Sized to its rows and free to shrink: the sheet's own height is
                fixed by `top`/`bottom`, so the list is the one part that gives,
                and scrolls once it has to. */}
            <View style={[sheetStyles.group, { backgroundColor: group, borderRadius: Radius.md * scale, paddingHorizontal: Spacing.sm * scale }]}>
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
                  colors={[withAlpha(group, 0), group]}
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
                  minHeight: target,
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
          </View>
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
  sheet: { flex: 1, boxShadow: PanelEdge },
  titleRow: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  title: { flex: 1, fontFamily: Font.title, color: Colors.text },
  close: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },
  group: {
    flexShrink: 1,
    minHeight: 0,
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
    borderRadius: Radius.key,
    borderWidth: EXIT_EDGE,
    borderColor: EXIT_EDGE_COLOR,
    backgroundColor: EXIT_FILL,
  },
  exitPressed: { backgroundColor: Colors.redMuted },
  exitLabel: { fontFamily: Font.tableBold, color: Colors.dangerDim, flexShrink: 1 },
  foot: { fontFamily: Font.tableText, color: Colors.textMuted, textAlign: "center", flexShrink: 0 },
});
