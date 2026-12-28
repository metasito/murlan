// The settings of sound, which the page and the table's sheet both have, and the columns the sheet stands its controls in.
import { Children, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSettings } from "@/context/SettingsContext";
import { useTranslation } from "@/lib/i18n";
import { hapticsAvailable } from "@/lib/platform";
import { Spacing } from "@/lib/theme";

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

/** Groups of controls side by side where each keeps `least` of the width there is, and one under the other where not. */
export function SettingsColumns({ least, gap, children }: { least: number; gap: number; children: ReactNode }) {
  return (
    <View style={[styles.columns, { columnGap: gap }]}>
      {Children.map(children, (group) => (
        <View style={[styles.column, { flexBasis: least }]}>{group}</View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", flexWrap: "wrap", rowGap: Spacing.cosy },
  column: { flexGrow: 1, flexShrink: 1, gap: Spacing.cosy, justifyContent: "space-between" },
});
