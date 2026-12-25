import React, { useState } from "react";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { Track } from "@/components/parts/Track";
import { CombosView, ValuesView } from "@/components/RulesCards";
import { QuestionItem, QuestionsView, type Question } from "@/components/RulesQuestions";
import { HEADER_TABS_H, ScreenHeader } from "@/components/ScreenHeader";
import { useTextRoom } from "@/components/textRoom";
import { hasFinePointer } from "@/lib/accessibility";
import { dealCards, targetsFor } from "@/lib/game/gameEngine";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const FAQ_COUNT = 19;

/** What the heads-up deal leaves face down, from the deal itself rather than a
 *  number in the copy that a change to `HEADS_UP_HAND` would leave behind. */
const HEADS_UP_UNDEALT = dealCards(2).excluded.length;

/** Every ladder the copy lists, from the engine's, keyed `match2` … `short4`. */
const LADDERS = Object.fromEntries(
  (["match", "short"] as const).flatMap((length) =>
    [2, 3, 4].map((seats) => [`${length}${seats}`, targetsFor(seats, length).join(" → ")])
  )
);

function useQuestions(): Question[] {
  const { t } = useTranslation();
  return React.useMemo(() => {
    const params = {
      undealt: HEADS_UP_UNDEALT,
      ...LADDERS,
      playOnline: t("quickmatch.title"),
      mode1v1: t("quickmatch.mode2Label"),
      modeTrio: t("quickmatch.modeTrioLabel"),
      mode4Free: t("quickmatch.mode4FreeLabel"),
      mode2v2: t("quickmatch.mode2v2Label"),
      nextRound: t("result.nextRound"),
      newMatch: t("result.newMatch"),
      ready: t("roundOverOverlay.nextRoundWaiting", { count: 2, total: 4 }),
      menu: t("result.home"),
      easy: t("bot.difficultyEasy"),
      normal: t("bot.difficultyNormal"),
      hard: t("bot.difficultyHard"),
    };
    const asked = Array.from({ length: FAQ_COUNT }, (_, i) => {
      const n = i + 1;
      return { question: t(`rules.faq.q${n}` as TranslationKey), answer: t(`rules.faq.a${n}` as TranslationKey, params), id: `faq-answer-${i}` };
    });
    return hasFinePointer() ? [...asked, { question: t("rules.keyboardTitle"), answer: t("rules.keyboardBody"), id: "rules-keyboard" }] : asked;
  }, [t]);
}

type View = "values" | "combos" | "questions";

/** How the game goes, in three views: what beats what, what can be played, and everything else as questions. */
export function RulesScreen() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("values");
  const questions = useQuestions();
  const whole = usePage();
  const page = whole.lying ? whole : { ...whole, h: whole.h - HEADER_TABS_H };
  const large = useTextRoom() > 1;
  const listed = view === "questions" && !page.lying;
  const tabs = (
    <Track
      views
      options={[
        { value: "values", label: t("rules.viewValues") },
        { value: "combos", label: t("rules.viewCombos") },
        { value: "questions", label: t("rules.viewQuestions") },
      ]}
      value={view}
      onChange={setView}
      a11yLabel={t("rules.headerTitle")}
    />
  );
  return (
    <MenuLayout key={listed ? "listed" : "open"} open={!listed} scrollable={listed || (large && view !== "questions")} header={<ScreenHeader title={t("rules.headerTitle")} tabs={tabs} />}>
      {view === "values" && <ValuesView page={page} />}
      {view === "combos" && <CombosView page={page} />}
      {view === "questions" && (page.lying ? <QuestionsView page={page} questions={questions} /> : questions.map((item) => <QuestionItem key={item.id} item={item} />))}
    </MenuLayout>
  );
}
