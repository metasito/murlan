// The rail's settings sheet — focus mode, the language, the mid-round subset
// of sound, music and vibration, the left-handed swap, and the exit flow. Anchored
// beside the rail rather than as a React Native Modal: the rail's own menu
// knob has to stay tappable to close it, and a full-screen modal would take
// the tap away from it along with everything else.

import { useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { type AnimatedStyle } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { RAIL_TESTID } from "./chrome";
import { useBackToClose } from "@/lib/useBackGuard";
import { useEscapeToClose } from "./useDismissKeys";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { TableText } from "./TableText";
import { Gradient } from "@/components/parts/Gradient";
import { Colors, Enamel, Font, FontSize, IconSize, Layer, Radius, Scrim, Spacing, Surface, withAlpha } from "@/lib/theme";
import { LanguageTrack } from "@/components/LanguageTrack";
import { SheetIn } from "@/components/sheetMotion";
import { Named, SwitchKey, TRACK_H, Volume } from "@/components/SettingsParts";
import { SettingsColumns, useSound } from "@/components/SettingsRows";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { TurnClockTrack } from "@/components/TurnClockRow";
import { useMoreBelow } from "@/components/useMoreBelow";
import { byTestId, enterFocus } from "@/lib/focus";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { nameStep } from "@/components/nameFit";
import { useSettings } from "@/context/SettingsContext";
import { a11yDialog, a11yHidden, a11yTabStop, a11yVeiled, useFocusTrap } from "@/lib/a11y";

/** On the web it comes in the sheet's own download, as only the sheet opens it at a table. */
export { PlayerSheet } from "@/components/PlayerMenu";

const SHEET_TESTID = "settings-sheet";

const SHEET_W = 560;
/** The least a column of rows keeps its words whole in: two stand side by side on every phone. */
const COLUMN_W = 196;
const CLOCK_H = 58;
const TITLE_LEADING = 1.25;
/** How much of the row list's own foot fades to nothing, the scroll affordance
 * that stands in for a scrollbar the sheet never shows. */
const ROWS_FADE_H = 32;

interface Person {
  id: string;
  username: string;
  seat: number;
}

export interface SheetPeople {
  players: readonly Person[];
  onOpen: (player: Person) => void;
}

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
  /** What only this table offers, before what every table does. */
  extra?: ReactNode;
  /** The other people at the table, to be reported or blocked. */
  people?: SheetPeople;
  /** The table keeps its own time, so the player sets it. */
  clock?: boolean;
  /** Closed it is on its way out: still drawn, and out of every player's reach. */
  open?: boolean;
  light?: AnimatedStyle<ViewStyle>;
}

function SheetHolds({ onClose }: { onClose: () => void }) {
  useEscapeToClose(onClose);
  useBackToClose(onClose);
  // The veil covers pixels and nothing else, so without this the hand, PASSA
  // and GIOCA all stay in the tab order behind it.
  useFocusTrap([SHEET_TESTID, RAIL_TESTID]);
  return null;
}

/** A key's lower edge and shadow, which the list would cut at its own sides. */
const SIDE_AIR = 6;

/** A switch of the sheet, at least as tall as a touch. */
export function SheetSwitch({ scale, icon, ...choice }: Omit<ComponentProps<typeof SwitchKey>, "k"> & { scale: number }) {
  return (
    <View style={{ minHeight: physicalTouchTarget(scale) }}>
      <SwitchKey {...choice} icon={icon} k={scale} />
    </View>
  );
}

function PersonKey({ username, scale, onPress, ref }: { username: string; scale: number; onPress: () => void; ref?: Ref<ComponentRef<typeof View>> }) {
  const { t } = useTranslation();
  const [w, setW] = useState(0);
  const full = tableFontSize(FontSize.md, scale);
  return (
    <SlabKey ref={ref} testID="sheet-person" k={scale} label={t("playerMenu.openA11yLabel", { username })} onPress={onPress} style={[sheetStyles.person, { minHeight: physicalTouchTarget(scale), flexBasis: COLUMN_W * scale }]}>
      <View style={[sheetStyles.personRow, { gap: Spacing.sm * scale, paddingHorizontal: Spacing.cosy * scale }]}>
        <View style={sheetStyles.personName} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          <SlabText size={w > 0 ? nameStep(username, w, full) : full} align="left">{username}</SlabText>
        </View>
        <Ionicons name="ellipsis-horizontal-outline" size={tableFontSize(IconSize.m, scale)} color={Enamel.slab.ink} {...a11yHidden()} />
      </View>
    </SlabKey>
  );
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
  people,
  clock = false,
  open = true,
  light,
}: GameSettingsSheetProps) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  // Read here rather than in `GameTable` so that only the sheet — a subtree
  // that exists solely while the player has it open — depends on the provider
  // being mounted above it; the table reads its two through `useTableChoices`.
  const { focusMode, setFocusMode, playOnLeft, setPlayOnLeft } = useSettings();
  const reach = open ? undefined : ("none" as const);
  const { sounds, music, vibration } = useSound();
  const { hasMore, hasPast, scroller } = useMoreBelow(ROWS_FADE_H * scale);
  const titleSize = tableFontSize(FontSize.lg, scale);
  const target = physicalTouchTarget(scale);
  const exitSize = tableFontSize(FontSize.md, scale);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const firstPerson = useRef<ComponentRef<typeof View>>(null);
  const others = people?.players.length ?? 0;
  const showPeople = () => {
    list.current?.scrollToEnd({ animated: !reduceMotion });
    if (Platform.OS === "web") enterFocus(byTestId("sheet-person"));
    else if (firstPerson.current) AccessibilityInfo.sendAccessibilityEvent(firstPerson.current, "focus");
  };

  const rows = (
    <SettingsColumns least={COLUMN_W * scale} gap={Spacing.lg * scale}>
      <>
        <Volume icon={sounds.value === 0 ? "volume-mute-outline" : "volume-high-outline"} {...sounds} k={scale} />
        <Volume icon="musical-notes-outline" {...music} k={scale} />
        {vibration && <SheetSwitch icon="phone-portrait-outline" {...vibration} scale={scale} />}
        <LanguageTrack k={scale} height={Math.max(TRACK_H * scale, target)} ask={false} />
      </>
      <>
        {clock && (
          <Named label={t("settings.turnClock")} k={scale}>
            <TurnClockTrack k={scale} height={CLOCK_H * scale} />
          </Named>
        )}
        {extra}
        <SheetSwitch icon="hand-left-outline" label={t("gameSettingsSheet.playOnLeft")} a11yHint={t("gameSettingsSheet.playOnLeftA11yHint")} on={playOnLeft} onChange={setPlayOnLeft} scale={scale} />
        <SheetSwitch icon="eye-outline" label={t("gameSettingsSheet.focusMode")} a11yHint={t("gameSettingsSheet.focusModeA11yHint")} on={focusMode} onChange={setFocusMode} scale={scale} />
      </>
    </SettingsColumns>
  );

  return (
    <>
      {open && <SheetHolds onClose={onClose} />}
      {/* Two halves: the menu knob that opened this has to stay lit and reachable to close it again. */}
      <Pressable testID="settings-veil-edge" accessible={false} pointerEvents={reach} onPress={onClose} {...a11yHidden()} {...a11yTabStop(false)} style={[sheetStyles.veil, { left: 0, width: rail, zIndex: Layer.rail - 1 }]}>
        <Animated.View style={[sheetStyles.shade, light]} />
      </Pressable>
      <Pressable
        testID="settings-veil"
        accessible={false}
        pointerEvents={reach}
        onPress={onClose}
        {...a11yHidden()}
        {...a11yTabStop(false)}
        style={[
          sheetStyles.veil,
          { left: rail, right: 0, zIndex: SHEET_Z },
        ]}
      >
        <Animated.View style={[sheetStyles.shade, light]} />
      </Pressable>
      {/* The slide starts a screen-width left; unclipped, it covers the knob mid-tap. */}
      <Animated.View testID="settings-place" {...a11yVeiled(!open)} pointerEvents={reach ?? "box-none"} style={[sheetStyles.sheetClip, { left: rail, zIndex: SHEET_Z + 1 }, light]}>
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
          <View style={[sheetStyles.sheet, { borderRadius: Radius.lg * scale, padding: Spacing.wide * scale, gap: Spacing.sm * scale }]}>
            <View style={[sheetStyles.head, { gap: Spacing.sm * scale }]}>
              <TableText numberOfLines={1} style={[sheetStyles.title, { fontSize: titleSize, lineHeight: titleSize * TITLE_LEADING }]}>
                {t("gameSettingsSheet.title")}
              </TableText>
              {others > 0 && (
                <SlabKey testID="settings-people" k={scale} label={t("gameSettingsSheet.people")} onPress={showPeople} style={{ minHeight: target }}>
                  <View style={[sheetStyles.exit, { gap: Spacing.sm * scale, paddingHorizontal: Spacing.wide * scale }]}>
                    <Ionicons name="flag-outline" size={tableFontSize(IconSize.m, scale)} color={Enamel.slab.ink} {...a11yHidden()} />
                    <SlabText size={exitSize}>{t("playerMenu.report")}</SlabText>
                  </View>
                </SlabKey>
              )}
              <SlabKey testID="settings-exit" k={scale} label={t("gameSettingsSheet.exit")} onPress={onExit} style={{ minHeight: target }}>
                <View style={[sheetStyles.exit, { gap: Spacing.sm * scale, paddingHorizontal: Spacing.lg * scale }]}>
                  <Ionicons name="log-out-outline" size={tableFontSize(IconSize.m, scale)} color={Enamel.redOff.ink} {...a11yHidden()} />
                  <TableText numberOfLines={1} style={[sheetStyles.exitLabel, { fontSize: exitSize }]}>
                    {t("gameSettingsSheet.exit")}
                  </TableText>
                </View>
              </SlabKey>
            </View>

            {/* Sized to its rows and free to shrink: `top` and `bottom` bound the
                sheet, so the list is the one part that gives, and scrolls once
                it has to. */}
            <View style={[sheetStyles.group, { marginHorizontal: -SIDE_AIR * scale }]}>
              <ScrollView
                ref={list}
                testID="settings-rows"
                style={sheetStyles.rows}
                contentContainerStyle={{ paddingHorizontal: SIDE_AIR * scale, paddingBottom: SIDE_AIR * scale }}
                showsVerticalScrollIndicator={false}
                {...scroller}
              >
                {rows}
                {people && others > 0 && (
                  <Named label={t("gameSettingsSheet.people")} k={scale} style={{ marginTop: Spacing.lg * scale }}>
                    <View style={[sheetStyles.people, { columnGap: Spacing.lg * scale }]}>
                      {people.players.map((player, i) => (
                        <PersonKey key={player.id} ref={i === 0 ? firstPerson : undefined} username={player.username} scale={scale} onPress={() => people.onOpen(player)} />
                      ))}
                      {/* A third stands in one column, like the two over it. */}
                      {others > 1 && others % 2 === 1 && <View style={[sheetStyles.person, { flexBasis: COLUMN_W * scale }]} />}
                    </View>
                  </Named>
                )}
              </ScrollView>
              {hasPast && (
                <Gradient
                  testID="settings-rows-fade-top"
                  pointerEvents="none"
                  colors={[Enamel.ground, withAlpha(Enamel.ground, 0)]}
                  style={[sheetStyles.rowsFade, sheetStyles.rowsFadeTop, { height: ROWS_FADE_H * scale }]}
                />
              )}
              {hasMore && (
                <Gradient
                  testID="settings-rows-fade"
                  pointerEvents="none"
                  colors={[withAlpha(Enamel.ground, 0), Enamel.ground]}
                  style={[sheetStyles.rowsFade, { height: ROWS_FADE_H * scale }]}
                />
              )}
            </View>
          </View>
        </Animated.View>
      </Animated.View>
    </>
  );
}

const sheetStyles = StyleSheet.create({
  veil: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  shade: { flex: 1, backgroundColor: Scrim.medium },
  sheetClip: { position: "absolute", top: 0, right: 0, bottom: 0, overflow: "hidden" },
  sheetPos: { position: "absolute", left: 0, pointerEvents: "box-none" },
  sheet: { flexShrink: 1, ...Surface.ground },
  head: { flexShrink: 0, flexDirection: "row", alignItems: "center" },
  title: { flexGrow: 1, flexShrink: 1, fontFamily: Font.title, color: Colors.text },
  group: {
    flexShrink: 1,
    minHeight: 0,
    overflow: "hidden",
  },
  rows: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  people: { flexDirection: "row", flexWrap: "wrap", rowGap: Spacing.cosy },
  person: { flexGrow: 1, flexShrink: 1 },
  personRow: { flex: 1, flexDirection: "row", alignItems: "center" },
  personName: { flex: 1 },
  rowsFade: { position: "absolute", left: 0, right: 0, bottom: 0, pointerEvents: "none" },
  rowsFadeTop: { top: 0, bottom: undefined },
  exit: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  exitLabel: { fontFamily: Font.tableBold, color: Enamel.redOff.ink, flexShrink: 1 },
});
