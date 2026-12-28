import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, { useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { useSuitColors } from "@/components/CardView";
import { suitMarksPath } from "@/components/cardFaceModel";
import { Slab } from "@/components/parts/Slab";
import { Track } from "@/components/parts/Track";
import { large, Named, SIGN_W, STACKED_SWITCH, SwitchKey, TRACK_H, Volume } from "@/components/SettingsParts";
import { useSound } from "@/components/SettingsRows";
import { switchRow } from "@/components/switchRows";
import { TurnClockTrack } from "@/components/TurnClockRow";
import { useNotification } from "@/context/NotificationContext";
import { useSettings } from "@/context/SettingsContext";
import { usePrefersReducedMotion, type MotionPreference } from "@/lib/accessibility";
import { useFontScale } from "@/lib/device/orientation";
import { registerForPush } from "@/lib/device/pushRegistration";
import type { Suit } from "@/lib/game/gameEngine";
import { useTranslation, type Locale, type TranslationKey } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Motion, Radius, Spacing } from "@/lib/theme";

/** Of the one whose options have a second line. */
const CLOCK_H = 56;
const SWITCH = { least: 46, most: 64 };
/** The most between two of a side's controls: past that they stand together in the middle of the room. */
const APART = 56;
/** Between the two sides of the console. */
const COLUMNS_GAP = 24;
const NAME = { least: 14, leading: 1.2 };

const MOTION_CHOICES: MotionPreference[] = ["system", "on", "off"];
const MOTION_LABELS: Record<MotionPreference, TranslationKey> = {
  system: "settings.motionSystem",
  on: "settings.motionReduced",
  off: "settings.motionFull",
};

const SUITS: Suit[] = ["spades", "hearts", "clubs", "diamonds"];
const MARK = { size: 13, every: 15 };
const MARKS_W = MARK.every + MARK.size;

/** The four suits on a chip of card, in the colours the hand now has them. */
function SuitMarks({ k }: { k: number }) {
  const colors = useSuitColors();
  return (
    <Slab of="ivory" k={k} corner={Radius.sm} style={[styles.marks, { width: SIGN_W * k, height: SIGN_W * k }]}>
      <Svg width={MARKS_W * k} height={MARKS_W * k} viewBox={`0 0 ${MARKS_W} ${MARKS_W}`} preserveAspectRatio="xMidYMid meet">
        {SUITS.map((suit, i) => (
          <Path key={suit} fill={colors[suit]} d={suitMarksPath(suit, [{ x: (i % 2) * MARK.every + MARK.size / 2, y: Math.floor(i / 2) * MARK.every + MARK.size / 2, size: MARK.size, flipped: false }])} />
        ))}
      </Svg>
    </Slab>
  );
}

/** One knock of the table, on the key that turns it on. */
const KNOCK = [5, -3, 0];

function ShakeKey({ k, style, stacked }: { k: number; style: object; stacked?: boolean }) {
  const { t } = useTranslation();
  const { screenShake, setScreenShake } = useSettings();
  const reduceMotion = usePrefersReducedMotion();
  const knock = useOwnedValue(0);
  const knocked = useAnimatedStyle(() => ({ transform: [{ translateX: knock.get() }] }));
  return (
    <Animated.View style={[style, knocked]}>
      <SwitchKey
        icon="pulse-outline"
        label={t("settings.screenShake")}
        a11yLabel={t("settings.screenShakeA11yLabel")}
        a11yHint={t("settings.screenShakeA11yHint")}
        on={screenShake}
        onChange={(on) => {
          setScreenShake(on);
          if (on && !reduceMotion) knock.set(withSequence(...KNOCK.map((x) => withTiming(x, { duration: Motion.duration.flash }))));
        }}
        k={k}
        stacked={stacked}
      />
    </Animated.View>
  );
}

async function handleLocale(setLocale: (next: Locale) => Promise<void>, next: Locale, missed: () => void) {
  try {
    await setLocale(next);
  } catch {
    return missed();
  }
  // The server renders a push with no client in the loop, so this device's
  // language has to be re-registered here or the next invite arrives in the
  // old one. A no-op on every platform that cannot receive a push.
  void registerForPush();
}

/** Everything a player sets, at once: what is one of three on the left, what is more or less and on or off on the right. */
export function SettingsControls({ lying, h, k }: { lying: boolean; /** The room there is, lying down. */ h: number; k: number }) {
  const { t, locale, setLocale, locales, localeLabels } = useTranslation();
  const { notifyError } = useNotification();
  const { motion, setMotion, fourColourSuits, setFourColourSuits, reduceFlashes, setReduceFlashes } = useSettings();
  const { sounds, music, vibration } = useSound();
  const text = Math.max(1, useFontScale());
  const track = TRACK_H * k * text;
  const clock = CLOCK_H * k * text;
  const box = [styles.box, { minHeight: SWITCH.least * text, maxHeight: SWITCH.most * k * text }];
  const nameH = Math.max(NAME.least, NAME.least * k) * NAME.leading * text + Spacing.xs;
  const together = 3 * nameH + 2 * track + clock + 2 * APART;
  const rowH = switchRow(Math.min(h, together) - nameH - track, vibration ? 4 : 3, clock);
  /** Lying down, a switch is a row as wide as its side of the console; two stand abreast, their words over them, only where a short page has no room for that. */
  const stacked = lying && rowH === null;
  const cell = !lying ? box : stacked ? [styles.cell, { minHeight: SWITCH.least * text }] : { height: rowH ?? undefined };
  const switches = (
    <>
      {vibration && (
        <View style={cell}>
          <SwitchKey icon="phone-portrait-outline" {...vibration} k={k} stacked={stacked} />
        </View>
      )}
      <ShakeKey k={k} style={cell} stacked={stacked} />
      <View style={cell}>
        <SwitchKey icon="color-palette-outline" label={t("settings.fourColourSuits")} a11yHint={t("settings.fourColourSuitsA11yHint")} on={fourColourSuits} onChange={setFourColourSuits} k={k} sign={<SuitMarks k={large(k) * (stacked ? STACKED_SWITCH : 1)} />} stacked={stacked} />
      </View>
      <View style={cell}>
        <SwitchKey icon="eye-off-outline" label={t("settings.reduceFlashes")} a11yHint={t("settings.reduceFlashesA11yHint")} on={reduceFlashes} onChange={setReduceFlashes} k={k} stacked={stacked} />
      </View>
    </>
  );
  return (
    <View style={[styles.console, lying && [styles.lying, { maxHeight: together }]]}>
      <View style={[styles.column, lying && styles.side]}>
        <Named label={t("settings.language")} k={k}>
          <Track k={k} height={track} options={locales.map((code) => ({ value: code, label: localeLabels[code] }))} value={locale} onChange={(next) => void handleLocale(setLocale, next, () => notifyError(t("common.inlineError")))} a11yLabel={t("settings.language")} />
        </Named>
        <Named label={t("settings.turnClock")} note={t("settings.turnClockSubtitle")} k={k}>
          <TurnClockTrack k={k} height={clock} />
        </Named>
        <Named label={t("settings.motion")} k={k}>
          <Track k={k} height={track} options={MOTION_CHOICES.map((v) => ({ value: v, label: t(MOTION_LABELS[v]) }))} value={motion} onChange={setMotion} a11yLabel={t("settings.motionA11yLabel")} />
        </Named>
      </View>
      <View style={[styles.column, lying && styles.side]}>
        <View style={styles.volumes}>
          <Volume icon={sounds.value === 0 ? "volume-mute-outline" : "volume-high-outline"} {...sounds} k={k} />
          <Volume icon="musical-notes-outline" {...music} k={k} />
        </View>
        {!lying ? <View style={styles.switches}>{switches}</View> : stacked ? <View style={styles.grid}>{switches}</View> : switches}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  console: { gap: Spacing.md },
  lying: { flexGrow: 1, flexDirection: "row", gap: COLUMNS_GAP, marginVertical: "auto" },
  column: { gap: Spacing.md },
  side: { flex: 1, gap: Spacing.slim, justifyContent: "space-between" },
  volumes: { flexDirection: "row", gap: Spacing.cosy },
  switches: { flexGrow: 1, gap: Spacing.cosy, justifyContent: "flex-end" },
  grid: { flexGrow: 1, flexDirection: "row", flexWrap: "wrap", gap: Spacing.cosy, alignContent: "stretch" },
  cell: { flexBasis: "47%", flexGrow: 1 },
  box: { flexGrow: 1 },
  marks: { alignItems: "center", justifyContent: "center" },
});
