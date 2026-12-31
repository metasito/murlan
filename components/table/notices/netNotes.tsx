import { useEffect, useState } from "react";
import { View, type AccessibilityProps } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import type { Rect } from "@/components/tableLayout";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Enamel, FontSize, IconSize, Reading, TableLook, TOUCH_TARGET_MIN } from "@/lib/theme";
import { BoardButton } from "../matchBoard";
import { ClothSlab, LineSlab } from "../ClothSlab";
import { LOW_SLAB } from "../clothSlabModel";
import type { ConnectionNote } from "../connectionNote";

export type EndMatchVoteNote = { voted: boolean; votes: number; total: number; onPress: () => void };
export type RoundVoteNote = EndMatchVoteNote & { deadline?: { seconds: number; resetKey: string } };
export type LeftTableNote = { reclaiming: boolean; onReclaim: () => void; onLeave: () => void };

type OnCloth = { at: Rect; scale: number; veil?: AccessibilityProps };

/** The viewer's own link is down: over a table that has lost its colour, with the one way back once it has given up by itself. It stands under the pile, which is what there is to answer. */
export function LinkDown({ note, ...on }: OnCloth & { note: ConnectionNote }) {
  const { action, state, text } = note;
  const { scale } = on;
  const px = LOW_SLAB;
  const target = Math.max(TOUCH_TARGET_MIN, px.key * scale);
  return (
    <ClothSlab {...on} low testID="link-down" lead={<Ionicons name={state === "reconnecting" ? "refresh-outline" : "cloud-offline-outline"} size={tableFontSize(IconSize.l, scale)} color={TableLook.ivory} {...a11yHidden()} />} sentence={text}>
      {action && (
        <SlabKey gold testID="btn-retry" k={scale} corner={px.keyCorner} label={`${text}, ${action.label}`} onPress={action.onPress} face={px.key * scale} style={{ height: target, marginVertical: (px.key * scale - target) / 2 }}>
          <View style={{ paddingHorizontal: px.keySide * scale }}>
            <SlabText size={tableFontSize(px.keyText, scale)} color={Enamel.gold.ink}>{action.label}</SlabText>
          </View>
        </SlabKey>
      )}
    </ClothSlab>
  );
}

/** The viewer's own seat went to a bot at the vote deadline: why, and the two ways on from there. */
export function LeftTable({ reclaiming, onReclaim, onLeave, ...on }: OnCloth & LeftTableNote) {
  const { t } = useTranslation();
  return (
    <ClothSlab {...on} testID="left-table" alert sentence={t("onlineGame.leftTableTitle")} note={t("onlineGame.leftTableBody")}>
      <BoardButton testID="btn-left-table-leave" label={t("onlineGame.leftTableLeave")} onPress={onLeave} unit={on.scale} live />
      <BoardButton primary testID="btn-left-table-reclaim" label={t("onlineGame.leftTableReclaim")} onPress={onReclaim} disabled={reclaiming} unit={on.scale} live />
    </ClothSlab>
  );
}

const useVoteWords = ({ voted, votes, total }: EndMatchVoteNote) => {
  const { t } = useTranslation();
  return {
    label: t(voted ? "game.endMatchWithdrawButton" : "game.endMatchVoteButton"),
    tally: votes === 0 ? "" : t(voted ? "game.endMatchVoteTallyVoted" : "game.endMatchVoteTally", { votes, total }),
    short: t("game.endMatchVoteShort"),
    mine: t("game.endMatchVoted"),
    hint: t("game.endMatchVoteHint"),
  };
};

/** The vote to end a match somebody has left, in the table's settings. */
export function EndMatchVote({ scale: s, ...vote }: EndMatchVoteNote & { scale: number }) {
  const { label, short, hint } = useVoteWords(vote);
  const { voted, votes, total, onPress } = vote;
  return (
    <SlabKey testID="end-match-vote" k={s} label={label} hint={hint} onPress={onPress} style={{ height: physicalTouchTarget(s) }}>
      <Ionicons name={voted ? "flag" : "flag-outline"} size={tableFontSize(IconSize.m, s)} color={TableLook.gold} style={{ marginRight: 8 * s }} {...a11yHidden()} />
      <SlabText size={tableFontSize(FontSize.md, s)}>{votes > 0 ? `${short} ${votes}/${total}` : short}</SlabText>
    </SlabKey>
  );
}

/** The same vote said once in the table's place for sentences, as it is first offered and at every vote of somebody else; from then on it waits in the settings. The viewer's own vote stands there with the count until the match ends or they take it back. */
export function EndMatchCall({ at, scale, stands, ...vote }: Omit<OnCloth, "veil"> & EndMatchVoteNote & { stands: boolean }) {
  const { label, tally, short, mine } = useVoteWords(vote);
  const { voted, votes, total, onPress } = vote;
  const words = voted ? mine : short;
  return (
    <>
      <A11yStatus testID="end-match-tally" label={tally} />
      {stands && <LineSlab at={at} scale={scale} testID="end-match-call" icon={voted ? "checkmark-outline" : "flag-outline"} text={votes > 0 ? `${words} ${votes}/${total}` : words} label={label} onPress={onPress} />}
    </>
  );
}

/** Whether the call stands: `away` while something else has its place. */
export function useEndMatchCall(vote: EndMatchVoteNote | null | undefined, away: boolean): boolean {
  const voted = vote?.voted ?? false;
  const votes = vote?.votes ?? -1;
  const [said, setSaid] = useState(-1);
  if (votes < said) setSaid(votes);
  const calls = !voted && votes > said;
  useEffect(() => {
    if (!calls || away) return;
    const id = setTimeout(() => setSaid(votes), Reading.notice);
    return () => clearTimeout(id);
  }, [calls, away, votes]);
  return (voted || calls) && !away;
}
