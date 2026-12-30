// The settings of sound, which the page and the table's sheet both have, and the columns the sheet stands its controls in.
import { Children, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSettings } from "@/context/SettingsContext";
import { useTranslation } from "@/lib/i18n";
import { hapticsAvailable } from "@/lib/platform";

/** Sound, music, and vibration where the device has it. */
export function useSound() {
  const { t } = useTranslation();
  const { soundVolume, setSoundVolume, musicVolume, setMusicVolume, hapticsEnabled, setHapticsEnabled } = useSettings();
  return {
    sounds: { label: t("settings.sounds"), a11yLabel: t("settings.volumeA11yLabel"), value: soundVolume, onChange: setSoundVolume },
    music: { label: t("settings.music"), a11yLabel: t("settings.musicVolumeA11yLabel"), value: musicVolume, onChange: setMusicVolume },
    vibration: hapticsAvailable ? { label: t("settings.haptics"), a11yLabel: t("settings.hapticsA11yLabel"), a11yHint: t("settings.hapticsA11yHint"), on: hapticsEnabled, onChange: setHapticsEnabled } : null,
  };
}

/** Controls two to a row where each keeps `least` of the width there is, one where not, and a last one left over takes its row. Two of unlike height stand on one foot. */
export function SettingsGrid({ least, gap, children }: { least: number; gap: number; children: ReactNode }) {
  return (
    <View style={[styles.grid, { gap }]}>
      {Children.toArray(children).map((control, i) => (
        <View key={i} style={[styles.cell, { flexBasis: least }]}>{control}</View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" },
  cell: { flexGrow: 1, flexShrink: 1 },
});
