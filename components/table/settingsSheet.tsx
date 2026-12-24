// The rail's settings sheet — focus mode, the mid-round subset of sound,
// music and vibration, the left-handed swap, and the exit flow. Anchored
// beside the rail rather than as a React Native Modal: the rail's own menu
// knob has to stay tappable to close it, and a full-screen modal would take
// the tap away from it along with everything else.

import { Fragment, type ComponentProps, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { RAIL_TESTID } from "./chrome";
import { useBackToClose, useEscapeToClose } from "./useDismissKeys";
import { pastPhone } from "@/components/seatLayout";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { TableText } from "./TableText";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Enamel, Font, FontSize, IconSize, Layer, Radius, Scrim, Spacing, Surface, withAlpha } from "@/lib/theme";
import { SheetIn } from "@/components/sheetMotion";
import { SettingsRow } from "@/components/SettingsRow";
import { useMoreBelow } from "@/components/useMoreBelow";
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

const SHEET_W = 476;
/** A slider beside its word, in a column of half the sheet. */
const SLIDER_W = 104;
const EXIT_W = 190;
const TITLE_LEADING = 1.25;
const FOOT_LEADING = 1.35;
const EXIT_SIDE = 3;
const EXIT_SINK = 2;
/** How much of the row list's own foot fades to nothing, the scroll affordance
 * that stands in for a scrollbar the sheet never shows. */
const ROWS_FADE_H = 32;

export interface GameSettingsSheetProps {
  /** The rail's own width — the sheet and its veil both start at its outer edge. */
  rail: number;
  topPad: number;
  bottomPad: number;
  /** The width between the rail and the table's far margin. */
  room: number;
  scale: number;
  /** The rail's menu knob turns into the cross and closes the sheet; this is every other way out. */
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
  room,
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
  const group = Enamel.track.foot;
  const { hasMore, scroller } = useMoreBelow(ROWS_FADE_H * scale);
  const titleSize = tableFontSize(FontSize.lg, scale);
  const target = physicalTouchTarget(scale);
  const footSize = tableFontSize(FontSize.xs, scale);

  const toggle = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, on: boolean, set: (v: boolean) => void, extra: { hint?: string; a11yLabel?: string; a11yHint?: string }) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale} onPress={() => set(!on)} checked={on} {...extra}>
      <SwitchVisual on={on} scale={scale * SWITCH_SCALE} />
    </SettingsRow>
  );
  const volume = (key: string, icon: ComponentProps<typeof SettingsRow>["icon"], label: string, a11yLabel: string, value: number, onChange: (v: number) => void) => (
    <SettingsRow key={key} testID={`settings-row-${label}`} icon={icon} label={label} scale={scale}>
      <View style={{ width: SLIDER_W * scale, marginVertical: -Spacing.sm * scale }}>
        <Slider scale={pastPhone(scale)} value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
      </View>
    </SettingsRow>
  );

  const columns = [[
    toggle("left", "return-down-back-outline", t("gameSettingsSheet.playOnLeft"), playOnLeft, setPlayOnLeft, {
      hint: t("gameSettingsSheet.playOnLeftHint"),
      a11yHint: t("gameSettingsSheet.playOnLeftA11yHint"),
    }),
    volume("sounds", soundVolume === 0 ? "volume-mute-outline" : "volume-high-outline", t("settings.sounds"), t("settings.volumeA11yLabel"), soundVolume, setSoundVolume),
    volume("music", "musical-notes-outline", t("settings.music"), t("settings.musicVolumeA11yLabel"), musicVolume, setMusicVolume),
  ], [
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
  ]];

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
              width: Math.min(SHEET_W * scale, room),
            },
          ]}
        >
          <View style={[sheetStyles.sheet, { borderRadius: Radius.lg * scale, paddingHorizontal: Spacing.md * scale, paddingTop: Spacing.xs * scale, paddingBottom: Spacing.cosy * scale, gap: Spacing.sm * scale }]}>
            <TableText numberOfLines={1} style={[sheetStyles.title, { marginTop: Spacing.xs * scale, fontSize: titleSize, lineHeight: titleSize * TITLE_LEADING }]}>
              {t("gameSettingsSheet.title")}
            </TableText>

            {/* Sized to its rows and free to shrink: `top` and `bottom` bound the
                sheet, so the list is the one part that gives, and scrolls once
                it has to. */}
            <View style={[sheetStyles.group, { backgroundColor: group, borderRadius: Radius.md * scale, paddingHorizontal: Spacing.sm * scale }]}>
              <ScrollView
                testID="settings-rows"
                style={sheetStyles.rows}
                showsVerticalScrollIndicator={false}
                {...scroller}
              >
                <View style={[sheetStyles.columns, { gap: Spacing.lg * scale }]}>
                  {columns.map((rows, i) => (
                    <View key={i} style={sheetStyles.column}>
                      {rows.map((row, j) => (
                        <Fragment key={j}>{row}</Fragment>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
              {hasMore && (
                <LinearGradient
                  testID="settings-rows-fade"
                  pointerEvents="none"
                  colors={[withAlpha(group, 0), group]}
                  style={[sheetStyles.rowsFade, { height: ROWS_FADE_H * scale }]}
                />
              )}
            </View>

            <View style={[sheetStyles.end, { gap: Spacing.md * scale }]}>
              <TableText
                style={[sheetStyles.foot, { fontSize: footSize, lineHeight: footSize * FOOT_LEADING }]}
              >
                {t("gameSettingsSheet.footnote")}
              </TableText>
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
                    minWidth: EXIT_W * scale,
                  },
                  pressed && sheetStyles.exitPressed,
                ]}
              >
                <Ionicons name="log-out-outline" size={tableFontSize(IconSize.m, scale)} color={Enamel.redOff.ink} {...a11yHidden()} />
                <TableText
                  {...a11yHidden()}
                  numberOfLines={2}
                  style={[sheetStyles.exitLabel, { fontSize: tableFontSize(FontSize.md, scale) }]}
                >
                  {t("gameSettingsSheet.exit")}
                </TableText>
              </Pressable>
            </View>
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
  sheetPos: { position: "absolute", left: 0, pointerEvents: "box-none" },
  sheet: { flexShrink: 1, ...Surface.ground },
  title: { flexShrink: 0, fontFamily: Font.title, color: Colors.text },
  group: {
    flexShrink: 1,
    minHeight: 0,
    overflow: "hidden",
  },
  columns: { flexDirection: "row" },
  column: { flex: 1 },
  end: { flexShrink: 0, flexDirection: "row", alignItems: "center" },
  rows: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  rowsFade: { position: "absolute", left: 0, right: 0, bottom: 0, pointerEvents: "none" },
  exit: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.key,
    backgroundColor: Enamel.redOff.face,
    boxShadow: `inset 0px 1px 0px ${Enamel.redOff.lip}, 0px ${EXIT_SIDE}px 0px ${Enamel.redOff.side}`,
  },
  exitPressed: { transform: [{ translateY: EXIT_SINK }], boxShadow: `inset 0px 1px 0px ${Enamel.redOff.lip}, 0px ${EXIT_SIDE - EXIT_SINK}px 0px ${Enamel.redOff.side}` },
  exitLabel: { fontFamily: Font.tableBold, color: Enamel.redOff.ink, flexShrink: 1 },
  foot: { fontFamily: Font.tableText, color: Colors.textMuted, flex: 1 },
});
