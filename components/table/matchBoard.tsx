import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { TableText } from "./TableText";
import { Colors, Font, FontSize, IconSize, PressedFace, Radius, Shadow, TableLook, TopEdgeLight, TOUCH_TARGET_MIN, Tracking, withAlpha } from "@/lib/theme";
import type { MatchRating } from "@/lib/game/scorePill";
import { tn, useTranslation } from "@/lib/i18n";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { byTestId, restoreFocus } from "@/lib/focus";
import { positionLabel } from "@/lib/placement";
import { tableFontSize } from "@/components/cardFaceModel";
import { useVoteTallyCues } from "./useVoteTallyCues";
import { VOTED_INK, VoteCheck } from "./voteLook";
import { BOARD_PX } from "./scorePillModel";

// The end-of-match board's own content, inside the score pill's board state: the mockup's
// `.bx` winner box and `.bt` actions (#1267).

export interface MatchWinner {
  /** The winner, or every tied name on a draw. */
  name: string;
  mine: boolean;
  draw: boolean;
  /** The sole winner's total, the only score the box carries; the race is the header's. */
  total?: number;
  /** Online only: what the match did to the viewer's rating, or why it did nothing. */
  rating?: MatchRating;
  finish?: { place: number; of: number };
}

export type { MatchRating };

export interface MatchBoardActions {
  onHome: () => void;
  /** New match; null where the table stops. Online it is the rematch vote, with its tally. */
  again: { onPress: () => void; testID: string; tally?: { votes: number; total: number; voted: boolean } } | null;
}

const PX = {
  box: BOARD_PX.box,
  ring: BOARD_PX.ring,
  ringBorder: 1.5,
  between: BOARD_PX.between,
  labelTracking: FontSize.xs * Tracking.caps,
  nameTracking: Tracking.title,
  nameGlow: 14,
  nameAround: 6,
  btnH: BOARD_PX.btnH,
  btnPadH: BOARD_PX.btnPadH,
  btnBorder: BOARD_PX.btnBorder,
  btnGap: BOARD_PX.btnGap,
  voteMarkGap: BOARD_PX.voteMarkGap,
  actionsW: BOARD_PX.actionsW,
  rating: BOARD_PX.ratingSlot,
  ratingAround: BOARD_PX.ratingAround,
  ratingGap: BOARD_PX.ratingGap,
};

export function matchWinnerSpoken(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  return [winnerLabel(winner, t), foldsName(winner) ? "" : winner.name, winner.total ?? "", finishLine(winner, t), ...ratingSpoken(winner.rating, t)].filter(Boolean).join(". ");
}

function finishLine({ finish }: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (!finish) return "";
  return t("matchBoard.finished", { position: positionLabel(finish.place, t), total: finish.of });
}

const signed = (delta: number) => (delta < 0 ? `−${-delta}` : `+${delta}`);

const noRatingNote = (rating: Exclude<MatchRating, { delta: number | undefined }>, t: ReturnType<typeof useTranslation>["t"]): string =>
  "notRecorded" in rating ? t("room.botsUnrecordedNote") : t("matchBoard.notRanked");

function ratingSpoken(rating: MatchRating | undefined, t: ReturnType<typeof useTranslation>["t"]): string[] {
  if (!rating) return [];
  if (!("delta" in rating)) return [noRatingNote(rating, t)];
  return [
    t("matchBoard.ratingLabel"),
    rating.delta === undefined
      ? `${rating.rating ?? ""}`
      : rating.rating === undefined
        ? signed(rating.delta)
        : t("matchBoard.ratingSpoken", { delta: signed(rating.delta), rating: rating.rating }),
    rating.provisionalLeft ? tn("matchBoard.provisional", rating.provisionalLeft) : "",
  ];
}

function MatchRatingSlot({ rating, unit: u }: { rating: MatchRating; unit: number }) {
  const { t } = useTranslation();
  const small = { fontSize: tableFontSize(FontSize.xs, u), letterSpacing: PX.labelTracking * u };
  return (
    <View
      testID="match-rating-slot"
      style={[
        styles.rating,
        { width: PX.rating * u, gap: PX.ratingGap * u, marginTop: (PX.ratingAround - PX.between) * u, paddingTop: PX.ratingAround * u },
      ]}
    >
      {!("delta" in rating) ? (
        <TableText style={[styles.label, small]}>{noRatingNote(rating, t)}</TableText>
      ) : (
        <>
          <TableText style={[styles.label, small]}>{t("matchBoard.ratingLabel")}</TableText>
          <TableText testID="match-rating" style={[styles.ratingLine, { fontSize: tableFontSize(FontSize.md, u) }]}>
            {rating.delta === undefined ? null : (
              <TableText testID="match-rating-delta" style={rating.delta < 0 ? styles.ratingLoss : styles.ratingGain}>
                {signed(rating.delta)}
              </TableText>
            )}
            {rating.rating === undefined ? null : `${rating.delta === undefined ? "" : " → "}${rating.rating}`}
          </TableText>
          {rating.provisionalLeft ? (
            <TableText style={[styles.label, small]}>{tn("matchBoard.provisional", rating.provisionalLeft)}</TableText>
          ) : null}
        </>
      )}
    </View>
  );
}

const winsText = (t: ReturnType<typeof useTranslation>["t"], name: string) => t("matchBoard.winsName", { name });

function winnerLabel(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (!winner.name) return t("result.matchOverTitle");
  if (winner.draw) return t("result.matchDrawTitle");
  return winner.mine ? t("matchBoard.youWon") : winsText(t, winner.name);
}

/** Whether the kicker already carries the winner's name, so the name line is not drawn again. */
const foldsName = (winner: MatchWinner) => !!winner.name && !winner.draw && !winner.mine;

const NAME_SLOT = "\u0001";

/** "Besnik wins": the name gives way to an ellipsis, the words around it never do. */
function WinnerLine({ name, unit: u }: { name: string; unit: number }) {
  const { t } = useTranslation();
  // A run's own edge space is dropped on web; a no-break one is drawn.
  const [before, after] = winsText(t, NAME_SLOT).replace(/ /g, "\u00A0").split(NAME_SLOT);
  const text = { fontSize: tableFontSize(FontSize.lg, u), letterSpacing: PX.nameTracking * u };
  return (
    <View testID="match-winner-name" style={[styles.winnerLine, { paddingHorizontal: PX.nameAround * u }]}>
      {before ? <TableText style={[styles.name, styles.winsWord, text]}>{before}</TableText> : null}
      <TableText numberOfLines={1} style={[styles.name, styles.winnerName, text]}>{name}</TableText>
      {after ? <TableText style={[styles.name, styles.winsWord, text]}>{after}</TableText> : null}
    </View>
  );
}

export function MatchWinnerBox({ winner, unit: u, height }: { winner: MatchWinner; unit: number; height: number }) {
  const { t } = useTranslation();
  const label = tableFontSize(FontSize.xs, u);
  return (
    <View {...a11yHidden()} testID="match-winner" style={[styles.box, { width: PX.box * u, height, gap: PX.between * u }]}>
      <View
        style={[
          styles.ring,
          {
            width: PX.ring * u,
            height: PX.ring * u,
            borderRadius: (PX.ring * u) / 2,
            borderWidth: PX.ringBorder * u,
          },
        ]}
      >
        <Ionicons name="trophy-outline" size={IconSize.m * u} color={Colors.accentText} {...a11yHidden()} />
      </View>
      {foldsName(winner) ? (
        <WinnerLine name={winner.name} unit={u} />
      ) : (
        <TableText style={[styles.label, { fontSize: label, letterSpacing: PX.labelTracking * u }]}>{winnerLabel(winner, t)}</TableText>
      )}
      {winner.name && !foldsName(winner) ? (
        <TableText
          testID="match-winner-name"
          numberOfLines={1}
          style={[
            styles.name,
            winner.mine && [styles.nameMine, { textShadowRadius: PX.nameGlow * u }],
            { fontSize: tableFontSize(FontSize.xl, u), letterSpacing: PX.nameTracking * u },
          ]}
        >
          {winner.name}
        </TableText>
      ) : null}
      {winner.total === undefined ? null : (
        <TableText testID="match-total" style={[styles.label, { fontSize: label, letterSpacing: PX.labelTracking * u }]}>
          {winner.total}
        </TableText>
      )}
      {winner.finish ? (
        <TableText testID="match-finish" style={[styles.label, styles.finish, { fontSize: label, letterSpacing: PX.labelTracking * u }]}>
          {finishLine(winner, t)}
        </TableText>
      ) : null}
      {winner.rating ? <MatchRatingSlot rating={winner.rating} unit={u} /> : null}
    </View>
  );
}

/** The lit key's moulding: the light on its upper edge and the side under its face. */
const LIP = 1.5;
const SIDE = 4;
export const KEY_LABEL_FS = 15;
const HOME = "btn-home";

export function MatchBoardButtons({ actions, unit: u, live }: { actions: MatchBoardActions; unit: number; live: boolean }) {
  const { t } = useTranslation();
  const tally = actions.again?.tally;
  useVoteTallyCues(tally);
  const first = actions.again?.testID ?? HOME;
  useEffect(() => {
    if (live) restoreFocus([byTestId(first), byTestId(HOME)]);
  }, [live, first]);
  const waiting = tally?.voted
    ? t("roundOverOverlay.nextRoundWaiting", { count: tally.votes, total: tally.total })
    : null;
  return (
    <View style={[styles.actions, { width: PX.actionsW * u, gap: PX.btnGap * u }]} pointerEvents={live ? "box-none" : "none"}>
      <BoardButton testID={HOME} label={t("result.home")} onPress={actions.onHome} unit={u} live={live} />
      {actions.again ? (
        <BoardButton
          primary
          testID={actions.again.testID}
          label={waiting ?? t("result.newMatch")}
          a11yLabel={
            tally?.voted
              ? t("roundOverOverlay.waitingA11yLabel", { count: tally.votes, total: tally.total })
              : t("roundOverOverlay.newMatchA11yLabel")
          }
          voted={tally?.voted}
          onPress={actions.again.onPress}
          unit={u}
          live={live}
        />
      ) : (
        <TableText style={[styles.label, { fontSize: tableFontSize(FontSize.xs, u), letterSpacing: PX.labelTracking * u }]}>
          {t("result.tableStops")}
        </TableText>
      )}
    </View>
  );
}

export function BoardButton({
  label,
  a11yLabel,
  testID,
  onPress,
  primary = false,
  voted = false,
  disabled = false,
  live,
  unit: u,
}: {
  label: string;
  a11yLabel?: string;
  testID: string;
  onPress: () => void;
  primary?: boolean;
  /** The viewer's vote is in: the key reads as cast, not as the call to action, and a tap withdraws it. */
  voted?: boolean;
  disabled?: boolean;
  live: boolean;
  unit: number;
}) {
  const { t } = useTranslation();
  const hint = useA11yHint(voted ? t("matchBoard.withdrawVoteA11yHint") : undefined);
  const h = PX.btnH * u;
  const slop = Math.max(0, (TOUCH_TARGET_MIN - h) / 2);
  const [down, setDown] = useState(false);
  const pressed = down && live && !disabled;
  const lit = primary && !voted;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      disabled={disabled || !live}
      accessibilityLabel={a11yLabel ?? label}
      {...a11yState({ role: "button", disabled: disabled || !live, selected: voted })}
      {...hint.props}
      style={{ height: h + 2 * slop, marginVertical: -slop, justifyContent: "center" }}
    >
      <View style={[styles.btnSeat, { borderRadius: Radius.key * u }]}>
        <View
          testID="board-key-face"
          style={[
            styles.btn,
            lit ? [styles.btnPrimary, { boxShadow: `inset 0px ${LIP * u}px 0px ${TableLook.keyLip}, inset 0px ${-SIDE * u}px 0px ${TableLook.goldSide}`, paddingBottom: SIDE * u }] : { borderWidth: PX.btnBorder },
            voted && styles.btnVoted,
            pressed && (lit ? PressedFace.primary : PressedFace.secondary),
            { height: h, borderRadius: Radius.key * u, paddingHorizontal: PX.btnPadH * u, gap: voted ? PX.voteMarkGap * u : 0 },
          ]}
        >
          {!lit && <View pointerEvents="none" style={TopEdgeLight} />}
          {voted && (
            <VoteCheck testID="board-vote-check" scale={u} {...a11yHidden()} />
          )}
          <TableText
            {...a11yHidden()}
            testID="board-key-label"
            numberOfLines={1}
            style={[
              styles.btnText,
              primary && !voted && styles.btnTextPrimary,
              voted && styles.btnTextVoted,
              { fontSize: tableFontSize(KEY_LABEL_FS, u) },
            ]}
          >
            {label}
          </TableText>
        </View>
      </View>
      {hint.node}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    position: "absolute",
    left: 0,
    top: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.fillStrong,
  },
  ring: { alignItems: "center", justifyContent: "center", borderColor: Colors.edgeStrong, backgroundColor: Colors.fillStrong },
  label: { fontFamily: Font.tableSmall, color: Colors.textMuted, textAlign: "center" },
  winnerLine: { flexDirection: "row", alignItems: "center", justifyContent: "center", maxWidth: "100%" },
  winnerName: { flexShrink: 1 },
  winsWord: { flexShrink: 0 },
  name: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center" },
  nameMine: { color: Colors.accentText, textShadowColor: withAlpha(Colors.accentText, 0.5) },
  rating: { alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.edgeSoft },
  ratingLine: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  ratingGain: { color: Colors.accentText },
  ratingLoss: { color: Colors.copper },
  finish: { color: Colors.text },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  btnSeat: { ...Shadow.dark },
  btn: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderColor: Colors.edge,
    backgroundColor: TableLook.off.face,
  },
  btnPrimary: { backgroundColor: Colors.action },
  btnVoted: { flexDirection: "row" },
  btnTextVoted: { color: VOTED_INK },
  btnText: { fontFamily: Font.title, color: Colors.controlInk },
  btnTextPrimary: { color: Colors.actionInk },
});
