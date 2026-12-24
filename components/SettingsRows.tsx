// The settings that stand both on the settings page and in the table's sheet, and the columns either lays its rows in.
// The sheet passes `scale`, as it does to every `SettingsRow`.
import { Children, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { pastPhone } from "@/components/seatLayout";
import { SettingsRow } from "@/components/SettingsRow";
import { Slider } from "@/components/Slider";
import { SwitchVisual } from "@/components/SwitchVisual";
import { useSettings } from "@/context/SettingsContext";
import { volumeText } from "@/lib/audioLevel";
import { useTranslation } from "@/lib/i18n";
import { hapticsAvailable } from "@/lib/platform";
import { Spacing } from "@/lib/theme";

/** The sheet's words are smaller than the page's, and its switch with them. */
const SWITCH_IN_SHEET = 34 / 52;
/** Of its row, beside the name. */
const SLIDER_W = "52%";

type RowProps = Pick<ComponentProps<typeof SettingsRow>, "icon" | "label" | "scale">;

/** A setting that is on or off: the whole row is the switch. */
export function SwitchRow({ icon, label, hint, a11yLabel, a11yHint, scale, on, onChange }: RowProps & Pick<ComponentProps<typeof SettingsRow>, "hint" | "a11yLabel" | "a11yHint"> & { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <SettingsRow testID={`settings-row-${label}`} icon={icon} label={label} hint={hint} a11yLabel={a11yLabel} a11yHint={a11yHint} scale={scale} onPress={() => onChange(!on)} checked={on}>
      <SwitchVisual on={on} scale={scale === undefined ? 1 : scale * SWITCH_IN_SHEET} />
    </SettingsRow>
  );
}

function VolumeRow({ icon, label, scale, value, onChange, a11yLabel }: RowProps & { value: number; onChange: (value: number) => void; a11yLabel: string }) {
  const { t } = useTranslation();
  const overPadding = -Spacing.sm * (scale ?? 1);
  return (
    <SettingsRow testID={`settings-row-${label}`} icon={icon} label={label} scale={scale}>
      <View style={[styles.slider, { marginVertical: overPadding }]}>
        <Slider scale={pastPhone(scale ?? 1)} value={value} onValueChange={onChange} a11yLabel={a11yLabel} valueText={volumeText(t, value)} />
      </View>
    </SettingsRow>
  );
}

/** Sound, music, and vibration where the device has it. */
export function SoundRows({ scale }: { scale?: number }) {
  const { t } = useTranslation();
  const { soundVolume, setSoundVolume, musicVolume, setMusicVolume, hapticsEnabled, setHapticsEnabled } = useSettings();
  return (
    <>
      <VolumeRow icon={soundVolume === 0 ? "volume-mute-outline" : "volume-high-outline"} label={t("settings.sounds")} a11yLabel={t("settings.volumeA11yLabel")} value={soundVolume} onChange={setSoundVolume} scale={scale} />
      <VolumeRow icon="musical-notes-outline" label={t("settings.music")} a11yLabel={t("settings.musicVolumeA11yLabel")} value={musicVolume} onChange={setMusicVolume} scale={scale} />
      {hapticsAvailable && (
        <SwitchRow icon="phone-portrait-outline" label={t("settings.haptics")} a11yLabel={t("settings.hapticsA11yLabel")} a11yHint={t("settings.hapticsA11yHint")} on={hapticsEnabled} onChange={setHapticsEnabled} scale={scale} />
      )}
    </>
  );
}

/** Groups of rows side by side where each keeps `least` of the width there is, and one under the other where not. */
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
  slider: { width: SLIDER_W },
  columns: { flexDirection: "row", flexWrap: "wrap", rowGap: Spacing.md },
  column: { flexGrow: 1, flexShrink: 1 },
});
