import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import Animated, { useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CARD_TALL, ownFace, type HomeLayout } from "@/components/homeCardField";
import { fitSize, nameFit } from "@/components/nameFit";
import { MODE_OBJECT } from "@/components/ModeObject";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { FIGURE_AT, Portrait } from "@/components/parts/Portrait";
import { figuresAt, TEAM_SLOTS, type Figure } from "@/components/parts/figureModel";
import { useSink } from "@/components/parts/press";
import { Slab } from "@/components/parts/Slab";
import { TrackLabel } from "@/components/parts/Track";
import { useLeft, useStandsHere } from "@/components/rooms/leaving";
import { useFlight } from "@/components/rooms/Arriving";
import { PairTray } from "@/components/rooms/PairTray";
import { FreePlace } from "@/components/rooms/SunkPlace";
import { useLane } from "@/components/rooms/useLane";
import type { TableDraft } from "@/components/rooms/useTableSetup";
import { SEATS, seatX, type SeatsBox } from "@/components/rooms/roomLayout";
import type { PlayerSetupConfig } from "@/context/GameContext";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { BOT_PERSONALITIES, difficultyLabelKey, getBotPersonality, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { teamForSeat, type BotDifficulty, type GameMode } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Font, Motion, pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { clamp01, mix } from "@/lib/timeline/easing";
import { absoluteBox } from "@/components/boxStyle";

const LEADING = 1.25;
const PERSPECTIVE = 7;
const TRAY_IN = 6;

/** Where home has what flies: the big figure on the front card, and the player's own face among the links. */
export interface SeatsFrom {
  home: HomeLayout;
  /** The front card's object is a player, so it stays in sight all the way and becomes the bot in its hat. */
  hero: boolean;
  /** Home shows the player's own face. A guest has none there, and is dealt with the others. */
  face: boolean;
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
        <View key={h} style={{ width: 4 * k, height: h * k, borderRadius: 1.5 * k, backgroundColor: Enamel.slab.ink, opacity: i < LIT[difficulty] ? 1 : 0.28 }} />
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

/** A name's box: the portrait's width and what is between it and the next. */
const NAME_APART = 2;
const nameRoom = ({ w, gap }: SeatsBox) => w + gap - NAME_APART;

function wordsIn({ w }: SeatsBox, k: number, levels: readonly string[]): SeatWords {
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
const looksAt = (seats: readonly PlayerSetupConfig[]) => {
  const guest = seats.filter(({ type }) => type === "human").length > 1;
  return figuresAt(seats.map(({ name, type }) => ({ name, type, guest: guest && type === "human" })));
};
export const hasJester = ({ players }: TableDraft): boolean => heroSeat(looksAt(players)) >= 0;

interface SeatProps {
  /** What it is called here. */
  called: string;
  seat: number;
  player: PlayerSetupConfig;
  look: Figure;
  /** It is the figure on home's front card. */
  hero: boolean;
  box: SeatsBox;
  k: number;
  /** The middle of its place along the line. */
  x: number;
  slot: number;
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

function SeatBody({ seat, called, player, look, hero, box, k, x, slot, from, seated, leaving, onLeft, attention, words: set, onPersonality, flight, home }: SeatProps & { flight: Flight | null; home: SeatsFrom | null }) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { w, y } = box;
  const still = seated || reduceMotion;
  const { x: lane, words: worded } = useLane({ x, y }, still ? x : from);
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

  const beat = `seat${seat}` as Beat;
  const front = home?.home.cards;
  const face = home && ownFace(home.home);
  const mine = seat === 0 && !!home?.face;
  const place = useAnimatedStyle(() => {
    const on = here.get();
    let cx = lane.get();
    let cy = y + (w * CARD_TALL) / 2;
    let size = mix(0.86, 1, on);
    let ry = 0;
    let rz = (1 - on) * 10;
    let opacity = clamp01(on * 2.4);
    if (flight && front && face) {
      const clock = flight.clock.get();
      const heading = flight.heading.get();
      const e = beatAt(beat, clock, heading);
      const hop = Math.sin(Math.PI * clamp01(e));
      const start = front.places[0];
      if (mine) {
        cx = mix(face.x, cx, e);
        cy = mix(face.y, cy, e) - hop * 34 * k;
        size = mix(face.w / w, size, e);
        ry = (1 - e) * -14 + hop * 40;
        rz = (1 - e) * -3 - hop * 12;
        opacity = clamp01(e * 9);
      } else {
        const swell = 1 + 0.22 * Math.sin(Math.PI * Math.min(1, beatAt("dolly", clock, heading) * 1.25));
        cx = mix(start.x, cx, e);
        cy = mix(start.y, cy, e) + (hero ? hop * 8 : -hop * 20) * k;
        size = mix((front.w / w) * (hero ? swell : DEALT_FROM), size, e);
        ry = (1 - e) * start.ry - (hero ? hop * 18 : 0);
        rz = hero ? 0 : hop * 10;
        if (!hero) {
          // Turned from its edge to its face, never faded: nothing may be seen through anything else.
          ry += (1 - Math.min(1, Math.max(0, e) * 2.4)) * EDGE_ON;
          opacity = e > 0.001 ? 1 : 0;
        }
      }
    }
    return {
      opacity,
      transform: [{ translateX: cx - w / 2 }, { translateY: cy - (w * CARD_TALL) / 2 }, { perspective: w * PERSPECTIVE }, { rotateZ: `${rz}deg` }, { rotateY: `${ry}deg` }, { scale: size }],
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
    return { opacity: e > 0.001 ? 1 : 0, transform: [{ perspective: w * PERSPECTIVE }, { rotateY: `${(1 - e) * -EDGE_ON}deg` }] };
  });
  const figure = useAnimatedStyle(() => {
    const e = flight && hero ? beatAt(beat, flight.clock.get(), flight.heading.get()) : 1;
    return {
      transform: [{ translateX: mix(HERO_AT.x, 0, e) * w }, { translateY: mix(HERO_AT.y, FIGURE_AT.y, e) * w }, { scale: mix(HERO_AT.scale, FIGURE_AT.scale, e) }],
    };
  });
  const turned = (e: number) => {
    "worklet";
    return clamp01((e - 0.55) / 0.15);
  };
  const big = useAnimatedStyle(() => ({ opacity: flight && hero ? 1 - turned(beatAt(beat, flight.clock.get(), flight.heading.get())) : 0 }));

  const level = bot && t(difficultyLabelKey(bot.difficulty));
  const under = (
    <Animated.View style={[StyleSheet.absoluteFill, words]} {...a11yHidden(!!bot)}>
      <View style={{ position: "absolute", top: box.nameY - box.nameSize * 0.07, left: (w - nameRoom(box)) / 2, width: nameRoom(box) }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.name, { fontSize: nameFit(called, nameRoom(box), box.nameSize), lineHeight: box.nameSize * LEADING }]}>
          {called}
        </Text>
      </View>
      {bot && (
        <Animated.View style={[{ position: "absolute", left: 0, right: 0, top: box.keyY, height: box.keyH }, sunk]}>
          <Slab k={k} corner={10} style={[styles.key, { gap: 5 * k }]}>
            {set.pips && <Pips difficulty={bot.difficulty} k={Math.max(1, k)} />}
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.level, { fontSize: set.level }]}>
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
    <Animated.View testID="room-place" style={[styles.seat, size, { zIndex: !flight ? SEATS - slot : hero ? SEATS + 1 : seat === 0 && !mine ? 0 : SEATS - slot, transformOrigin: [w / 2, (w * CARD_TALL) / 2, 0] }, place]} {...a11yHidden(leaving)}>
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
          accessibilityLabel={t("lobby.difficultyA11yLabel", { name: player.name, difficulty: level ?? "" })}
          {...a11yState({ role: "button", disabled: leaving })}
          style={[styles.bot, size]}
        >
          {portrait}
          {under}
        </Pressable>
      ) : (
        <View style={size} {...a11yGroup(called)}>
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
  box,
  k,
  home,
  onPersonality,
  onCount,
}: {
  /** What the first seat is called where its player gave no name. */
  me?: string;
  players: readonly PlayerSetupConfig[];
  gameMode: GameMode;
  box: SeatsBox;
  k: number;
  /** Where they come from while the camera is on its way. */
  home: SeatsFrom | null;
  onPersonality: (seat: number, id: BotPersonalityId) => void;
  onCount: (count: number) => void;
}) {
  const { t } = useTranslation();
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
  const teams = gameMode === "teams";
  const count = players.length;
  const slotOf = (seat: number) => (teams ? TEAM_SLOTS[seat] : seat);
  const xOf = (seat: number) => seatX(box, slotOf(seat), teams);
  const inset = Math.min(TRAY_IN * k, box.gap * 0.3);
  const looks = [...looksAt(players), ...looksAt(cast).slice(count)];
  useStandsHere(players.map((_, seat) => ({ x: xOf(seat) - box.w / 2, y: box.y, w: box.w })));
  const hero = home?.hero ? heroSeat(looks) : -1;
  const words = wordsIn(box, k, BOT_PERSONALITIES.map(({ difficulty }) => t(difficultyLabelKey(difficulty))));
  return (
    <>
      <SeatsLabel flight={flight}>
        {teams ? (
          [0, 1].map((seat) => (
            <PairTray
              key={seat}
              own={seat === 0}
              box={{ x: xOf(seat) - box.w / 2 - inset, y: box.labelY - inset, w: seatX(box, 1, true) - seatX(box, 0, true) + box.w + 2 * inset, h: box.y + box.keyY + box.keyH - box.labelY + 2 * inset }}
              name={t("lobby.team", { team: teamForSeat(seat, count, gameMode) ?? "A" })}
              nameY={inset}
              k={k}
            />
          ))
        ) : (
          <TrackLabel k={k} style={[styles.team, { left: box.x, top: box.labelY }]}>
            {t("lobby.playersLabel")}
          </TrackLabel>
        )}
        {Array.from({ length: SEATS - count }, (_, i) => count + i).map((seat) => (
          <EmptyPlace key={seat} seat={seat} x={xOf(seat)} box={box} label={t("lobby.playerCountOptionA11yLabel", { n: seat + 1 })} onPress={() => onCount(seat + 1)} />
        ))}
      </SeatsLabel>
      {cast.map((player, seat) => (
        <SeatBody
          key={seat}
          seat={seat}
          called={(seat === 0 && me) || player.name}
          player={player}
          look={looks[seat]}
          hero={seat === hero}
          box={box}
          k={k}
          x={xOf(seat)}
          slot={slotOf(seat)}
          from={seat === 0 ? xOf(0) : xOf(seat - 1)}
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

/** A place nobody has taken. Pressing it deals somebody in. */
function EmptyPlace({ x, seat, box: { w, y }, label, onPress }: { x: number; seat: number; box: SeatsBox; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        uiFeedback("selection");
        onPress();
      }}
      accessibilityLabel={label}
      {...a11yState({ role: "button" })}
      style={pressDim([styles.empty, { left: x - w / 2, top: y, width: w, height: w * CARD_TALL }])}
    >
      <FreePlace w={w} seat={seat} />
    </Pressable>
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
  empty: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, position: "absolute" },
  name: { textAlign: "center", fontFamily: Font.title, color: Enamel.slab.ink },
  key: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  level: { fontFamily: Font.small, color: Enamel.slab.ink },
  pips: { flexDirection: "row", alignItems: "flex-end" },
  team: { position: "absolute", flexDirection: "row", alignItems: "center" },
});
