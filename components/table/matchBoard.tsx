import { Fragment, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Gradient } from "@/components/parts/Gradient";
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { feelingAt, type Feeling } from "@/components/parts/feelingModel";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { KeyFace, KEY_TRAVEL, SIDE as KEY_SIDE } from "@/components/parts/GoldButton";
import { FRAME_TALL } from "@/components/parts/frameModel";
import { FIGURE_AT, portraitPictures } from "@/components/parts/Portrait";
import { useSink } from "@/components/parts/press";
import { insidePictures } from "@/components/parts/Room";
import { Wall } from "@/components/table/wall";
import { Slab } from "@/components/parts/Slab";
import { TableText } from "./TableText";
import type { Rect } from "@/components/tableLayout";
import { medalPictures } from "./medal";
import { PODIUM, type NameSet, type PodiumStand } from "./roundPodiumModel";
import { Stand, StandPlate, StandPoints } from "./standing";
import { Colors, Enamel, Font, IconSize, Layer, LastCard, TableLook, TOUCH_TARGET_MIN, type Team } from "@/lib/theme";
import { withAlpha } from "@/lib/tokens";
import type { MatchRating, PillRow, PillStandings } from "@/lib/game/scorePill";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { MATCH_STEPS, MATCH_TAKES, matchActions, matchCheer, matchDealt, matchFrame, matchGain, matchMedal, matchRated, matchRoom, matchRow, matchStamp, matchTakes, matchTitle } from "@/lib/timeline/matchEnding";
import { tn, useTranslation, type Locale } from "@/lib/i18n";
import { a11yGroup, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { byTestId, restoreFocus } from "@/lib/focus";
import { fetchPictures, usePicture } from "@/lib/pictures";
import { positionLabel } from "@/lib/placement";
import { tableFontSize } from "@/components/cardFaceModel";
import { stampedWord } from "@/components/impact";
import { useVoteTallyCues } from "./useVoteTallyCues";
import { VOTED_INK, VoteCheck } from "./voteLook";
import { BOARD, matchStands, titleSet, type MatchBoardPlace, type MatchGroup } from "./matchBoardModel";
import { boxStyle } from "@/components/boxStyle";
import { SEATS_MAX } from "@/shared/seats";
import { evenly } from "@/lib/evenly";

/** Somebody at the table as they are drawn there. */
export interface Seated {
  name: string;
  look: FigureOf;
  difficulty?: BotDifficulty;
  mine: boolean;
}
/** Who each row of the standings is: one player, or a team's. */
export type RowFigures = Readonly<Record<string, readonly Seated[]>>;

export interface MatchWinner {
  /** The winner, or every tied name on a draw. */
  name: string;
  mine: boolean;
  draw: boolean;
  /** The other team, which is not called by a name. */
  theirs?: boolean;
  /** The sole winner's total, the only score the box carries; the race is the header's. */
  total?: number;
  /** Online only: what the match did to the viewer's rating, or why it did nothing. */
  rating?: MatchRating;
  finish?: { place: number; of: number };
}

export type { MatchRating };

export interface MatchBoardActions {
  onHome: () => void;
  /** New match; null where the table stops, undefined where it is not the viewer's to ask for. Online it is the rematch vote, with its tally. */
  again?: { onPress: () => void; testID: string; tally?: { votes: number; total: number; voted: boolean } } | null;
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

const winsText = (t: ReturnType<typeof useTranslation>["t"], { name, theirs }: MatchWinner) => (theirs ? t("matchBoard.theyWin") : t("matchBoard.winsName", { name }));

function winnerLabel(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (!winner.name) return t("result.matchOverTitle");
  if (winner.draw) return t("result.matchDrawTitle");
  return winner.mine ? t("matchBoard.youWon") : winsText(t, winner);
}

/** Whether the kicker already names the winner. */
const foldsName = (winner: MatchWinner) => !!winner.name && !winner.draw && !winner.mine;

/** `matchBoard.youWon` moulded in each language, and its width in shares of its height. */
const WON: Record<Locale, { art: () => number; aspect: number }> = {
  it: { art: () => require("../../assets/images/table/won_it.webp") as number, aspect: 583 / 160 },
  en: { art: () => require("../../assets/images/table/won_en.webp") as number, aspect: 546 / 160 },
  sq: { art: () => require("../../assets/images/table/won_sq.webp") as number, aspect: 408 / 160 },
};

/** What the end of a match is drawn from, fetched while the last cards are still being played: by the widest frame of a board whose points are `unit`. */
export function warmMatchBoard(mode: HomeMode, locale: Locale, window: { width: number; height: number }, unit: number, density: number): void {
  fetchPictures([...insidePictures(mode, window, density), ...portraitPictures(PODIUM.frame * BOARD.lead * BOARD.rowMost * unit, density), WON[locale].art(), ...medalPictures(SEATS_MAX)]);
}

/** The table standing up into the wall of the room it was set in. */
export function MatchRoom({ mode, rim, ending }: { mode: HomeMode; rim: Rect; ending: SharedValue<number> }) {
  const gone = useDerivedValue(() => 1 - matchRoom(ending.value));
  return (
    <View testID="match-room" pointerEvents="none" style={styles.room}>
      <Wall mode={mode} rim={rim} gone={gone} />
    </View>
  );
}

/** `rating` as the match leaves it, counted there from what it was before. */
function RatingCount({ rating, delta, ending }: { rating: number; delta: number; ending: SharedValue<number> }) {
  const [shown, setShown] = useState(rating - delta);
  useAnimatedReaction(
    () => Math.round(rating - delta * (1 - matchRated(ending.value))),
    (now, was) => {
      if (now !== was) scheduleOnRN(setShown, now);
    }
  );
  return <>{shown}</>;
}

/** What is said of the viewer's rating in words: that it is not final, or why the match did nothing to it. */
function ratingNote(rating: MatchRating | undefined, t: ReturnType<typeof useTranslation>["t"]): string {
  if (!rating) return "";
  if (!("delta" in rating)) return noRatingNote(rating, t);
  return rating.provisionalLeft ? tn("matchBoard.provisional", rating.provisionalLeft) : "";
}

type Counted = Extract<MatchRating, { delta: number | undefined }>;
const counted = (rating: MatchRating | undefined): Counted | null => (rating && "delta" in rating && (rating.delta !== undefined || rating.rating !== undefined) ? rating : null);

function RatingChange({ rating: { delta, rating }, unit: u, ending }: { rating: Counted; unit: number; ending: SharedValue<number> }) {
  const { rating: px } = BOARD;
  return (
    <View testID="match-rating" style={[styles.rating, { gap: px.apart * u }]}>
      {delta !== undefined && <TableText testID="match-rating-delta" style={[styles.ratingLine, delta < 0 ? styles.ratingLoss : styles.ratingGain, { fontSize: px.change * u, lineHeight: px.change * u * px.lead }]}>{signed(delta)}</TableText>}
      {rating !== undefined && (
        <View style={[styles.ratingRow, { gap: px.between * u }]}>
          <Ionicons name="trophy-outline" size={IconSize.s * u} color={Colors.text} {...a11yHidden()} />
          <TableText style={[styles.ratingLine, { fontSize: px.value * u, lineHeight: px.value * u * px.lead }]}><RatingCount rating={rating} delta={delta ?? 0} ending={ending} /></TableText>
        </View>
      )}
    </View>
  );
}

/** How high the winner hops and how far they lean on the way, in frame widths and degrees. */
const HOP = { crouch: 0.2, down: 0.72, high: 0.1, squash: 0.07, stretch: 0.05, lean: 5 };

/** The figure in its frame at `k` of its one hop: it crouches, leaps, lands with its weight and stands again. */
function hopPose(k: number, w: number) {
  "worklet";
  const { crouch, down } = HOP;
  const arc = (from: number, to: number) => (k <= from || k >= to ? 0 : Math.sin((Math.PI * (k - from)) / (to - from)));
  const tall = 1 - HOP.squash * (arc(0, crouch) + arc(down, 1)) + HOP.stretch * arc(crouch, down);
  const { scale, y } = FIGURE_AT;
  const foot = ((1 - tall) * scale * FRAME_TALL) / 2;
  return {
    transform: [
      { translateY: (y + foot - HOP.high * arc(crouch, down)) * w },
      { rotate: `${HOP.lean * Math.sin(2 * Math.PI * k) * (1 - k)}deg` },
      { scaleX: scale * (2 - tall) },
      { scaleY: scale * tall },
    ],
  };
}

/** The frame's metal, in frame widths, and the glint that crosses it. */
const METAL = 0.05;
const GLINT = { w: 0.6, h: 2.2, lean: 24, from: -0.6, to: 1.3, strength: 1 };

/** A glint once across the metal of the winner's frame as they hop. */
function Glint({ w, ending }: { w: number; ending: SharedValue<number> }) {
  const tall = w * FRAME_TALL;
  const metal = w * METAL;
  const across = useAnimatedStyle(() => {
    const k = matchCheer(ending.value);
    return { opacity: GLINT.strength * Math.sin(Math.PI * k), transform: [{ translateX: (GLINT.from + (GLINT.to - GLINT.from) * k) * w }, { rotate: `${GLINT.lean}deg` }] };
  });
  const sides = [
    { left: 0, top: 0, width: w, height: metal },
    { left: 0, top: tall - metal, width: w, height: metal },
    { left: 0, top: metal, width: metal, height: tall - 2 * metal },
    { left: w - metal, top: metal, width: metal, height: tall - 2 * metal },
  ];
  return (
    <View testID="winner-glint" pointerEvents="none" style={[styles.glint, { width: w, height: tall, borderRadius: metal * 2 }]}>
      {sides.map((side, i) => (
        <View key={i} style={[styles.edge, side]}>
          <Animated.View style={[styles.edge, { left: -side.left, top: ((1 - GLINT.h) * tall) / 2 - side.top, width: GLINT.w * w, height: GLINT.h * tall }, across]}>
            <Gradient colors={GLINT_LIGHT} angle={90} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
      ))}
    </View>
  );
}

const GLINT_LIGHT = [withAlpha(TableLook.ivory, 0), TableLook.ivory, TableLook.ivory, withAlpha(TableLook.ivory, 0)] as const;

/** A win's words, stamped into the title's place; plain ones where their picture cannot be had. */
function WonWord({ unit: u, ending, instead }: { unit: number; ending: SharedValue<number>; instead: ReactNode }) {
  const { locale } = useTranslation();
  const { art, aspect } = WON[locale];
  const picture = art();
  const { asked, missing, onError, onLoad } = usePicture(picture);
  const stamped = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(matchStamp(ending.value));
    return { opacity, transform: [...evenly(scale)] };
  });
  const h = BOARD.title.h * u;
  return (
    <>
      {missing && instead}
      <View style={missing && styles.awaited}>
        <Animated.Image key={asked} testID="match-won-word" source={picture} resizeMode="stretch" fadeDuration={0} onError={onError} onLoad={onLoad} style={[{ width: h * aspect, height: h }, stamped]} />
      </View>
    </>
  );
}

/** The light a winner stands in, in frame widths: warm and close, and less of it where the viewer has not won. */
const LIT = { blur: 0.42, spread: 0.03, corner: 0.09, won: 0.62, lost: 0.34 };

function WinnerLight({ w, mine }: { w: number; mine: boolean }) {
  return <View testID="winner-light" pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: LIT.corner * w, boxShadow: `0px 0px ${LIT.blur * w}px ${LIT.spread * w}px ${withAlpha(TableLook.lamp, mine ? LIT.won : LIT.lost)}` }]} />;
}

const DROP_TILT = -7;
/** How far under its place somebody who has not won comes from, in points of the row. */
const DEALT_FROM = 22;

/** Whoever won: dropped in from above, and the one to leap. */
function WinnerStand({ who, at, place, of, feeling, mine, from, ending }: { who: Seated; at: PodiumStand; place: number; of: number; feeling: Feeling; mine: boolean; from: number; ending: SharedValue<number> }) {
  const { w } = at.frame;
  const comes = useAnimatedStyle(() => {
    const k = matchFrame(ending.value);
    return { transform: [{ translateY: (k - 1) * from }, { rotate: `${(1 - k) * DROP_TILT}deg` }] };
  });
  const stamped = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(matchMedal(ending.value));
    return { opacity, transform: [...evenly(scale)] };
  });
  const hopping = useAnimatedStyle(() => hopPose(matchCheer(ending.value), w));
  return (
    <Stand
      testID="match-winner"
      medalID="match-medal"
      name={who.name}
      look={who.look}
      difficulty={who.difficulty}
      at={at}
      place={place}
      of={of}
      takes={{ feeling, clock: ending, from: MATCH_TAKES.winner }}
      comes={comes}
      stamped={stamped}
      figureStyle={hopping}
      behind={<WinnerLight w={w} mine={mine} />}
      over={mine && <Glint w={w} ending={ending} />}
    />
  );
}

/** Anybody else, dealt to their place `turn`th. */
function OtherStand({ who, at, place, of, feeling, turn, unit: u, ending }: { who: Seated; at: PodiumStand; place: number; of: number; feeling: Feeling | null; turn: number; unit: number; ending: SharedValue<number> }) {
  const comes = useAnimatedStyle(() => {
    const k = matchRow(ending.value, turn);
    return { opacity: Math.min(1, k * 2), transform: [{ translateY: (1 - k) * DEALT_FROM * u }] };
  });
  const stamped = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(matchDealt(ending.value, turn));
    return { opacity, transform: [...evenly(scale)] };
  });
  return <Stand testID="match-player" medalID="match-other-medal" name={who.name} look={who.look} difficulty={who.difficulty} at={at} place={place} of={of} takes={feeling ? { feeling, clock: ending, from: matchTakes(turn) } : undefined} comes={comes} stamped={stamped} />;
}

function MatchPlate({ row, at, names, team, order, turn, gains, only, unit: u, ending }: { row: PillRow; at: Rect; names: NameSet; team?: Team; order: number; /** When it is dealt; null for a winner's, which comes with the title. */ turn: number | null; gains: boolean; /** The match is this row's alone. */ only: boolean; unit: number; ending: SharedValue<number> }) {
  const shown = useAnimatedStyle(() => ({ opacity: turn === null ? matchTitle(ending.value) : Math.min(1, matchRow(ending.value, turn) * 2) }));
  const pop = useAnimatedStyle(() => {
    const k = matchGain(ending.value, order);
    return { opacity: Math.min(1, k), transform: [...evenly(k)] };
  });
  return (
    <StandPlate testID="match-row" nameID={only ? "match-winner-name" : undefined} at={at} unit={u} mine={row.mine} team={team} names={names} shown={shown}>
      <StandPoints final row={row} order={order} steps={MATCH_STEPS} clock={ending} pop={pop} mine={row.mine} unit={u} gains={gains} gainID="match-gain" totalID={order === 0 ? "match-first-total" : "match-total"} />
    </StandPlate>
  );
}

/** What the board is headed: the win, the viewer's own place before anybody else's, and who won where that is all there is to say. */
export function matchTitleText(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (winner.mine) return t("matchBoard.youWon");
  if (winner.draw) return t("result.matchDrawTitle");
  if (!winner.finish || winner.finish.of === 2) return winner.name ? winsText(t, winner) : t("result.matchOverTitle");
  const place = t("scorePill.place", { position: positionLabel(winner.finish.place, t) });
  return place.charAt(0).toLocaleUpperCase() + place.slice(1);
}

/** Each row of `rows` with who it is, for `matchStands`. */
export function matchGroups(rows: readonly PillRow[], figures: RowFigures, winnerKeys: readonly string[], namesOf?: (row: PillRow) => readonly string[]): MatchGroup[] {
  return rows.map((row) => ({ players: Math.max(1, figures[row.key]?.length ?? 0), won: winnerKeys.includes(row.key), names: namesOf?.(row) }));
}

/**
 * The end of a match, standing in its room in the table's place: the round's row of players with whoever won the
 * match large and lit, and beside them what is said of it over the two ways on.
 */
export function MatchBoard({
  place,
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
    return { opacity: k, transform: [...evenly(TITLE_FROM + (1 - TITLE_FROM) * k)] };
  });
  const shown = useAnimatedStyle(() => ({ opacity: matchTitle(ending.value) }));
  const keyed = useAnimatedStyle(() => {
    const k = matchActions(ending.value);
    return { opacity: k, transform: [{ translateY: (1 - k) * KEYS_FROM * place.unit }] };
  });
  const { box, unit: u } = place;
  const { rows } = standings;
  const groups = matchGroups(rows, figures, winnerKeys, (row) => (standings.teams ? (figures[row.key] ?? []).map((who) => (who.mine ? t("gameShared.you") : who.name)) : [nameOf(row)]));
  const { stands, plates, names, side, unit: k } = matchStands(place, groups);
  const places = rows.map((row) => row.place);
  const decided = groups.some(({ won }) => won);
  const winners = groups.filter(({ won }) => won).length;
  const gains = rows.some((row) => row.before > 0);
  const said = matchTitleText(winner, t);
  const fitted = titleSet(said, u);
  // Who won stands whole on their plate.
  const heading = fitted ? said : t("result.matchOverTitle");
  const set = fitted ?? titleSet(heading, u);
  const rating = counted(winner.rating);
  const note = ratingNote(winner.rating, t);
  const { title, sub, note: small } = BOARD;
  const inBoard = (at: Rect) => ({ ...at, x: at.x - box.x, y: at.y - box.y });
  const plainTitle = (
    <Animated.View style={titled}>
      <TableText testID="match-title" numberOfLines={set?.lines} style={[styles.title, { height: title.h * u, lineHeight: (title.h * u) / (set?.lines ?? 1), fontSize: set?.size }]}>{heading}</TableText>
    </Animated.View>
  );
  return (
    <View testID="match-board" pointerEvents="box-none" style={[styles.board, boxStyle(box)]}>
      <View {...a11yGroup([matchWinnerSpoken(winner, t), spoken].join(" "))} testID="match-said" pointerEvents="none" style={StyleSheet.absoluteFill} />
      <View {...a11yHidden()} pointerEvents="none" style={StyleSheet.absoluteFill}>
        {rows.map((row, at) => {
          const { won } = groups[at];
          const seated = figures[row.key] ?? [];
          const turn = at - winners;
          const place = (who: Seated, i: number) => {
            const { frame, medal } = stands[at][i];
            const shared = { who, at: { frame: inBoard(frame), medal: inBoard(medal) }, place: row.place, of: rows.length, ending };
            return won ? (
              <WinnerStand key={`${row.key}${i}`} {...shared} feeling={winner.draw ? "proud" : "champion"} mine={winner.mine} from={box.y + box.h} />
            ) : (
              <OtherStand key={`${row.key}${i}`} {...shared} feeling={decided ? feelingAt(row.place, places) : null} turn={turn} unit={k} />
            );
          };
          return (
            <Fragment key={row.key}>
              <MatchPlate row={row} at={inBoard(plates[at])} names={names[at]} team={standings.teams ? (row.key as Team) : undefined} order={at} turn={won ? null : turn} gains={gains} only={won && winners === 1} unit={k} ending={ending} />
              {seated.map(place)}
            </Fragment>
          );
        })}
      </View>
      <View pointerEvents="box-none" style={[styles.side, boxStyle(inBoard(side))]}>
        <View {...a11yHidden()} pointerEvents="none" style={[styles.said, { gap: BOARD.side.between * u }]}>
          {winner.mine ? <WonWord unit={u} ending={ending} instead={plainTitle} /> : plainTitle}
          <Animated.View style={[styles.said, { gap: BOARD.side.between * u, paddingBottom: BOARD.keys.between * u }, shown]}>
            {rating && <RatingChange rating={rating} unit={u} ending={ending} />}
            {note !== "" ? (
              <Slab k={u} corner={small.radius} style={{ alignItems: "center", paddingVertical: small.padY * u, paddingHorizontal: small.padX * u }}>
                <TableText testID="match-rating-note" style={[styles.quiet, { fontSize: tableFontSize(small.text, u), lineHeight: tableFontSize(small.text, u) * small.lead }]}>{note}</TableText>
              </Slab>
            ) : (
              <TableText style={[styles.sub, { fontSize: tableFontSize(sub.text, u), lineHeight: tableFontSize(sub.text, u) * sub.lead }]}>{winner.finish ? t("reactionLayer.phrase.goodGame") : race}</TableText>
            )}
          </Animated.View>
        </View>
        <Animated.View style={keyed} pointerEvents="box-none">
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
  const ready = tally && tally.votes > 0 ? t("roundOverOverlay.nextRoundWaiting", { count: tally.votes, total: tally.total }) : undefined;
  return (
    <View style={{ gap: BOARD.keys.between * u }} pointerEvents={live ? "box-none" : "none"}>
      <BoardButton testID={HOME} primary={actions.again === undefined} label={t("result.home")} onPress={actions.onHome} unit={u} live={live} style={styles.key} />
      {actions.again ? (
        <BoardButton
          primary
          testID={actions.again.testID}
          label={tally?.voted && ready ? ready : t("result.newMatch")}
          note={tally?.voted ? undefined : ready}
          a11yLabel={
            tally?.voted
              ? t("roundOverOverlay.waitingA11yLabel", { count: tally.votes, total: tally.total })
              : [t("roundOverOverlay.newMatchA11yLabel"), ready].filter(Boolean).join(", ")
          }
          voted={tally?.voted}
          onPress={actions.again.onPress}
          unit={u}
          live={live}
          style={styles.key}
        />
      ) : actions.again === null && (
        <TableText style={[styles.stops, { fontSize: tableFontSize(BOARD.stops, u) }]}>{t("result.tableStops")}</TableText>
      )}
    </View>
  );
}

/** How far a slab goes down under the finger. */
const SLAB_TRAVEL = 2;

export function BoardButton({
  label,
  note,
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
  /** Said small under the label. */
  note?: string;
  a11yLabel?: string;
  testID: string;
  onPress: () => void;
  primary?: boolean;
  /** The viewer's vote is in: the key reads as cast, not as the call to action, and a tap withdraws it. */
  voted?: boolean;
  disabled?: boolean;
  live: boolean;
  unit: number;
  /** The room it is given; without any, the key is as wide as its words. */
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
  const ink = gold ? styles.goldInk : voted ? styles.votedInk : styles.ink;
  const words = (
    <View {...a11yHidden()} style={[styles.words, note !== undefined && styles.stacked, { paddingHorizontal: px.padX * u, gap: voted ? px.mark * u : 0 }]}>
      {voted && <VoteCheck testID="board-vote-check" scale={u} {...a11yHidden()} />}
      <TableText testID="board-key-label" numberOfLines={1} style={[styles.keyText, ink, { fontSize: tableFontSize(px.text, u) }]}>
        {label}
      </TableText>
      {note !== undefined && <TableText testID="board-key-note" numberOfLines={1} style={[styles.keyNote, ink, { fontSize: tableFontSize(px.note, u) }]}>{note}</TableText>}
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
        <KeyFace tone="gold" k={u} sunk={sunk} hugs={style === undefined} testID="board-key-face" style={{ height: h }}>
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
    <Animated.View testID="board-key-face" style={[{ height, paddingBottom: KEY_SIDE * u }, sunk]}>
      <Slab k={u} side={KEY_SIDE} style={styles.slab}>{children}</Slab>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  awaited: { position: "absolute", opacity: 0 },
  room: { ...StyleSheet.absoluteFill, zIndex: Layer.matchPieces },
  glint: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  edge: { position: "absolute", overflow: "hidden" },
  board: { position: "absolute" },
  side: { position: "absolute", justifyContent: "center" },
  said: { alignItems: "center" },
  rating: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  ratingRow: { flexDirection: "row", alignItems: "center" },
  ratingLine: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  ratingGain: { color: Colors.accentText },
  ratingLoss: { color: LastCard.ink },
  title: { fontFamily: Font.display, color: Colors.text, textAlign: "center" },
  quiet: { fontFamily: Font.tableSmall, color: Colors.text, textAlign: "center" },
  sub: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center" },
  stops: { fontFamily: Font.tableSmall, color: Colors.text, textAlign: "center" },
  ink: { color: Enamel.slab.ink },
  key: { alignSelf: "stretch" },
  slab: { flex: 1, justifyContent: "center" },
  words: { flex: 1, alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  stacked: { flexDirection: "column" },
  keyText: { fontFamily: Font.title },
  keyNote: { fontFamily: Font.tableBold },
  goldInk: { color: Enamel.gold.ink },
  votedInk: { color: VOTED_INK },
});
