import { Pressable, StyleSheet, View } from "react-native";
import { A11yStatus, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { BoardButton } from "../matchBoard";
import { useVoteTallyCues } from "../useVoteTallyCues";
import { NoticeBadge, NoticeGlyph, NoticeLine, NoticeText, TableNotice } from "../TableNotice";
import { mockupPx, noticeBox, panelParts, VOTE_GLYPH, type NoticeKind } from "../noticeModel";
import { endMatchVoteWidth } from "../noticeWidth";

export type EndMatchVoteNote = { voted: boolean; votes: number; total: number; onPress: () => void };
export type RoundVoteNote = EndMatchVoteNote & { deadline?: { seconds: number; resetKey: string } };
export type LeftTableNote = { reclaiming: boolean; onReclaim: () => void; onLeave: () => void };

/** The viewer's own seat went to a bot at the vote deadline: why, and the two ways on from there. */
export function LeftTable({
  scale,
  live,
  reclaiming,
  onReclaim,
  onLeave,
}: LeftTableNote & { scale: number; live: boolean }) {
  const { t } = useTranslation();
  const part = panelParts(scale);
  const u = mockupPx(1, scale);
  const title = t("onlineGame.leftTableTitle");
  const body = t("onlineGame.leftTableBody");
  return (
    <View style={[styles.leftTable, { gap: part.rowGap }]}>
      <A11yStatus label={`${title}. ${body}`} role="alert" live="assertive" />
      <View {...a11yHidden()}>
        <TableNotice kind="leftTable" tone="neutral" scale={scale}>
          <View style={{ gap: part.subGap }}>
            <NoticeLine line="main">{title}</NoticeLine>
            <NoticeLine line="sub">{body}</NoticeLine>
          </View>
        </TableNotice>
      </View>
      <View style={[styles.actions, { gap: part.rowGap }]}>
        <BoardButton
          testID="btn-left-table-leave"
          label={t("onlineGame.leftTableLeave")}
          onPress={onLeave}
          unit={u}
          live={live}
        />
        <BoardButton
          primary
          testID="btn-left-table-reclaim"
          label={t("onlineGame.leftTableReclaim")}
          onPress={onReclaim}
          disabled={reclaiming}
          unit={u}
          live={live}
        />
      </View>
    </View>
  );
}

/**
 * The pill's own box grown to the floor, its footprint unchanged: react-native-web ignores `hitSlop` on a Pressable.
 * `minHeight` holds the floor where the drawn pill comes out a fraction under its modelled height.
 */
function reach(kind: NoticeKind, scale: number) {
  const slop = Math.max(0, (TOUCH_TARGET_MIN - (noticeBox(kind, scale).height ?? 0)) / 2);
  return { paddingVertical: slop, marginVertical: -slop, minHeight: TOUCH_TARGET_MIN, justifyContent: "center" as const };
}

/** The next-hand vote at the open pill's foot: the tally as a count, lit and spent once the viewer has voted. */
export function RoundVote({ scale, voted, votes, total, onPress }: RoundVoteNote & { scale: number }) {
  const { t } = useTranslation();
  useVoteTallyCues({ votes, voted, total });
  const waiting = t("roundOverOverlay.waitingA11yLabel", { count: votes, total });
  return (
    <>
      <A11yStatus label={voted ? waiting : ""} />
      <Pressable
        style={pressDim(reach("roundVote", scale))}
        {...a11yState({ role: "button", disabled: voted })}
        accessibilityLabel={voted ? waiting : t("roundOverOverlay.nextRoundA11yLabel")}
        disabled={voted}
        onPress={onPress}
      >
        <View {...a11yHidden()}>
          <TableNotice kind="roundVote" tone={voted ? "lit" : "neutral"} scale={scale}>
            <NoticeGlyph name={voted ? "checkmark-circle" : "play-forward-outline"} step={VOTE_GLYPH} />
            <NoticeText>{voted ? t("roundOverOverlay.nextRoundWaiting", { count: votes, total }) : t("result.nextRound")}</NoticeText>
            {!voted && <NoticeBadge>{`${votes}/${total}`}</NoticeBadge>}
          </TableNotice>
        </View>
      </Pressable>
    </>
  );
}

/** G2's vote: the button's words, the tally as a count, lit once the viewer has voted. Its flag gives way to its words in a narrow `room`, and its touch runs on under its plate, clear of the score above. */
export function EndMatchVote({ scale, voted, votes, total, onPress, room }: EndMatchVoteNote & { scale: number; room?: number }) {
  const { t, locale } = useTranslation();
  const flagged = room === undefined || endMatchVoteWidth(locale, scale) <= room;
  const hint = useA11yHint(t("game.endMatchVoteHint"));
  const tally = votes === 0 ? "" : t(voted ? "game.endMatchVoteTallyVoted" : "game.endMatchVoteTally", { votes, total });
  return (
    <>
      <A11yStatus label={tally} />
      <Pressable
        style={pressDim(styles.endMatchVote)}
        {...a11yState({ role: "button", selected: voted })}
        accessibilityLabel={voted ? t("game.endMatchWithdrawButton") : t("game.endMatchVoteButton")}
        {...hint.props}
        onPress={onPress}
      >
        <View {...a11yHidden()}>
          <TableNotice kind="endMatchVote" tone={voted ? "lit" : "neutral"} scale={scale} room={room}>
            {flagged && <NoticeGlyph name={voted ? "flag" : "flag-outline"} step={VOTE_GLYPH} />}
            <NoticeText>{t("game.endMatchVoteShort")}</NoticeText>
            {votes > 0 && <NoticeBadge>{`${votes}/${total}`}</NoticeBadge>}
          </TableNotice>
        </View>
        {hint.node}
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  leftTable: { alignItems: "flex-end" },
  actions: { flexDirection: "row", alignItems: "center" },
  endMatchVote: { minHeight: TOUCH_TARGET_MIN, alignItems: "flex-start" },
});
