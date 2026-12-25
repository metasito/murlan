import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, { useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSuitColors } from "@/components/CardView";
import { suitMarksPath } from "@/components/cardFaceModel";
import { stepDown } from "@/components/nameFit";
import { Slab, SlabKey, SlabText } from "@/components/parts/Slab";
import { Sunk, Track, TrackLabel } from "@/components/parts/Track";
import { useSound } from "@/components/SettingsRows";
import { Slider } from "@/components/Slider";
import { SwitchVisual } from "@/components/SwitchVisual";
import { TurnClockTrack } from "@/components/TurnClockRow";
import { useNotification } from "@/context/NotificationContext";
import { useSettings } from "@/context/SettingsContext";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, type MotionPreference } from "@/lib/accessibility";
import { volumeText } from "@/lib/audioLevel";
import { useFontScale, useIsLandscape } from "@/lib/device/orientation";
import { registerForPush } from "@/lib/device/pushRegistration";
import type { Suit } from "@/lib/game/gameEngine";
import { useTranslation, type Locale, type TranslationKey } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Font, FontSize, IconSize, Motion, Radius, Spacing } from "@/lib/theme";

const TRACK_H = 48;
/** Of the one whose options have a second line. */
const CLOCK_H = 56;
const SWITCH = { least: 46, most: 64 };
/** The most between two of a side's controls: past that they stand together in the middle of the room. */
const APART = 56;
/** Between the two sides of the console. */
const COLUMNS_GAP = 24;
const WORDS = FontSize.md;
const NAME = { least: 14, leading: 1.2 };

const MOTION_CHOICES: MotionPreference[] = ["system", "on", "off"];
const MOTION_LABELS: Record<MotionPreference, TranslationKey> = {
  system: "settings.motionSystem",
  on: "settings.motionReduced",
  off: "settings.motionFull",
};

/** A control under its own name, standing in the room. The control says the name aloud. */
export function Named({ label, note, k, style, children }: { label: string; note?: string; k: number; style?: object; children: React.ReactNode }) {
  const lying = useIsLandscape();
  return (
    <View testID={`settings-row-${label}`} style={style}>
      <View style={[styles.name, !lying && styles.airy]} {...a11yHidden()}>
        <TrackLabel k={k} style={styles.label}>{label}</TrackLabel>
        {note ? <Text numberOfLines={1} style={styles.note}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Volume({ icon, label, a11yLabel, value, onChange, k }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; a11yLabel: string; value: number; onChange: (value: number) => void; k: number }) {
  const { t } = useTranslation();
  return (
    <Named label={label} k={k} style={styles.volume}>
      <View style={[styles.pit, { height: TRACK_H * k }]}>
        <Sunk corner={Radius.key} />
        <Ionicons name={icon} size={IconSize.m} color={Enamel.track.ink} {...a11yHidden()} />
        <View style={styles.slider}>
          <Slider value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
        </View>
      </View>
    </Named>
  );
}

/** A setting that is on or off: the whole key is the switch. */
export function SwitchKey({ icon, label, a11yLabel = label, a11yHint, on, onChange, k, sign }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; a11yLabel?: string; a11yHint: string; on: boolean; onChange: (on: boolean) => void; k: number; /** In the icon's place: the thing itself, as the switch leaves it. */ sign?: React.ReactNode }) {
  return (
    <SlabKey testID={`settings-row-${label}`} role="switch" checked={on} label={a11yLabel} hint={a11yHint} feedback="selection" k={k} onPress={() => onChange(!on)} style={styles.switch}>
      <View style={styles.switchRow}>
        <View style={styles.sign}>{sign ?? <Ionicons name={icon} size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />}</View>
        <View style={styles.switchWords}>
          <SlabText size={stepDown(WORDS * Math.max(1, k))} lines={2} align="left">{label}</SlabText>
        </View>
        <SwitchVisual on={on} />
      </View>
    </SlabKey>
  );
}

const SUITS: Suit[] = ["spades", "hearts", "clubs", "diamonds"];
const MARK = { size: 13, every: 15, plate: 36 };
const MARKS_W = MARK.every + MARK.size;

/** The four suits on a chip of card, in the colours the hand now has them. */
function SuitMarks() {
  const colors = useSuitColors();
  return (
    <Slab of="ivory" corner={Radius.sm} style={styles.marks}>
      <Svg width={MARKS_W} height={MARKS_W}>
        {SUITS.map((suit, i) => (
          <Path key={suit} fill={colors[suit]} d={suitMarksPath(suit, [{ x: (i % 2) * MARK.every + MARK.size / 2, y: Math.floor(i / 2) * MARK.every + MARK.size / 2, size: MARK.size, flipped: false }])} />
        ))}
      </Svg>
    </Slab>
  );
}

/** One knock of the table, on the key that turns it on. */
const KNOCK = [5, -3, 0];

function ShakeKey({ k, style }: { k: number; style: object }) {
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
export function SettingsControls({ lying, k }: { lying: boolean; k: number }) {
  const { t, locale, setLocale, locales, localeLabels } = useTranslation();
  const { notifyError } = useNotification();
  const { motion, setMotion, fourColourSuits, setFourColourSuits } = useSettings();
  const { sounds, music, vibration } = useSound();
  const text = Math.max(1, useFontScale());
  const track = TRACK_H * k * text;
  const clock = CLOCK_H * k * text;
  const box = [styles.box, { minHeight: SWITCH.least * text, maxHeight: SWITCH.most * k * text }];
  /** Lying and with two of them, each switch stands beside a track of the other side, as low as it. */
  const paired = lying && !vibration;
  const nameH = Math.max(NAME.least, NAME.least * k) * NAME.leading * text + Spacing.xs;
  const under = { marginTop: paired ? nameH : 0 };
  const together = 3 * nameH + 2 * track + clock + 2 * APART;
  const beside = (h: number) => (paired ? [under, { height: h }] : box);
  const switches = (
    <>
      {vibration && (
        <View style={box}>
          <SwitchKey icon="phone-portrait-outline" {...vibration} k={k} />
        </View>
      )}
      <ShakeKey k={k} style={beside(clock)} />
      <View style={beside(track)}>
        <SwitchKey icon="color-palette-outline" label={t("settings.fourColourSuits")} a11yHint={t("settings.fourColourSuitsA11yHint")} on={fourColourSuits} onChange={setFourColourSuits} k={k} sign={<SuitMarks />} />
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
        {paired ? switches : <View style={styles.switches}>{switches}</View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  console: { gap: Spacing.md },
  lying: { flexGrow: 1, flexDirection: "row", gap: COLUMNS_GAP, marginVertical: "auto" },
  column: { gap: Spacing.md },
  side: { flex: 1, gap: Spacing.sm, justifyContent: "space-between" },
  name: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: Spacing.sm, marginBottom: Spacing.xs },
  airy: { marginBottom: Spacing.cosy },
  label: { flexShrink: 1 },
  note: { flexShrink: 1, fontFamily: Font.text, fontSize: FontSize.sm, color: Enamel.slab.ink },
  volumes: { flexDirection: "row", gap: Spacing.cosy },
  volume: { flex: 1 },
  pit: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.cosy },
  slider: { flex: 1 },
  switches: { flexGrow: 1, gap: Spacing.cosy, justifyContent: "flex-end" },
  box: { flexGrow: 1 },
  switch: { flex: 1 },
  sign: { width: MARK.plate, alignItems: "center" },
  switchRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingLeft: Spacing.sm, paddingRight: Spacing.cosy },
  switchWords: { flex: 1 },
  marks: { width: MARK.plate, height: MARK.plate, alignItems: "center", justifyContent: "center" },
});
