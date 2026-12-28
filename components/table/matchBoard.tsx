import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Gradient } from "@/components/parts/Gradient";
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { feelingOf, type Feeling } from "@/components/parts/feelingModel";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { KeyFace, KEY_TRAVEL, SIDE as KEY_SIDE } from "@/components/parts/GoldButton";
import { FRAME_TALL } from "@/components/parts/frameModel";
import { FIGURE_AT, Portrait, portraitPictures } from "@/components/parts/Portrait";
import { useSink } from "@/components/parts/press";
import { insidePictures } from "@/components/parts/Room";
import { Wall } from "@/components/table/wall";
import { Slab } from "@/components/parts/Slab";
import { TableText } from "./TableText";
import type { Rect } from "@/components/tableLayout";
import { TeamRing } from "@/components/TeamMark";
import { MedalFace, medalPicture } from "./medal";
import { Colors, Enamel, Font, IconSize, Layer, LastCard, TableLook, TEAM_RING, TOUCH_TARGET_MIN, type Team } from "@/lib/theme";
import { withAlpha } from "@/lib/tokens";
import type { MatchRating, PillRow, PillStandings } from "@/lib/game/scorePill";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { MATCH_STEPS, MATCH_TAKES, matchActions, matchBeside, matchCheer, matchFrame, matchGain, matchMedal, matchRated, matchRoom, matchRow, matchStamp, matchTitle } from "@/lib/timeline/matchEnding";
import { roundRowTotal } from "@/lib/timeline/roundEnding";
import { tn, useTranslation, type Locale } from "@/lib/i18n";
import { nameFit } from "@/components/nameFit";
import { a11yGroup, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { byTestId, restoreFocus } from "@/lib/focus";
import { fetchPictures, usePicture } from "@/lib/pictures";
import { positionLabel } from "@/lib/placement";
import { tableFontSize } from "@/components/cardFaceModel";
import { stampedWord } from "@/components/impact";
import { useVoteTallyCues } from "./useVoteTallyCues";
import { VOTED_INK, VoteCheck } from "./voteLook";
import { BOARD, dealtAt, winnerFrame, type MatchBoardPlace } from "./matchBoardModel";
import { boxStyle } from "@/components/boxStyle";
import { SEATS_MAX } from "@/shared/seats";
import { evenly } from "@/lib/evenly";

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
  fetchPictures([...insidePictures(mode, window, density), ...portraitPictures(BOARD.frame[0] * unit, density), WON[locale].art(), medalPicture(1, SEATS_MAX)]);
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
    <View testID="match-rating" style={[styles.rating, { width: px.w * u }]}>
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
        <View key={i} style={[styles.side, side]}>
          <Animated.View style={[styles.side, { left: -side.left, top: ((1 - GLINT.h) * tall) / 2 - side.top, width: GLINT.w * w, height: GLINT.h * tall }, across]}>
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
  const h = BOARD.won.h * u;
  return (
    <>
      {missing && instead}
      <View style={missing ? styles.awaited : { height: BOARD.title.h * u, paddingBottom: BOARD.won.over * u, justifyContent: "flex-end" }}>
        <Animated.Image key={asked} testID="match-won-word" source={picture} resizeMode="stretch" fadeDuration={0} onError={onError} onLoad={onLoad} style={[{ width: h * aspect, height: h }, stamped]} />
      </View>
    </>
  );
}

/** The match's gold, pressed onto the foot of its winner's frame. */
function MatchMedal({ w, ending }: { w: number; ending: SharedValue<number> }) {
  const size = w * BOARD.medal.w;
  const pressed = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(matchMedal(ending.value));
    return { opacity, transform: [...evenly(scale)] };
  });
  return (
    <Animated.View style={[styles.medal, { left: (w - size) / 2, top: w * FRAME_TALL - size * (1 - BOARD.medal.hangs) }, pressed]}>
      <MedalFace testID="match-medal" place={1} seats={SEATS_MAX} size={size} />
    </Animated.View>
  );
}

/** The viewer beside another's win: smaller, and as glad as their own place makes them. */
function OwnBeside({ who, feeling, unit: u, ending }: { who: Seated; feeling: Feeling; unit: number; ending: SharedValue<number> }) {
  const { t } = useTranslation();
  const settles = useAnimatedStyle(() => {
    const k = matchBeside(ending.value);
    return { opacity: Math.min(1, k * 2), transform: [{ translateY: (k - 1) * BESIDE_FROM * u }] };
  });
  return (
    <Animated.View testID="match-own-portrait" style={settles}>
      <Portrait name={who.name} look={who.look} difficulty={who.difficulty} w={BOARD.beside.own * u} takes={{ feeling, clock: ending, from: MATCH_TAKES.beside }} />
      <FrameName name={t("gameShared.you")} w={BOARD.beside.own * u} unit={u} />
    </Animated.View>
  );
}

const BESIDE_FROM = 16;

function FrameName({ name: said, w, unit: u, testID, under = 0 }: { name: string; w: number; unit: number; testID?: string; under?: number }) {
  const { name } = BOARD;
  return (
    <TableText testID={testID} numberOfLines={1} style={[styles.frameName, { marginTop: name.over * u + under, width: w, lineHeight: name.h * u, fontSize: nameFit(said, w, tableFontSize(name.text, u)) }]}>
      {said}
    </TableText>
  );
}

/** The winner in the metal frame of the menu's cards, or everyone who shares the win, dropped in from above, by name where it is not the viewer; under them what there is to say of the viewer's rating. */
function WinnerColumn({ winner, seated, own, feeling = "downcast", unit: u, from, ending }: { winner: MatchWinner; seated: readonly Seated[]; own: Seated | undefined; /** `own`'s. */ feeling?: Feeling; unit: number; from: number; ending: SharedValue<number> }) {
  const shown = seated.slice(0, BOARD.frame.length);
  const named = !winner.mine;
  const { t } = useTranslation();
  const note = ratingNote(winner.rating, t);
  const w = winnerFrame(shown.length, note !== "", named, own !== undefined) * u;
  const hangs = shown.length === 1 ? w * BOARD.medal.w * BOARD.medal.hangs : 0;
  const across = shown.length * w + (shown.length - 1) * BOARD.framesApart * u;
  const drop = useAnimatedStyle(() => {
    const k = matchFrame(ending.value);
    return { transform: [{ translateY: (k - 1) * from }, { rotate: `${(1 - k) * DROP_TILT}deg` }] };
  });
  const rated = useAnimatedStyle(() => ({ opacity: matchTitle(ending.value) }));
  const hopping = useAnimatedStyle(() => hopPose(matchCheer(ending.value), w));
  const { plate, note: small } = BOARD;
  return (
    <View testID="match-winner" style={[styles.column, { width: BOARD.column * u }]}>
      <View style={[styles.beside, { gap: BOARD.framesApart * u }]}>
      <Animated.View style={[styles.frames, { width: across, gap: BOARD.framesApart * u }, drop]}>
        {shown.map((who, at) => (
          <View key={at}>
            <Portrait name={who.name} look={who.look} difficulty={who.difficulty} w={w} takes={{ feeling: winner.draw ? "proud" : "champion", clock: ending, from: MATCH_TAKES.winner }} figureStyle={hopping} />
            {winner.mine && <Glint w={w} ending={ending} />}
            {named && (
              <FrameName testID="match-frame-name" name={who.name} w={w} unit={u} under={hangs} />
            )}
            {hangs > 0 && <MatchMedal w={w} ending={ending} />}
          </View>
        ))}
      </Animated.View>
      {own && <OwnBeside who={own} feeling={feeling} unit={u} ending={ending} />}
      </View>
      {note !== "" && (
        <Animated.View style={[{ maxWidth: BOARD.column * u, marginTop: plate.below * u + (named ? 0 : hangs) }, rated]}>
          <Slab k={u} corner={plate.radius} style={{ alignItems: "center", paddingVertical: plate.padY * u, paddingHorizontal: plate.padX * u }}>
            <TableText testID="match-rating-note" style={[styles.quiet, { fontSize: tableFontSize(small.text, u), lineHeight: tableFontSize(small.text, u) * small.lead }]}>{note}</TableText>
          </Slab>
        </Animated.View>
      )}
    </View>
  );
}

const DROP_TILT = -7;

/** What the board is headed: the win, the viewer's own place before anybody else's, and who won where that is all there is to say. */
export function matchTitleText(winner: MatchWinner, t: ReturnType<typeof useTranslation>["t"]): string {
  if (winner.mine) return t("matchBoard.youWon");
  if (winner.draw) return t("result.matchDrawTitle");
  if (!winner.finish || winner.finish.of === 2) return winner.name ? winsText(t, winner) : t("result.matchOverTitle");
  const place = t("scorePill.place", { position: positionLabel(winner.finish.place, t) });
  return place.charAt(0).toLocaleUpperCase() + place.slice(1);
}

function StandingRow({ row, name, seated, feeling, at, dealtAt: turn, gains, unit: u, ending, team, won }: { /** The match is this row's alone. */ won: boolean; row: PillRow; name: string; seated: readonly Seated[]; feeling: Exclude<Feeling, "champion">; at: number; /** When it is dealt. */ dealtAt: number; /** Whether the round before the board gave anybody more than it was. */ gains: boolean; unit: number; ending: SharedValue<number>; team: Team | null }) {
  const { list: px } = BOARD;
  const [total, setTotal] = useState(row.before);
  useAnimatedReaction(
    () => roundRowTotal(Math.max(0, ending.value), { ...row, order: turn }, MATCH_STEPS),
    (now, was) => {
      if (now !== was) scheduleOnRN(setTotal, now);
    }
  );
  const dealt = useAnimatedStyle(() => {
    const k = matchRow(ending.value, turn);
    return { opacity: Math.min(1, k * 2), transform: [{ translateX: (1 - k) * DEALT_FROM * u }] };
  });
  const pop = useAnimatedStyle(() => {
    const k = matchGain(ending.value, turn);
    return { opacity: Math.min(1, k), transform: [...evenly(k)] };
  });
  const ink = row.mine ? styles.mineInk : styles.ink;
  const text = { fontSize: tableFontSize(px.text, u) };
  const face = px.figure * u;
  return (
    <Animated.View testID="match-row" style={[styles.row, { height: px.row * u, paddingHorizontal: px.padX * u, gap: px.between * u }, dealt]}>
      {row.mine && <Slab of="ivory" flat k={u} corner={px.rowRadius} style={StyleSheet.absoluteFill} />}
      <TableText style={[styles.place, ink, { width: px.place * u }, text]}>{row.place}</TableText>
      <View style={[styles.faces, { gap: (px.between / 2) * u }]}>
        {seated.map((who, i) => (
          <Figure key={i} name={who.name} look={who.look} mood={feeling} size={face} style={{ marginTop: (face * FIGURE_OVER_MEDAL) / 2 }}>
            {team && <TeamRing team={team} size={face} stroke={TEAM_RING * u} />}
          </Figure>
        ))}
      </View>
      <TableText testID={won ? "match-winner-name" : undefined} numberOfLines={1} style={[styles.who, ink, text]}>{name}</TableText>
      {gains && (
        <Animated.View style={pop}>
          <TableText testID="match-gain" style={[styles.sum, row.mine ? ink : row.gain === 0 ? styles.nothing : styles.gain, { fontSize: tableFontSize(px.gain, u) }]}>{`+${row.gain}`}</TableText>
        </Animated.View>
      )}
      <TableText testID={at === 0 ? "match-first-total" : undefined} style={[styles.sum, ink, { minWidth: px.totalW * u, fontSize: tableFontSize(px.total, u) }]}>{total}</TableText>
    </Animated.View>
  );
}

const DEALT_FROM = 22;
/** How much of white a gain of nothing is written in. */
const NOTHING = 0.6;

/**
 * The end of a match, standing in its room in the table's place: who won in the metal frame, the viewer's own
 * outcome over the last standings, and the two ways on.
 */
export function MatchBoard({
  place: { box, unit: u, apart, right },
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
  const listed = useAnimatedStyle(() => ({ opacity: Math.min(1, matchRow(ending.value, 0) * 2) }));
  const keyed = useAnimatedStyle(() => {
    const k = matchActions(ending.value);
    return { opacity: k, transform: [{ translateY: (1 - k) * KEYS_FROM * u }] };
  });
  const { title, sub, list, keys } = BOARD;
  const winners = winnerKeys.flatMap((key) => figures[key] ?? []);
  const mine = winner.finish && !standings.teams ? standings.rows.find((row) => row.mine) : undefined;
  const turns = dealtAt(standings.rows);
  const feelings = standings.rows.map(({ place }) => feelingOf(place - 1, standings.rows.length));
  const gains = standings.rows.some((row) => row.before > 0);
  const heading = matchTitleText(winner, t);
  const rating = counted(winner.rating);
  const headW = right - (rating ? BOARD.rating.w : 0);
  const plainTitle = (
    <Animated.View style={[styles.heading, titled]}>
      <TableText testID="match-title" numberOfLines={1} style={[styles.title, { height: title.h * u, lineHeight: title.h * u, fontSize: nameFit(heading, headW * u, title.text * u) }]}>{heading}</TableText>
    </Animated.View>
  );
  return (
    <View testID="match-board" pointerEvents="box-none" style={[styles.board, { ...boxStyle(box), gap: apart * u }]}>
      <View {...a11yGroup([matchWinnerSpoken(winner, t), spoken].join(" "))} testID="match-said" pointerEvents="none" style={StyleSheet.absoluteFill} />
      {winners.length > 0 && (
        <View {...a11yHidden()} pointerEvents="none">
          <WinnerColumn winner={winner} seated={winners} own={mine && figures[mine.key]?.[0]} feeling={mine && feelings[standings.rows.indexOf(mine)]} unit={u} from={box.y + box.h} ending={ending} />
        </View>
      )}
      <View pointerEvents="box-none" style={[styles.right, { width: right * u }]}>
        <View {...a11yHidden()} pointerEvents="none">
          {rating && (
            <Animated.View style={[styles.beyond, { height: (title.h + sub.h) * u }, titled]}>
              <RatingChange rating={rating} unit={u} ending={ending} />
            </Animated.View>
          )}
          {winner.mine ? <WonWord unit={u} ending={ending} instead={plainTitle} /> : plainTitle}
          <Animated.View style={titled}>
            <TableText numberOfLines={1} style={[styles.sub, { height: sub.h * u, lineHeight: sub.h * u, marginBottom: sub.under * u, fontSize: tableFontSize(sub.text, u) }]}>
              {winner.finish ? t("reactionLayer.phrase.goodGame") : race}
            </TableText>
          </Animated.View>
          <Animated.View style={listed}>
            <Slab k={u} style={{ padding: list.pad * u }}>
            {standings.rows.map((row, at) => (
              <StandingRow key={row.key} won={at === 0 && winner.name !== "" && !winner.draw} row={row} name={nameOf(row)} seated={figures[row.key] ?? []} feeling={feelings[at]} at={at} dealtAt={turns[at]} gains={gains} unit={u} ending={ending} team={standings.teams ? (row.key as Team) : null} />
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
      <BoardButton testID={HOME} primary={actions.again === undefined} label={t("result.home")} onPress={actions.onHome} unit={u} live={live} style={styles.second} />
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
      ) : actions.again === null && (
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
  side: { position: "absolute", overflow: "hidden" },
  board: { position: "absolute", flexDirection: "row", justifyContent: "center" },
  right: { justifyContent: "center" },
  column: { flex: 1, alignItems: "center", justifyContent: "center" },
  beside: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center" },
  medal: { position: "absolute" },
  gain: { color: Colors.accentTextBright },
  nothing: { color: withAlpha(Colors.white, NOTHING) },
  frames: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  rating: { alignItems: "flex-end" },
  beyond: { position: "absolute", right: 0, top: 0, justifyContent: "center", transformOrigin: "right center" },
  frameName: { fontFamily: Font.tableBold, color: Colors.text, textAlign: "center" },
  ratingRow: { flexDirection: "row", alignItems: "center" },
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
  second: { flexGrow: 1, flexBasis: 0 },
  first: { flexGrow: BOARD.keys.on, flexBasis: 0 },
  slab: { flex: 1, justifyContent: "center" },
  words: { flex: 1, alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  keyText: { fontFamily: Font.title },
  goldInk: { color: Enamel.gold.ink },
  votedInk: { color: VOTED_INK },
});
