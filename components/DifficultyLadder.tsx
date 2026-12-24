// The offline lobby and the online room's bot fill both let a host pick one
// of the same three opponents (#904) — this is that choice, in one place, so
// picking it never grows a second visual shape for the same three ids.
import React from "react";
import { StyleSheet, View } from "react-native";
import { ChoiceChips } from "@/components/ChoiceChips";
import { BOT_PERSONALITIES, BotPersonalityId, difficultyLabelKey, getBotPersonality } from "@/lib/game/botPersonalities";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { Colors, Spacing } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { a11yHidden } from "@/lib/a11y";

const BAR_HEIGHTS = [4, 7, 10] as const;
const BAR_W = 3;
const BAR_RADIUS = 1;
const LIT: Record<BotDifficulty, number> = { easy: 1, medium: 2, hard: 3 };

/** How strong a bot is, as bars lit out of three. */
export function DifficultyMarks({ difficulty, active }: { difficulty: BotDifficulty; /** Drawn on the chosen fill. */ active: boolean }) {
  return (
    <View style={styles.marks} {...a11yHidden()}>
      {BAR_HEIGHTS.map((height, i) => (
        <View
          key={height}
          style={[
            styles.bar,
            { height },
            i < LIT[difficulty]
              ? { backgroundColor: active ? Colors.chosenInk : Colors.textSecondary }
              : { backgroundColor: active ? Colors.chosenInkFaint : Colors.border },
          ]}
        />
      ))}
    </View>
  );
}

export function DifficultyLadder({
  personality,
  onChange,
  a11yName,
}: {
  personality: string | undefined;
  onChange: (id: BotPersonalityId) => void;
  /** What the segment belongs to, e.g. a seat's name — read as part of each segment's label. */
  a11yName: string;
}) {
  const { t } = useTranslation();
  return (
    <ChoiceChips
      choices={BOT_PERSONALITIES.map((p) => {
        const label = t(difficultyLabelKey(p.difficulty));
        return {
          value: p.id,
          label,
          a11yLabel: t("lobby.difficultyA11yLabel", { name: a11yName, difficulty: label }),
          icon: (active: boolean) => <DifficultyMarks difficulty={p.difficulty} active={active} />,
        };
      })}
      value={getBotPersonality(personality).id}
      onChange={onChange}
      compact
    />
  );
}

const styles = StyleSheet.create({
  marks: { flexDirection: "row", alignItems: "flex-end", gap: Spacing.xxs, height: BAR_HEIGHTS[2] },
  bar: { width: BAR_W, borderRadius: BAR_RADIUS },
});
