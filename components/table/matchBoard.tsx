import { useEffect, useState, type ReactNode } from "react";
import { Image, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Asset } from "expo-asset";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { framePictures } from "@/components/parts/Frame";
import { KeyFace, KEY_TRAVEL } from "@/components/parts/GoldButton";
import { Portrait, portraitPictures } from "@/components/parts/Portrait";
import { useSink } from "@/components/parts/press";
import { Room, warmInsides } from "@/components/parts/Room";
import { Slab } from "@/components/parts/Slab";
import { TableText } from "./TableText";
import { Colors, Enamel, Font, Layer, LastCard, TableLook, TeamColor, TEAM_RING, TOUCH_TARGET_MIN, type Team } from "@/lib/theme";
import type { MatchRating, PillRow, PillStandings } from "@/lib/game/scorePill";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { MATCH_STEPS, matchActions, matchFrame, matchRoom, matchRow, matchTitle } from "@/lib/timeline/matchEnding";
import { roundRowTotal } from "@/lib/timeline/roundEnding";
import { tn, useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { byTestId, restoreFocus } from "@/lib/focus";
import { positionLabel } from "@/lib/placement";
import { tableFontSize } from "@/components/cardFaceModel";
import { useVoteTallyCues } from "./useVoteTallyCues";
import { VOTED_INK, VoteCheck } from "./voteLook";
import { BOARD, type MatchBoardPlace } from "./matchBoardModel";

/** Somebody at the table as they are drawn there. */
export interface Seated {
  name: string;
  look: FigureOf;
  difficulty?: BotDifficulty;
}
/** Who each row of the standings is: one player, or a team's. */
export type RowFigures = Readonly<Record<string, readonly Seated[]>>;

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

const winsText = (t: ReturnType<typeof useTranslation>["t"], name: string) => t("matchBoard.winsName", { name });

function winnerLabel(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (!winner.name) return t("result.matchOverTitle");
  if (winner.draw) return t("result.matchDrawTitle");
  return winner.mine ? t("matchBoard.youWon") : winsText(t, winner.name);
}

/** Whether the kicker already carries the winner's name, so the name line is not drawn again. */
const foldsName = (winner: MatchWinner) => !!winner.name && !winner.draw && !winner.mine;

/** What the end of a match is drawn from, fetched while the last cards are still being played. */
export function warmMatchBoard(mode: HomeMode, window: { width: number; height: number }): void {
  // A phone's app holds its pictures.
  if (Platform.OS !== "web") return;
  warmInsides([mode], window);
  for (const picture of [...framePictures(), ...portraitPictures()]) Image.prefetch(Asset.fromModule(picture).uri).catch(() => {});
}

/** The room of the way being played, closing in front of the table as the match ends. */
export function MatchRoom({ mode, ending }: { mode: HomeMode; ending: SharedValue<number> }) {
  const closing = useAnimatedStyle(() => {
    const k = matchRoom(ending.value);
    return { opacity: k, transform: [{ scale: ROOM_FROM + (1 - ROOM_FROM) * k }] };
  });
  return (
    <Animated.View testID="match-room" pointerEvents="none" style={[styles.room, closing]}>
      <Room mode={mode} />
    </Animated.View>
  );
}

const ROOM_FROM = 1.06;

const NAME_SLOT = "\u0001";

/** "Besnik wins": the name gives way to an ellipsis, the words around it never do. */
function WinnerLine({ name, size }: { name: string; size: number }) {
  const { t } = useTranslation();
  // A run's own edge space is dropped on web; a no-break one is drawn.
  const [before, after] = winsText(t, NAME_SLOT).replace(/ /g, "\u00A0").split(NAME_SLOT);
  const text = { fontSize: size };
  return (
    <View testID="match-winner-name" style={styles.winnerLine}>
      {before ? <TableText style={[styles.name, styles.winsWord, text]}>{before}</TableText> : null}
      <TableText numberOfLines={1} style={[styles.name, styles.winnerName, text]}>{name}</TableText>
      {after ? <TableText style={[styles.name, styles.winsWord, text]}>{after}</TableText> : null}
    </View>
  );
}

function MatchRatingLines({ rating, unit: u }: { rating: MatchRating; unit: number }) {
  const { t } = useTranslation();
  const { rating: px } = BOARD;
  const small = { fontSize: tableFontSize(px.text, u), lineHeight: tableFontSize(px.text, u) * px.lead };
  return (
    <View testID="match-rating-slot" style={styles.rating}>
      {!("delta" in rating) ? (
        <TableText style={[styles.quiet, small]}>{noRatingNote(rating, t)}</TableText>
      ) : (
        <>
          <View style={[styles.ratingRow, { gap: px.between * u }]}>
            <TableText style={[styles.quiet, small]}>{t("matchBoard.ratingLabel")}</TableText>
            <TableText testID="match-rating" style={[styles.ratingLine, { fontSize: tableFontSize(px.value, u), lineHeight: tableFontSize(px.value, u) * px.lead }]}>
              {rating.delta === undefined ? null : (
                <TableText testID="match-rating-delta" style={rating.delta < 0 ? styles.ratingLoss : styles.ratingGain}>
                  {signed(rating.delta)}
                </TableText>
              )}
              {rating.rating === undefined ? null : `${rating.delta === undefined ? "" : " → "}${rating.rating}`}
            </TableText>
          </View>
          {rating.provisionalLeft ? (
            <TableText style={[styles.quiet, small]}>{tn("matchBoard.provisional", rating.provisionalLeft)}</TableText>
          ) : null}
        </>
      )}
    </View>
  );
}

/** The winner in the metal frame of the menu's cards, or everyone who shares the win, dropped in from above, with their name and points. */
function WinnerColumn({ winner, seated, unit: u, from, ending }: { winner: MatchWinner; seated: readonly Seated[]; unit: number; from: number; ending: SharedValue<number> }) {
  const shown = seated.slice(0, BOARD.frame.length);
  const w = BOARD.frame[Math.max(0, shown.length - 1)] * u;
  const across = shown.length * w + Math.max(0, shown.length - 1) * BOARD.framesApart * u;
  const drop = useAnimatedStyle(() => {
    const k = matchFrame(ending.value);
    return { transform: [{ translateY: (k - 1) * from }, { rotate: `${(1 - k) * DROP_TILT}deg` }] };
  });
  const named = useAnimatedStyle(() => ({ opacity: matchTitle(ending.value) }));
  const { name: px, plate } = BOARD;
  const size = tableFontSize(px.text, u);
  const points = tableFontSize(px.total, u);
  return (
    <View testID="match-winner" style={[styles.column, { width: BOARD.column * u }]}>
      <Animated.View style={[styles.frames, { width: across, gap: BOARD.framesApart * u, height: BOARD.frame[0] * BOARD.frameTall * u }, drop]}>
        {shown.map((who, at) => (
          <Portrait key={at} name={who.name} look={who.look} difficulty={who.difficulty} w={w} />
        ))}
      </Animated.View>
      <Animated.View style={[styles.column, { width: BOARD.column * u, marginTop: plate.below * u }, named]}>
        {(winner.name || winner.rating) && (
        <Slab k={u} corner={plate.radius} style={{ alignItems: "center", paddingVertical: plate.padY * u, paddingHorizontal: plate.padX * u }}>
        {winner.name ? (
          <View style={[styles.nameRow, { height: px.h * u, gap: px.chipPadX * u }]}>
            {foldsName(winner) ? (
              <WinnerLine name={winner.name} size={size} />
            ) : (
              <TableText testID="match-winner-name" numberOfLines={1} style={[styles.name, styles.winnerName, { fontSize: size }]}>{winner.name}</TableText>
            )}
            {winner.total === undefined ? null : (
              <View style={[styles.points, { paddingHorizontal: px.chipPadX * u, borderRadius: px.chipRadius * u }]}>
                <TableText testID="match-total" style={[styles.pointsText, { fontSize: points }]}>{winner.total}</TableText>
              </View>
            )}
          </View>
        ) : null}
        {winner.rating ? <MatchRatingLines rating={winner.rating} unit={u} /> : null}
        </Slab>
        )}
      </Animated.View>
    </View>
  );
}

const DROP_TILT = -7;

/** What the board is headed: the win, or the viewer's own place before anybody else's. */
export function matchTitleText(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (winner.mine) return t("matchBoard.youWon");
  if (winner.draw) return t("result.matchDrawTitle");
  if (!winner.finish) return t("result.matchOverTitle");
  const place = t("scorePill.place", { position: positionLabel(winner.finish.place, t) });
  return place.charAt(0).toLocaleUpperCase() + place.slice(1);
}

function StandingRow({ row, name, seated, at, unit: u, ending, team }: { row: PillRow; name: string; seated: readonly Seated[]; at: number; unit: number; ending: SharedValue<number>; team: Team | null }) {
  const { list: px } = BOARD;
  const [total, setTotal] = useState(row.before);
  useAnimatedReaction(
    () => roundRowTotal(Math.max(0, ending.value), row, MATCH_STEPS),
    (now, was) => {
      if (now !== was) scheduleOnRN(setTotal, now);
    }
  );
  const dealt = useAnimatedStyle(() => {
    const k = matchRow(ending.value, at);
    return { opacity: Math.min(1, k * 2), transform: [{ translateX: (1 - k) * DEALT_FROM * u }] };
  });
  const ink = row.mine ? styles.mineInk : styles.ink;
  const text = { fontSize: tableFontSize(px.text, u) };
  const face = px.figure * u;
  return (
    <Animated.View testID="match-row" style={[styles.row, { height: px.row * u, paddingHorizontal: px.padX * u, gap: px.between * u }, dealt]}>
      {row.mine && <LinearGradient colors={[Enamel.ivory.lit, Enamel.ivory.foot]} style={[StyleSheet.absoluteFill, { borderRadius: px.rowRadius * u }]} />}
      <TableText style={[styles.place, ink, { width: px.place * u }, text]}>{row.place}</TableText>
      <View style={[styles.faces, { gap: (px.between / 2) * u }]}>
        {seated.map((who, i) => (
          <Figure key={i} name={who.name} look={who.look} size={face} style={{ marginTop: (face * FIGURE_OVER_MEDAL) / 2 }}>
            {team && <View style={[StyleSheet.absoluteFill, { borderRadius: face / 2, borderWidth: TEAM_RING * u, borderColor: TeamColor[team] }]} />}
          </Figure>
        ))}
      </View>
      <TableText numberOfLines={1} style={[styles.who, ink, text]}>{name}</TableText>
      <TableText testID={at === 0 ? "match-first-total" : undefined} style={[styles.sum, ink, { fontSize: tableFontSize(px.total, u) }]}>{total}</TableText>
    </Animated.View>
  );
}

const DEALT_FROM = 22;

/**
 * The end of a match, standing in its room in the table's place: who won in the metal frame, the viewer's own
 * outcome over the last standings, and the two ways on.
 */
export function MatchBoard({
  place: { box, unit: u },
  winner,
  winnerKeys,
  standings,
  figures,
  actions,
  race,
  nameOf,
  spoken,
  ending,
}: {
  place: MatchBoardPlace;
  winner: MatchWinner;
  winnerKeys: readonly string[];
  standings: PillStandings;
  figures: RowFigures;
  actions: MatchBoardActions;
  /** What the match was played to. */
  race: string;
  nameOf: (row: PillRow) => string;
  /** The standings read out, after who won. */
  spoken: string;
  ending: SharedValue<number>;
}) {
  const { t } = useTranslation();
  const [live, setLive] = useState(false);
  useAnimatedReaction(
    () => matchActions(ending.value) >= 1,
    (now, was) => {
      if (now !== was) scheduleOnRN(setLive, now);
    }
  );
  const titled = useAnimatedStyle(() => {
    const k = matchTitle(ending.value);
    return { opacity: k, transform: [{ scale: TITLE_FROM + (1 - TITLE_FROM) * k }] };
  });
  const listed = useAnimatedStyle(() => ({ opacity: Math.min(1, matchRow(ending.value, 0) * 2) }));
  const keyed = useAnimatedStyle(() => {
    const k = matchActions(ending.value);
    return { opacity: k, transform: [{ translateY: (1 - k) * KEYS_FROM * u }] };
  });
  const { title, sub, list, keys } = BOARD;
  const winners = winnerKeys.flatMap((key) => figures[key] ?? []);
  return (
    <View testID="match-board" pointerEvents="box-none" style={[styles.board, { left: box.x, top: box.y, width: box.w, height: box.h, gap: BOARD.apart * u }]}>
      <View {...a11yGroup([matchWinnerSpoken(winner, t), spoken].join(" "))} testID="match-said" pointerEvents="none" style={StyleSheet.absoluteFill} />
      {winners.length > 0 && (
        <View {...a11yHidden()} pointerEvents="none">
          <WinnerColumn winner={winner} seated={winners} unit={u} from={box.y + box.h} ending={ending} />
        </View>
      )}
      <View pointerEvents="box-none" style={{ width: BOARD.right * u }}>
        <View {...a11yHidden()} pointerEvents="none">
          <Animated.View style={[styles.heading, titled]}>
            <TableText testID="match-title" numberOfLines={1} style={[styles.title, { height: title.h * u, lineHeight: title.h * u, fontSize: title.text * u }]}>{matchTitleText(winner, t)}</TableText>
            <TableText numberOfLines={1} style={[styles.sub, { height: sub.h * u, lineHeight: sub.h * u, marginBottom: sub.under * u, fontSize: tableFontSize(sub.text, u) }]}>
              {winner.finish ? t("reactionLayer.phrase.goodGame") : race}
            </TableText>
          </Animated.View>
          <Animated.View style={listed}>
            <Slab k={u} style={{ padding: list.pad * u }}>
            {standings.rows.map((row, at) => (
              <StandingRow key={row.key} row={row} name={nameOf(row)} seated={figures[row.key] ?? []} at={at} unit={u} ending={ending} team={standings.teams ? (row.key as Team) : null} />
            ))}
            </Slab>
          </Animated.View>
        </View>
        <Animated.View style={[{ marginTop: keys.over * u }, keyed]} pointerEvents="box-none">
          <MatchBoardButtons actions={actions} unit={u} live={live} />
        </Animated.View>
      </View>
    </View>
  );
}

const TITLE_FROM = 0.85;
const KEYS_FROM = 14;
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
    <View style={[styles.actions, { gap: BOARD.keys.between * u }]} pointerEvents={live ? "box-none" : "none"}>
      <BoardButton testID={HOME} label={t("result.home")} onPress={actions.onHome} unit={u} live={live} style={styles.second} />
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
          style={styles.first}
        />
      ) : (
        <TableText style={[styles.stops, styles.first, { fontSize: tableFontSize(BOARD.stops, u) }]}>{t("result.tableStops")}</TableText>
      )}
    </View>
  );
}

/** How far a slab goes down under the finger. */
const SLAB_TRAVEL = 2;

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
  style,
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
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const { keys: px } = BOARD;
  const hint = useA11yHint(voted ? t("matchBoard.withdrawVoteA11yHint") : undefined);
  const h = px.h * u;
  const slop = Math.max(0, (TOUCH_TARGET_MIN - h) / 2);
  const off = disabled || !live;
  const gold = primary && !voted;
  const { sunk, sink } = useSink((gold ? KEY_TRAVEL : SLAB_TRAVEL) * u);
  const words = (
    <View {...a11yHidden()} style={[styles.words, { paddingHorizontal: px.padX * u, gap: voted ? px.mark * u : 0 }]}>
      {voted && <VoteCheck testID="board-vote-check" scale={u} {...a11yHidden()} />}
      <TableText testID="board-key-label" numberOfLines={1} style={[styles.keyText, gold ? styles.goldInk : voted ? styles.votedInk : styles.ink, { fontSize: tableFontSize(px.text, u) }]}>
        {label}
      </TableText>
    </View>
  );
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onPressIn={off ? undefined : sink.onPressIn}
      onPressOut={sink.onPressOut}
      disabled={off}
      accessibilityLabel={a11yLabel ?? label}
      {...a11yState({ role: "button", disabled: off, selected: voted })}
      {...hint.props}
      style={[{ height: h + 2 * slop, marginVertical: -slop, justifyContent: "center" }, style]}
    >
      {gold ? (
        <KeyFace tone="gold" k={u} sunk={sunk} testID="board-key-face" style={{ height: h }}>
          {words}
        </KeyFace>
      ) : (
        <SlabFace unit={u} height={h} sunk={sunk}>{words}</SlabFace>
      )}
      {hint.node}
    </Pressable>
  );
}

function SlabFace({ unit: u, height, sunk, children }: { unit: number; height: number; sunk: ReturnType<typeof useSink>["sunk"]; children: ReactNode }) {
  return (
    <Animated.View testID="board-key-face" style={[{ height }, sunk]}>
      <Slab k={u} style={styles.slab}>{children}</Slab>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  room: { ...StyleSheet.absoluteFill, zIndex: Layer.matchPieces },
  board: { position: "absolute", flexDirection: "row", justifyContent: "center" },
  column: { alignItems: "center" },
  frames: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", maxWidth: "100%" },
  winnerLine: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  winnerName: { flexShrink: 1 },
  winsWord: { flexShrink: 0 },
  name: { fontFamily: Font.tableBold, color: Colors.text },
  points: { backgroundColor: TableLook.ivory },
  pointsText: { fontFamily: Font.tableBold, color: TableLook.onIvory, fontVariant: ["tabular-nums"] },
  rating: { alignItems: "center", alignSelf: "stretch" },
  ratingRow: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  ratingLine: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  ratingGain: { color: Colors.accentText },
  ratingLoss: { color: LastCard.ink },
  heading: { transformOrigin: "left center" },
  title: { fontFamily: Font.display, color: Colors.text },
  quiet: { fontFamily: Font.tableSmall, color: Colors.text, textAlign: "center" },
  sub: { fontFamily: Font.tableBold, color: Colors.text },
  stops: { fontFamily: Font.tableSmall, color: Colors.text, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  faces: { flexDirection: "row" },
  place: { fontFamily: Font.tableBold, textAlign: "center", fontVariant: ["tabular-nums"] },
  who: { flex: 1, fontFamily: Font.tableBold },
  sum: { fontFamily: Font.tableBold, textAlign: "right", fontVariant: ["tabular-nums"] },
  ink: { color: Enamel.slab.ink },
  mineInk: { color: Enamel.ivory.ink },
  actions: { flexDirection: "row", alignItems: "center" },
  second: { flexGrow: 1 },
  first: { flexGrow: 2 },
  slab: { flex: 1, justifyContent: "center" },
  words: { flex: 1, alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  keyText: { fontFamily: Font.title },
  goldInk: { color: Enamel.gold.ink },
  votedInk: { color: VOTED_INK },
});
