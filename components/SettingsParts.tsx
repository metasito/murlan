// The controls the menu's settings and the table's sheet are both made of: apart from the menu's own, which stay out of the web first load.
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LEAST, stepDown, twoLineStep } from "@/components/nameFit";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { Sunk, TrackLabel } from "@/components/parts/Track";
import { Slider } from "@/components/Slider";
import { SwitchVisual } from "@/components/SwitchVisual";
import { a11yHidden } from "@/lib/a11y";
import { volumeText } from "@/lib/audioLevel";
import { useFontScale, useIsLandscape } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { Enamel, Font, FontSize, IconSize, Radius, Spacing, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

export const TRACK_H = 48;
/** The width a switch's sign stands in. */
export const SIGN_W = 36;
const WORDS = FontSize.md;
/** A control grows with the room, and gets no smaller than on a phone. */
export const large = (k: number): number => Math.max(1, k);

/** A control under its own name, standing in the room. The control says the name aloud. */
export function Named({ label, note, k, style, children }: { label: string; note?: string; k: number; style?: object; children: React.ReactNode }) {
  const lying = useIsLandscape();
  return (
    <View testID={`settings-row-${label}`} style={style}>
      <View style={[styles.name, !lying && styles.airy]} {...a11yHidden()}>
        <TrackLabel k={k} style={styles.label}>{label}</TrackLabel>
        {note ? <Text numberOfLines={1} style={styles.note} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Volume({ icon, label, a11yLabel, value, onChange, k }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; a11yLabel: string; value: number; onChange: (value: number) => void; k: number }) {
  const { t } = useTranslation();
  const grown = large(k);
  return (
    <Named label={label} k={k} style={styles.volume}>
      <View style={[styles.pit, { height: TRACK_H * k }]}>
        <Sunk corner={Radius.key} />
        <Ionicons name={icon} size={IconSize.m * grown} color={Enamel.track.ink} {...a11yHidden()} />
        <View style={styles.slider}>
          <Slider value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} scale={grown} />
        </View>
      </View>
    </Named>
  );
}

/** A setting that is on or off: the whole key is the switch. `stacked` stands its words over the switch, for a key half a column wide. */
export function SwitchKey({ icon, label, a11yLabel = label, a11yHint, on, onChange, k, sign, stacked = false, among = [label] }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; a11yLabel?: string; a11yHint: string; on: boolean; onChange: (on: boolean) => void; k: number; /** In the icon's place: the thing itself, as the switch leaves it. */ sign?: React.ReactNode; stacked?: boolean; /** The labels it stands with, all set as large as the longest of them can be. */ among?: readonly string[] }) {
  const grown = large(k);
  const [w, setW] = useState(0);
  const text = useFontScale();
  const full = stepDown((stacked ? FontSize.sm : WORDS) * grown);
  const size = Math.max(LEAST / text, Math.min(...among.map((words) => twoLineStep(words, w / text, full))));
  const words = (
    <View style={stacked ? undefined : styles.switchWords} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <SlabText size={w > 0 ? size : full} lines={2} align="left">{label}</SlabText>
    </View>
  );
  const mark = sign ?? <Ionicons name={icon} size={IconSize.m * grown} color={Enamel.slab.ink} {...a11yHidden()} />;
  return (
    <SlabKey testID={`settings-row-${label}`} role="switch" checked={on} label={a11yLabel} hint={a11yHint} feedback="selection" k={k} onPress={() => onChange(!on)} style={styles.switch}>
      {stacked ? (
        <View style={styles.switchStack}>
          {words}
          <View style={styles.switchFoot}>
            {mark}
            <SwitchVisual on={on} scale={grown * STACKED_SWITCH} />
          </View>
        </View>
      ) : (
        <View style={styles.switchRow}>
          <View style={[styles.sign, { width: SIGN_W * grown }]}>{mark}</View>
          {words}
          <SwitchVisual on={on} scale={grown} />
        </View>
      )}
    </SlabKey>
  );
}

/** The switch and a drawn sign a little smaller where the words stand over them, so all fit a short page lying down. */
export const STACKED_SWITCH = 0.85;

const styles = StyleSheet.create({
  name: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: Spacing.sm, marginBottom: Spacing.xs },
  airy: { marginBottom: Spacing.cosy },
  label: { flexShrink: 1 },
  note: { flexShrink: 1, fontFamily: Font.text, fontSize: FontSize.sm, color: Enamel.slab.ink },
  volume: { flex: 1 },
  pit: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.cosy },
  slider: { flex: 1 },
  switch: { flex: 1 },
  sign: { alignItems: "center" },
  switchRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingLeft: Spacing.sm, paddingRight: Spacing.cosy },
  switchWords: { flex: 1 },
  switchStack: { flex: 1, alignSelf: "stretch", justifyContent: "space-between", gap: Spacing.xs, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs },
  switchFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
