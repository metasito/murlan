import { ChoiceChips } from "@/components/ChoiceChips";
import { SettingsRow } from "@/components/SettingsRow";
import { useSettings } from "@/context/SettingsContext";
import { OFFLINE_CLOCKS, offlineTurnSeconds, type OfflineClock } from "@/lib/game/turnSchedule";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const CLOCK_LABELS: Record<OfflineClock, TranslationKey> = {
  standard: "settings.turnClockStandard",
  relaxed: "settings.turnClockRelaxed",
  off: "settings.turnClockOff",
};

/**
 * The offline turn clock's row, in the settings menu and in an offline table's sheet; `scale` is the
 * sheet's. The sheet is too narrow for a named chip over its seconds, so there a timed chip shows its
 * seconds alone and still speaks its name.
 */
export function TurnClockRow({ scale }: { scale?: number }) {
  const { t } = useTranslation();
  const { offlineClock, setOfflineClock } = useSettings();
  const label = t("settings.turnClock");
  const inSheet = scale !== undefined;
  return (
    <SettingsRow testID={`settings-row-${label}`} icon="timer-outline" label={label} hint={inSheet ? undefined : t("settings.turnClockSubtitle")} scale={scale} stacked flush={inSheet}>
      <ChoiceChips
        choices={OFFLINE_CLOCKS.map((v) => {
          const seconds = offlineTurnSeconds(v);
          const name = t(CLOCK_LABELS[v]);
          if (seconds === null) return { value: v, label: name };
          const time = t("settings.turnClockSeconds", { seconds });
          const a11yLabel = `${name}, ${time}`;
          return inSheet ? { value: v, label: time, a11yLabel } : { value: v, label: name, detail: time, a11yLabel };
        })}
        fill={!inSheet}
        compact={inSheet}
        scale={scale}
        value={offlineClock}
        onChange={setOfflineClock}
        weight="caption"
        a11yLabel={t("settings.turnClockA11yLabel")}
      />
    </SettingsRow>
  );
}
