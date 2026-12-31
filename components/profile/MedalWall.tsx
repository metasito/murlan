import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Page } from "@/components/pageFrame";
import { widthAbreast } from "@/components/abreast";
import { PictureChoice } from "@/components/parts/PictureChoice";
import { GoalMedal } from "@/components/profile/GoalMedal";
import { nameStep } from "@/components/nameFit";
import { useTextRoom } from "@/components/textRoom";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { relativeTime } from "@/lib/relativeTime";
import { Colors, Font, FontSize, Menu, Spacing, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import type { AchievementStatusDto } from "@/shared/http";

const LINE_H = 17;
const NAME_H = 20;
const HEAD_H = { lying: 26, upright: 44 };
/** The one chosen: its name, and how it is won beside that, or upright under it. */
const CHOSEN_H = { lying: 26, upright: 60 };
const COLUMNS = { lying: 5, upright: 2 };
const ROWS_OF_SMALL = 5;
const GAP = { column: Spacing.cosy, row: Spacing.sm };
/** The narrowest that a medal's words stand under it in, and the least the medal itself is then. */
const WORDS_W = 132;
const MEDAL = { least: 44, most: 104, ofCell: 0.6, small: 96 };

interface Said {
  id: string;
  won: boolean;
  name: string;
  how: string;
  when: string;
}

/** What is chosen as the page opens: the first still to win, or with none of those the latest won. */
const firstShown = (all: AchievementStatusDto[]) =>
  (all.find((a) => !a.unlocked) ?? [...all].sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""))[0]).id;

/** All the medals there are at once, the won ones in gold, each with its name and how it is won; where there is no room for those under every one, over them for the one chosen. */
export function MedalWall({ page, achievements }: { page: Page; achievements: AchievementStatusDto[] }) {
  const { t, tn } = useTranslation();
  const text = useTextRoom();
  const [chosen, setChosen] = useState(() => firstShown(achievements));
  const { lying, across, h } = page;
  const way = lying ? "lying" : "upright";
  const count = achievements.length;
  const cellOf = (columns: number, over: number) => {
    const rows = Math.ceil(count / columns);
    return { w: widthAbreast(across, columns, GAP.column), h: (h - over - (rows - 1) * GAP.row) / rows };
  };
  const head = HEAD_H[way] * text + Spacing.sm;
  const large = cellOf(COLUMNS[way], head);
  const wordsH = (NAME_H + 2 * LINE_H) * text + Spacing.xs;
  const told = large.w >= WORDS_W * text && large.h >= MEDAL.least + wordsH;
  const small = cellOf(ROWS_OF_SMALL, head + CHOSEN_H[way] * text + Spacing.sm);
  const size = told ? Math.min(MEDAL.most, large.w * MEDAL.ofCell, large.h - wordsH) : Math.max(MEDAL.least, Math.min(MEDAL.small, small.w, small.h));
  const dateLines = told ? Math.min(2, Math.floor((large.h - size - wordsH) / (LINE_H * text))) : 0;
  const all: Said[] = achievements.map(({ id, unlocked, unlockedAt, nameKey, descKey }) => ({
    id,
    won: unlocked,
    name: t(nameKey as TranslationKey),
    how: t(descKey as TranslationKey),
    when: unlocked ? t("profile.achievementUnlockedOn", { time: relativeTime(unlockedAt, t, tn) }) : t("profile.achievementLockedLabel"),
  }));
  // One size for all of them, so that none reads as worth less.
  const nameSize = Math.min(...all.map(({ name }) => nameStep(name, large.w / text, FontSize.md, FontSize.sm)));
  const won = all.filter((medal) => medal.won).length;
  const shown = all.find(({ id }) => id === chosen) ?? all[0];
  const aloud = ({ name, how, when }: Said) => `${name}. ${how}. ${when}`;
  return (
    <View style={[styles.page, { minHeight: h }]}>
      <View style={[styles.head, { minHeight: HEAD_H[way] * text }]}>
        <Text style={styles.line}>{t("profile.medalsLine", { count })}</Text>
        <Text numberOfLines={1} style={styles.count} accessibilityLabel={t("profile.medalsWonA11yLabel", { n: won, count })} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{t("profile.medalsWon", { n: won, count })}</Text>
      </View>
      {!told && (
        <View testID="medal-shown" style={[styles.shown, lying && styles.shownWide, { minHeight: CHOSEN_H[way] * text }]} {...a11yHidden()}>
          <Text style={styles.name}>{shown.name}</Text>
          <Text style={[styles.how, lying && styles.rest]}>{shown.how}</Text>
          {shown.won && <Text style={styles.how}>{shown.when}</Text>}
        </View>
      )}
      <View testID="profile-achievements" style={styles.wall} {...(!told && { accessibilityRole: "radiogroup", accessibilityLabel: t("profile.achievementsTitle") })}>
        {all.map((medal) =>
          told ? (
            <View key={medal.id} style={[styles.cell, { width: large.w, minHeight: large.h }]} {...a11yGroup(aloud(medal))}>
              <GoalMedal id={medal.id} won={medal.won} size={size} />
              <View style={styles.words} {...a11yHidden()}>
                <Text numberOfLines={1} style={[styles.name, { fontSize: nameSize }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{medal.name}</Text>
                <Text numberOfLines={2} style={styles.how} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{medal.how}</Text>
                {dateLines > 0 && medal.won && <Text numberOfLines={dateLines} style={styles.how} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{medal.when}</Text>}
              </View>
            </View>
          ) : (
            <PictureChoice key={medal.id} label={aloud(medal)} selected={medal.id === shown.id} onPress={() => setChosen(medal.id)} style={[styles.cell, { width: small.w, height: Math.max(size, lying ? small.h : 0) }]}>
              <GoalMedal id={medal.id} won={medal.won} size={size} chosen={medal.id === shown.id} />
            </PictureChoice>
          )
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.sm, justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.wide },
  line: { ...Type.body, fontSize: FontSize.md, lineHeight: 20, color: Menu.words, flexShrink: 1 },
  count: { flexShrink: 0, fontFamily: Font.title, fontSize: FontSize.lg, color: Menu.words, fontVariant: ["tabular-nums"] },
  shown: { gap: Spacing.xxs },
  shownWide: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  wall: { flexDirection: "row", flexWrap: "wrap", columnGap: GAP.column, rowGap: GAP.row },
  /** Their medals at one height, however many lines each has under it. */
  cell: { alignItems: "center" },
  words: { alignItems: "center", alignSelf: "stretch", paddingTop: Spacing.xs },
  name: { fontFamily: Font.title, fontSize: FontSize.md, lineHeight: NAME_H, color: Menu.words, textAlign: "center" },
  how: { ...Type.body, lineHeight: LINE_H, color: Colors.text, textAlign: "center" },
  rest: { flex: 1, textAlign: "left" },
});
