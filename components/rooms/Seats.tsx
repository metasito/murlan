import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { Picture } from "@/components/parts/Picture";
import Animated, { useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CARD_TALL, cardPose, nearestFront, placesBehind, type HomeLayout } from "@/components/homeCardField";
import { fitSize } from "@/components/nameFit";
import { MODE_OBJECT } from "@/components/ModeObject";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { FRAME_PERSPECTIVE } from "@/components/parts/frameModel";
import { FIGURE_AT, Portrait, PortraitName } from "@/components/parts/Portrait";
import { figuresAt, TEAM_SLOTS, type Figure } from "@/components/parts/figureModel";
import { useSink } from "@/components/parts/press";
import { Slab } from "@/components/parts/Slab";
import { useLeft, useStandsHere } from "@/components/rooms/leaving";
import { useFlight } from "@/components/rooms/Arriving";
import { PairTray } from "@/components/rooms/PairTray";
import { useLane } from "@/components/rooms/useLane";
import type { TableDraft } from "@/components/rooms/useTableSetup";
import { pairBox, pairNameRoom, placeAt, SEATS, type RowLayout } from "@/components/rooms/placesLayout";
import type { PlayerSetupConfig } from "@/context/GameContext";
import type { Chosen } from "@/shared/figure";
import { useChosenFigures } from "@/lib/chosenFigures";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { BOT_PERSONALITIES, difficultyLabelKey, getBotPersonality, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { teamForSeat, type BotDifficulty, type GameMode } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { onePlane } from "@/lib/onePlane";
import { useOwnedValue } from "@/lib/motion";
import { UNDER_FRAME } from "@/components/parts/underFrame";
import { Enamel, Font, Motion, Spacing, TOUCH_TARGET_MIN, type Team, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { TeamDot } from "@/components/TeamMark";
import { clamp01, mix } from "@/lib/timeline/easing";
import { absoluteBox } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";


/** Where home has what flies: the big figure on the front card. */
export interface SeatsFrom {
  home: HomeLayout;
  /** Which of home's cards they come out of, wherever the hand still has it. */
  way: number;
  /** The front card's object is a player, so it stays in sight all the way and becomes the bot in its hat. */
  hero: boolean;
}

/** The front card's figure in card widths (components/HomeCards.tsx draws it so), as the double lies on it. */
const HERO_BOX = { x: -0.0843, y: -0.1071, w: 1.1829, h: 1.6214 };
const HERO_AT = { scale: 0.725, x: 0.0095, y: 0.143 };
/** The hat of home's figure. */
const HERO_HAT = "crown";
/** The rest are dealt out from behind it, smaller than its card and edge-on. */
const DEALT_FROM = 0.62;
const EDGE_ON = 88;
const PIPS = [5, 8, 11];
const LIT: Record<BotDifficulty, number> = { easy: 1, medium: 2, hard: 3 };

function Pips({ difficulty, k }: { difficulty: BotDifficulty; k: number }) {
  return (
    <View style={[styles.pips, { gap: 2 * k }]}>
      {PIPS.map((h, i) => (
        <View key={h} style={{ width: 4 * k, height: h * k, borderRadius: 1.5 * k, backgroundColor: Enamel.ivory.ink, opacity: i < LIT[difficulty] ? 1 : 0.28 }} />
      ))}
    </View>
  );
}

/** How large the words under the portraits are, the same under each. */
interface SeatWords {
  level: number;
  /** Where a key is too narrow for both, the word stays. */
  pips: boolean;
}
const LEVEL_LETTER = 0.41;
const LEVEL = { size: 13.5, floor: 12 };
const PIPS_WIDE = 21;
const KEY_PAD = 8;

type SeatRow = RowLayout["places"];

/** A name's box: the portrait's width and what is between it and the next. */
const NAME_APART = 2;
const TEAM_DOT = 0.5;

function wordsIn({ w }: SeatRow, k: number, levels: readonly string[]): SeatWords {
  const letters = Math.max(...levels.map((level) => level.length));
  const large = Math.max(1, k);
  const beside = w - PIPS_WIDE * large - KEY_PAD;
  const pips = beside >= letters * LEVEL_LETTER * LEVEL.floor;
  return { level: fitSize(letters, pips ? beside : w - KEY_PAD, { letter: LEVEL_LETTER, least: LEVEL.floor, full: LEVEL.size * large }), pips };
}

/** Which seat home's figure flies to and from: the bot in its hat, if there is one. */
function heroSeat(looks: readonly Figure[]): number {
  return looks.findIndex(({ who, hat }) => who === "bot" && hat === HERO_HAT);
}
/** Several people set up on one phone are its guests. */
const looksAt = (seats: readonly PlayerSetupConfig[], chosen: Chosen) => {
  const guest = seats.filter(({ type }) => type === "human").length > 1;
  return figuresAt(seats.map(({ name, type }) => ({ name, type, guest: guest && type === "human" })), chosen);
};
export const hasJester = ({ players }: TableDraft, chosen: Chosen): boolean => heroSeat(looksAt(players, chosen)) >= 0;

interface SeatProps {
  /** What it is called here. */
  called: string;
  seat: number;
  player: PlayerSetupConfig;
  look: Figure;
  /** It is the figure on home's front card. */
  hero: boolean;
  box: SeatRow;
  nameRoom: number;
  /** What everybody at the table is called: their names are of one size. */
  names: readonly string[];
  k: number;
  /** The middle of its place along the line, and its upper edge. */
  at: { x: number; y: number };
  slot: number;
  team?: Team;
  /** Dealt in from the place of the one before it. */
  from: number;
  /** Already at the table when the room was drawn, so nothing deals it in. */
  seated: boolean;
  leaving: boolean;
  onLeft: () => void;
  attention: number;
  words: SeatWords;
  onPersonality: (id: BotPersonalityId) => void;
}

function SeatBody({ seat, called, player, look, hero, box, nameRoom, names, k, at, slot, team, from, seated, leaving, onLeft, attention, words: set, onPersonality, flight, home }: SeatProps & { flight: Flight | null; home: SeatsFrom | null }) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { w } = box;
  const still = seated || reduceMotion;
  const { x: lane, y: rank, words: worded } = useLane(at, still ? at.x : from);
  const here = useOwnedValue(still ? 1 : 0);
  const bot = player.type === "bot" ? getBotPersonality(player.personality) : null;
  const { sunk, sink } = useSink(2 * k);

  const left = useRef(onLeft);
  useEffect(() => {
    left.current = onLeft;
  });
  useEffect(() => {
    const done = () => left.current();
    if (!leaving) here.set(reduceMotion ? 1 : withSpring(1, Motion.spring.dealt));
    else if (reduceMotion) done();
    else
      here.set(
        withTiming(0, { duration: Motion.duration.shift }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(done);
        })
      );
  }, [here, leaving, reduceMotion]);

  const beat: Beat = hero ? "hero" : (`seat${seat}` as Beat);
  const front = home?.home.cards;
  const place = useAnimatedStyle(() => {
    const on = here.get();
    let cx = lane.get();
    let cy = rank.get() + (w * CARD_TALL) / 2;
    let size = mix(0.86, 1, on);
    let ry = 0;
    let rz = (1 - on) * 10;
    let opacity = clamp01(on * 2.4);
    if (flight && front) {
      const clock = flight.clock.get();
      const heading = flight.heading.get();
      const e = beatAt(beat, clock, heading);
      const hop = Math.sin(Math.PI * clamp01(e));
      const behind = flight.turn ? placesBehind(home.way, flight.turn.get()) : 0;
      const start = cardPose(front, behind);
      if (seat === 0) {
        // The player's own comes up where it stays: from home's row of links it would cross the words and the button.
        const up = clamp01((e - 0.5) * 2);
        size = mix(0.86, 1, up);
        opacity = up;
      } else {
        const swell = 1 + 0.22 * Math.sin(Math.PI * Math.min(1, beatAt("dolly", clock, heading) * 1.25));
        cx = mix(start.x, cx, e);
        cy = mix(start.y, cy, e) + (hero ? hop * 8 : -hop * 20) * k;
        size = mix((front.w / w) * (hero ? swell : DEALT_FROM), size, e);
        ry = (1 - e) * start.ry - (hero ? hop * 18 : 0);
        rz = hero ? 0 : hop * 10;
        if (hero) opacity = nearestFront(behind) ? 1 : 0;
        if (!hero) {
          // Turned from its edge to its face, never faded: nothing may be seen through anything else.
          ry += (1 - Math.min(1, Math.max(0, e) * 2.4)) * EDGE_ON;
          opacity = e > 0.001 ? 1 : 0;
        }
      }
    }
    return {
      opacity,
      transform: onePlane([{ translateX: cx - w / 2 }, { translateY: cy - (w * CARD_TALL) / 2 }, { perspective: w * FRAME_PERSPECTIVE }, { rotateZ: `${rz}deg` }, { rotateY: `${ry}deg` }, { scale: size }]),
    };
  });
  const gone = useLeft();
  // A name under a portrait that is still turning lies across its neighbours and the button.
  const words = useAnimatedStyle(() => {
    if (!flight) return { opacity: here.get() * worded.get() * (gone ? 1 - gone.get() : 1) };
    const clock = flight.clock.get();
    const heading = flight.heading.get();
    return { opacity: beatAt("words", clock, heading) * clamp01((beatAt(beat, clock, heading) - 0.9) / 0.1) };
  });
  const frame = useAnimatedStyle(() => {
    const e = flight && hero ? beatAt("frames", flight.clock.get(), flight.heading.get()) : 1;
    return { opacity: e > 0.001 ? 1 : 0, transform: onePlane([{ perspective: w * FRAME_PERSPECTIVE }, { rotateY: `${(1 - e) * -EDGE_ON}deg` }]) };
  });
  const figure = useAnimatedStyle(() => {
    const e = flight && hero ? beatAt(beat, flight.clock.get(), flight.heading.get()) : 1;
    return {
      transform: [{ translateX: mix(HERO_AT.x, 0, e) * w }, { translateY: mix(HERO_AT.y, FIGURE_AT.y, e) * w }, ...evenly(mix(HERO_AT.scale, FIGURE_AT.scale, e))],
    };
  });
  const turned = (e: number) => {
    "worklet";
    return clamp01((e - 0.55) / 0.15);
  };
  const big = useAnimatedStyle(() => ({ opacity: flight && hero ? 1 - turned(beatAt(beat, flight.clock.get(), flight.heading.get())) : 0 }));

  const level = bot && t(difficultyLabelKey(bot.difficulty));
  const dot = team ? box.nameSize * TEAM_DOT : 0;
  const under = (
    <Animated.View style={[StyleSheet.absoluteFill, words]} {...a11yHidden(!!bot)}>
      <View style={{ position: "absolute", top: box.nameY, left: (w - nameRoom) / 2, width: nameRoom, alignItems: "center" }}>
        <View style={styles.named}>
          {team && <TeamDot team={team} size={dot} />}
          <PortraitName name={called} among={names} room={nameRoom - 2 * dot} k={box.nameSize / UNDER_FRAME.name} />
        </View>
      </View>
      {bot && (
        <Animated.View style={[{ position: "absolute", left: 0, right: 0, top: box.keyY, height: box.keyH }, sunk]}>
          <Slab of="ivory" k={Math.max(1, k)} style={[styles.key, { gap: 5 * k }]}>
            {set.pips && <Pips difficulty={bot.difficulty} k={Math.max(1, k)} />}
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.level, { fontSize: set.level }]}>
              {level}
            </Text>
          </Slab>
        </Animated.View>
      )}
    </Animated.View>
  );
  const portrait = (
    <Portrait
      name={player.name}
      look={look}
      w={w}
      difficulty={bot?.difficulty}
      attention={attention}
      frameStyle={hero ? frame : undefined}
      figureStyle={hero ? figure : undefined}
      double={
        hero
          ? {
              picture: (
                <Animated.View style={[StyleSheet.absoluteFill, big]}>
                  <Picture source={MODE_OBJECT.offline()} style={absoluteBox(HERO_BOX, w)} />
                </Animated.View>
              ),
            }
          : undefined
      }
    />
  );
  const size = { width: w, height: box.keyY + box.keyH };
  const next = bot && BOT_PERSONALITIES[(BOT_PERSONALITIES.findIndex((p) => p.id === bot.id) + 1) % BOT_PERSONALITIES.length];
  return (
    <Animated.View testID="room-place" style={[styles.seat, size, { zIndex: !flight ? SEATS - slot : hero ? SEATS + 1 : SEATS - slot, transformOrigin: [w / 2, (w * CARD_TALL) / 2, 0] }, place]} {...a11yHidden(leaving)}>
      {bot && next ? (
        <Pressable
          testID="room-bot"
          onPressIn={sink.onPressIn}
          onPressOut={sink.onPressOut}
          onPress={() => {
            uiFeedback("selection");
            onPersonality(next.id);
          }}
          disabled={leaving}
          accessibilityLabel={[t("lobby.difficultyA11yLabel", { name: player.name, difficulty: level ?? "" }), team && t("lobby.team", { team })].filter(Boolean).join(". ")}
          {...a11yState({ role: "button", disabled: leaving })}
          style={[styles.bot, size]}
        >
          {portrait}
          {under}
        </Pressable>
      ) : (
        <View style={size} {...a11yGroup([called, team && t("lobby.team", { team })].filter(Boolean).join(". "))}>
          {portrait}
          <View style={StyleSheet.absoluteFill} {...a11yHidden()}>{under}</View>
        </View>
      )}
    </Animated.View>
  );
}

/** Everyone who will sit at this table, framed and side by side; a bot is pressed to make it play better or worse. */
export function Seats({
  me,
  players,
  gameMode,
  layout,
  home,
  onPersonality,
}: {
  /** What the first seat is called where its player gave no name. */
  me?: string;
  players: readonly PlayerSetupConfig[];
  gameMode: GameMode;
  layout: RowLayout;
  /** Where they come from while the camera is on its way. */
  home: SeatsFrom | null;
  onPersonality: (seat: number, id: BotPersonalityId) => void;
}) {
  const { t } = useTranslation();
  const { k, places: box } = layout;
  const flight = useFlight();
  const [held, setHeld] = useState(players);
  const [first] = useState(players.length);
  const [joined, setJoined] = useState(false);
  const [attention, setAttention] = useState(0);
  if (held !== players && players.length >= held.length) {
    setHeld(players);
    if (players.length > held.length) {
      setAttention(attention + 1);
      setJoined(true);
    }
  }
  const cast = players.length < held.length ? [...players, ...held.slice(players.length)] : players;
  const names = cast.map(({ name }, seat) => (seat === 0 && me) || name);
  const teams = gameMode === "teams";
  const count = players.length;
  const slotOf = (seat: number) => (teams ? TEAM_SLOTS[seat] : seat);
  const atOf = (seat: number) => placeAt(layout, slotOf(seat), count, teams);
  const chosen = useChosenFigures();
  const looks = [...looksAt(players, chosen), ...looksAt(cast, chosen).slice(count)];
  useStandsHere(players.map((_, seat) => {
    const { x, y } = atOf(seat);
    return { x: x - box.w / 2, y, w: box.w };
  }));
  const hero = home?.hero ? heroSeat(looks) : -1;
  const words = wordsIn(box, k, BOT_PERSONALITIES.map(({ difficulty }) => t(difficultyLabelKey(difficulty))));
  return (
    <>
      <SeatsLabel flight={flight}>
        {teams && [0, 1].map((pair) => <PairTray key={pair} own={pair === 0} box={pairBox(layout, pair, count, players.some(({ type }) => type === "bot"))} k={k} />)}
      </SeatsLabel>
      {cast.map((player, seat) => (
        <SeatBody
          key={seat}
          seat={seat}
          called={names[seat]}
          names={names}
          player={player}
          look={looks[seat]}
          hero={seat === hero}
          box={box}
          nameRoom={teams ? pairNameRoom(layout) : box.w + box.gap - NAME_APART}
          k={k}
          at={atOf(seat)}
          slot={slotOf(seat)}
          team={teamForSeat(seat, count, gameMode) ?? undefined}
          from={atOf(Math.max(0, seat - 1)).x}
          seated={!!flight || (!joined && seat < first)}
          leaving={seat >= count}
          words={words}
          onLeft={() => setHeld(players)}
          attention={seat === count - 1 ? 0 : attention}
          onPersonality={(id) => onPersonality(seat, id)}
          flight={flight}
          home={home}
        />
      ))}
    </>
  );
}

function SeatsLabel({ flight, children }: { flight: Flight | null; children: React.ReactNode }) {
  const gone = useLeft();
  const words = useAnimatedStyle(() => ({ opacity: flight ? beatAt("words", flight.clock.get(), flight.heading.get()) : gone ? 1 - gone.get() : 1 }));
  return (
    <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, words]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  seat: { position: "absolute", left: 0, top: 0 },
  bot: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  named: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  key: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  level: { fontFamily: Font.small, color: Enamel.ivory.ink },
  pips: { flexDirection: "row", alignItems: "flex-end" },
  team: { position: "absolute", flexDirection: "row", alignItems: "center" },
});
