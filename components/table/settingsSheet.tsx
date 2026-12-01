// The rail's settings sheet — focus mode, the mid-round subset of sound,
// music and vibration, the left-handed swap, and the exit flow. Anchored
// beside the rail rather than as a React Native Modal: the rail's own menu
// knob has to stay tappable to close it, and a full-screen modal would take
// the tap away from it along with everything else.

import { Fragment, useEffect, useState, type ComponentProps } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, { SlideInLeft } from "react-native-reanimated";
import Feather from "@expo/vector-icons/Feather";
import { RAIL_TESTID } from "./chrome";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { TableText } from "./TableText";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, FontSize, Layer, makeShadow, Motion, Radius, Scrim, Spacing, TOUCH_TARGET_MIN, withAlpha } from "@/lib/theme";
import { SwitchVisual } from "@/components/SwitchVisual";
import { Slider } from "@/components/Slider";
import { volumeText } from "@/lib/audioLevel";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useSettings } from "@/context/SettingsContext";
import { hapticsAvailable } from "@/lib/platform";
import { a11yDialog, a11yHidden, a11yState, useA11yHint, useFocusTrap } from "@/lib/a11y";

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

const ROW_ICON = 17;
// Wider than the widest glyph, so the labels start at one x rather than at
// each icon's own advance.
const ROW_ICON_GUTTER = 22;
const ROW_PAD_H = Spacing.cosy;
const ROW_GAP = Spacing.cosy;
/** Hairlines start where the labels do, past the glyph column. */
const HAIRLINE_INSET = ROW_PAD_H + ROW_ICON_GUTTER + ROW_GAP;

function SheetRow({
  label,
  icon,
  hint,
  a11yLabel,
  a11yHint,
  on,
  onToggle,
  scale,
}: {
  label: string;
  icon: ComponentProps<typeof Feather>["name"];
  /** A second line under the label — visible, not a screen-reader-only hint. */
  hint?: string;
  /** When the row's own word is too terse spoken aloud — "Sounds" alone. */
  a11yLabel?: string;
  a11yHint?: string;
  on: boolean;
  onToggle: () => void;
  scale: number;
}) {
  const a11y = useA11yHint(a11yHint);
  return (
    <>
      <Pressable
        testID={`settings-row-${label}`}
        onPress={onToggle}
        accessibilityLabel={a11yLabel ?? label}
        {...a11yState({ role: "switch", checked: on })}
        {...a11y.props}
        style={({ pressed }) => [
          sheetStyles.row,
          { paddingHorizontal: ROW_PAD_H * scale, paddingVertical: Spacing.sm * scale, gap: ROW_GAP * scale },
          pressed && sheetStyles.rowPressed,
        ]}
      >
        <View style={[sheetStyles.rowLeft, { gap: ROW_GAP * scale }]} {...a11yHidden()}>
          <Feather
            name={icon}
            size={tableFontSize(ROW_ICON, scale)}
            color={Colors.textSecondary}
            style={{ width: ROW_ICON_GUTTER * scale, textAlign: "center" }}
            {...a11yHidden()}
          />
          <View style={sheetStyles.rowLabels}>
            <TableText numberOfLines={1} style={[sheetStyles.rowLabel, { fontSize: tableFontSize(FontSize.md, scale) }]}>
              {label}
            </TableText>
            {hint && (
              <TableText numberOfLines={1} style={[sheetStyles.rowHint, { fontSize: tableFontSize(FontSize.xs, scale) }]}>
                {hint}
              </TableText>
            )}
          </View>
        </View>
        <SwitchVisual on={on} scale={scale * SWITCH_SCALE} />
      </Pressable>
      {a11y.node}
    </>
  );
}

/** A volume, set with the same `Slider` the settings menu uses; the slider is the row's one accessible node. */
function SheetSlider({
  label,
  icon,
  a11yLabel,
  value,
  onChange,
  scale,
}: {
  label: string;
  icon: ComponentProps<typeof Feather>["name"];
  a11yLabel: string;
  value: number;
  onChange: (next: number) => void;
  scale: number;
}) {
  const { t } = useTranslation();
  return (
    <View
      testID={`settings-row-${label}`}
      style={{ paddingHorizontal: ROW_PAD_H * scale, paddingTop: Spacing.sm * scale }}
    >
      <View style={[sheetStyles.rowLeft, { gap: ROW_GAP * scale }]} {...a11yHidden()}>
        <Feather
          name={icon}
          size={tableFontSize(ROW_ICON, scale)}
          color={Colors.textSecondary}
          style={{ width: ROW_ICON_GUTTER * scale, textAlign: "center" }}
          {...a11yHidden()}
        />
        <TableText numberOfLines={1} style={[sheetStyles.rowLabel, { fontSize: tableFontSize(FontSize.md, scale) }]}>
          {label}
        </TableText>
      </View>
      <View style={{ marginLeft: (ROW_ICON_GUTTER + ROW_GAP) * scale }}>
        <Slider value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
      </View>
    </View>
  );
}

const SHEET_W = 228;
const SHEET_SHADOW = 34;
const SHEET_SHADOW_Y = 12;
const TITLE_TRACKING = 0.5;
const TITLE_LEADING = 1.25;
const FOOT_LEADING = 1.35;
const EXIT_EDGE = 1.5;
const EXIT_ICON = 16;
/** How much of the row list's own foot fades to nothing, the scroll affordance
 * that stands in for a scrollbar the sheet never shows. */
const ROWS_FADE_H = 18;

// Deep enough behind the felt's own greens that no card back or table felt
// reads as part of it, which is the whole reason those pickers stay out of
// this sheet.
const SHEET_GRADIENT = ["rgba(4,18,12,0.98)", "rgba(1,8,5,0.99)"] as const;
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
  focusMode: boolean;
  onToggleFocusMode: () => void;
  playOnLeft: boolean;
  onTogglePlayOnLeft: () => void;
  onExit: () => void;
}

/** Above the felt, the seats and the HUD chips; below the exit confirmation, which is a real Modal. */
const SHEET_Z = Layer.sheet;

export function GameSettingsSheet({
  rail,
  topPad,
  bottomPad,
  scale,
  onClose,
  focusMode,
  onToggleFocusMode,
  playOnLeft,
  onTogglePlayOnLeft,
  onExit,
}: GameSettingsSheetProps) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  // The persisted three come from the same context `SettingsModal` reads, and
  // they are read here rather than in `GameTable` so that only the sheet — a
  // subtree that exists solely while the player has it open — depends on the
  // provider being mounted above it.
  const {
    soundVolume,
    setSoundVolume,
    musicVolume,
    setMusicVolume,
    hapticsEnabled,
    setHapticsEnabled,
  } = useSettings();
  useEscapeToClose(onClose);
  useBackToClose(onClose);
  // The veil covers pixels and nothing else, so without this the hand, PASSA
  // and GIOCA all stay in the tab order behind it.
  useFocusTrap([SHEET_TESTID, RAIL_TESTID]);
  const [rowsH, setRowsH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const titleSize = tableFontSize(FontSize.lg, scale);
  const footSize = tableFontSize(FontSize.xs, scale);

  const rows = [
    <SheetSlider
      key="sounds"
      label={t("settings.sounds")}
      icon={soundVolume === 0 ? "volume-x" : "volume-2"}
      a11yLabel={t("settings.volumeA11yLabel")}
      value={soundVolume}
      onChange={setSoundVolume}
      scale={scale}
    />,
    <SheetSlider
      key="music"
      label={t("settings.music")}
      icon="music"
      a11yLabel={t("settings.musicVolumeA11yLabel")}
      value={musicVolume}
      onChange={setMusicVolume}
      scale={scale}
    />,
    hapticsAvailable && (
      <SheetRow
        key="haptics"
        label={t("settings.haptics")}
        icon="smartphone"
        a11yLabel={t("settings.hapticsA11yLabel")}
        a11yHint={t("settings.hapticsA11yHint")}
        on={hapticsEnabled}
        onToggle={() => setHapticsEnabled(!hapticsEnabled)}
        scale={scale}
      />
    ),
    <SheetRow
      key="focus"
      label={t("gameSettingsSheet.focusMode")}
      icon="eye"
      hint={t("gameSettingsSheet.focusModeHint")}
      a11yHint={t("gameSettingsSheet.focusModeA11yHint")}
      on={focusMode}
      onToggle={onToggleFocusMode}
      scale={scale}
    />,
    <SheetRow
      key="left"
      label={t("gameSettingsSheet.playOnLeft")}
      icon="corner-down-left"
      hint={t("gameSettingsSheet.playOnLeftHint")}
      a11yHint={t("gameSettingsSheet.playOnLeftA11yHint")}
      on={playOnLeft}
      onToggle={onTogglePlayOnLeft}
      scale={scale}
    />,
  ].filter(Boolean);

  return (
    <>
      {/* Starts at the rail's own outer edge, never under it — the menu knob
          that opened this has to stay reachable to close it again. */}
      <Pressable
        testID="settings-veil"
        onPress={onClose}
        {...a11yHidden()}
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
                  letterSpacing: TITLE_TRACKING * scale,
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
            <View style={[sheetStyles.group, { borderRadius: Radius.md * scale }]}>
              <ScrollView
                testID="settings-rows"
                style={sheetStyles.rows}
                showsVerticalScrollIndicator={false}
                onLayout={(e) => setRowsH(e.nativeEvent.layout.height)}
                onContentSizeChange={(_, h) => setContentH(h)}
              >
                {rows.map((row, i) => (
                  <Fragment key={i}>
                    {i > 0 && <View style={[sheetStyles.hairline, { marginLeft: HAIRLINE_INSET * scale }]} />}
                    {row}
                  </Fragment>
                ))}
              </ScrollView>
              {contentH > rowsH + 1 && (
                <LinearGradient
                  pointerEvents="none"
                  colors={ROWS_FADE_GRADIENT}
                  style={[sheetStyles.rowsFade, { height: ROWS_FADE_H * scale }]}
                />
              )}
            </View>

            <View style={sheetStyles.spring} />

            <Pressable
              testID="settings-exit"
              onPress={onExit}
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
              <Feather name="log-out" size={tableFontSize(EXIT_ICON, scale)} color={Colors.dangerDim} {...a11yHidden()} />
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
  header: { fontFamily: "Rajdhani_700Bold", color: Colors.text, flexShrink: 0 },
  group: {
    flexShrink: 1,
    minHeight: 0,
    backgroundColor: GROUP_FILL,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  rows: { flexGrow: 0, flexShrink: 1 },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.borderStrong },
  rowsFade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  spring: { flexGrow: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET_MIN,
  },
  rowPressed: { backgroundColor: Colors.goldGhost },
  rowLeft: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  rowLabels: { flexShrink: 1 },
  rowLabel: { fontFamily: "Rajdhani_600SemiBold", color: Colors.text },
  rowHint: { fontFamily: "Inter_400Regular", color: Colors.textMuted },
  exit: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.full,
    borderWidth: EXIT_EDGE,
    borderColor: EXIT_EDGE_COLOR,
    backgroundColor: EXIT_FILL,
  },
  exitPressed: { backgroundColor: Colors.redMuted },
  exitLabel: { fontFamily: "Rajdhani_700Bold", color: Colors.dangerDim, flexShrink: 1 },
  foot: { fontFamily: "Inter_400Regular", color: Colors.textMuted, textAlign: "center", flexShrink: 0 },
});
