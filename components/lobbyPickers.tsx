import React from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ChoiceChips } from "@/components/ChoiceChips";
import { Colors, IconSize, type IconStep } from "@/lib/theme";
import { useTranslation, type TFn } from "@/lib/i18n";
import { a11yHidden } from "@/lib/a11y";
import { modeLabel } from "@/lib/modeLabel";
import { MATCH_LENGTH_TITLE } from "@/lib/matchLengthLabel";
import {
  MATCH_LENGTHS,
  TEAMS_PLAYER_COUNT,
  firstTargetFor,
  modeFits,
  type GameMode,
  type MatchLength,
} from "@/lib/game/gameEngine";

const SEAT_COUNTS = [2, 3, 4] as const;
const MODES: readonly GameMode[] = ["free_for_all", "teams"];

export function ModeIcon({ mode, size, color }: { mode: GameMode; size: IconStep; color: string }) {
  return <Ionicons name={mode === "teams" ? "people-outline" : "person-outline"} size={IconSize[size]} color={color} {...a11yHidden()} />;
}

export function SeatCountPicker({
  value,
  onChange,
  mode,
  compact = false,
}: {
  value: number;
  onChange: (count: number) => void;
  mode: GameMode;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ChoiceChips
      choices={SEAT_COUNTS.map((n) => {
        const seats = t("lobby.playerCountOptionA11yLabel", { n });
        const fits = modeFits(mode, n);
        return {
          value: n,
          label: String(n),
          a11yLabel: fits
            ? seats
            : t("lobby.seatsNeedModeA11yLabel", { seats, mode: modeLabel(mode, t), n: TEAMS_PLAYER_COUNT }),
          disabled: !fits,
        };
      })}
      value={value}
      onChange={onChange}
      weight="digit"
      compact={compact}
    />
  );
}

export function ModePicker({
  value,
  onChange,
  seats,
  compact = false,
}: {
  value: GameMode;
  onChange: (mode: GameMode) => void;
  seats: number;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const step: IconStep = compact ? "s" : "m";
  return (
    <ChoiceChips
      choices={MODES.map((mode) => {
        const label = modeLabel(mode, t);
        const fits = modeFits(mode, seats);
        return {
          value: mode,
          label,
          a11yLabel: fits ? label : t("lobby.modeNeedsSeatsA11yLabel", { mode: label, n: TEAMS_PLAYER_COUNT }),
          disabled: !fits,
          icon: (active: boolean) => (
            <ModeIcon
              mode={mode}
              size={step}
              color={active ? Colors.chosenInk : Colors.textSecondary}
            />
          ),
        };
      })}
      value={value}
      onChange={onChange}
      iconStep={step}
      weight={compact ? "caption" : "label"}
      compact={compact}
      lines={3}
    />
  );
}

/** What a match of that length is played to. */
export function matchLengthDetail(length: MatchLength, seats: number, t: TFn): string {
  return length === "single" ? t("lobby.formatSingleSub") : t("lobby.formatMatchSub", { target: firstTargetFor(seats, length) });
}

export function MatchLengthPicker({
  value,
  onChange,
  seats,
  twoColumns = false,
  oneRow = false,
}: {
  value: MatchLength;
  onChange: (length: MatchLength) => void;
  seats: number;
  twoColumns?: boolean;
  /** Equal shares of one row, titles alone: `matchLengthDetail` of the one chosen is then the caller's to show. */
  oneRow?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ChoiceChips
      choices={MATCH_LENGTHS.map((length) => {
        const title = t(MATCH_LENGTH_TITLE[length]);
        const detail = matchLengthDetail(length, seats, t);
        return {
          value: length,
          label: title,
          detail: oneRow ? undefined : detail,
          a11yLabel: t("lobby.formatA11yLabel", { format: title, detail }),
        };
      })}
      value={value}
      onChange={onChange}
      weight={oneRow ? "label" : "title"}
      twoColumns={twoColumns}
      // Sized to their words, wrapping: three equal shares cut "Partita" on the smallest phone.
      fill={oneRow}
      compact={oneRow}
      lines={2}
    />
  );
}
