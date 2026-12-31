import React, { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { InsideFades, SLAB_FADE_H } from "@/components/BackdropFade";
import { CARD_H, CARD_W, FIELD_SCALE } from "@/components/cardFaceModel";
import { CardView, HeldCardArt, useWarmCardArt } from "@/components/CardView";
import { figuresAt } from "@/components/parts/figureModel";
import { NONE_CHOSEN } from "@/shared/figure";
import { GoldButton, KEY_CORNER } from "@/components/parts/GoldButton";
import { Slab } from "@/components/parts/Slab";
import { Mark } from "@/components/parts/Note";
import { fanPoint, heldCardH } from "@/components/fanGeometry";
import { REFAN_EASING } from "@/components/table/hand";
import { PassaButton } from "@/components/table/actions";
import { useCountdown } from "@/components/table/countdown";
import { installInputStyles } from "@/components/table/inputStyles";
import { KeyClock } from "@/components/table/keyClock";
import { WindowTurnChip } from "@/components/table/notices/hud";
import { OpponentSeat } from "@/components/table/seats";
import type { TakenBy } from "@/components/table/trick";
import { useLamps } from "@/components/table/lamps";
import { TableLamps } from "@/components/table/tableLamps";
import { TablePicture } from "@/components/table/tablePicture";
import { NO_LANDING, type LandingSignal } from "@/components/table/useFlightClock";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { useMoreBelow } from "@/components/useMoreBelow";
import { TutorialCard } from "@/components/TutorialCard";
import { LEFT, LessonPile, type Felt } from "@/components/tutorial/LessonPile";
import { stageLayout, type Held, type StageLayout } from "@/components/tutorial/stageLayout";
import { type Rect } from "@/components/tableLayout";
import { A11yStatus, a11yHidden, a11yToolbar } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import type { Card, Player } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { clipOverflow, evenLines } from "@/lib/platform";
import { Enamel, Font, Motion, motionMs, Spacing } from "@/lib/theme";
import { clamp01 } from "@/lib/timeline/easing";
import { boxStyle } from "@/components/boxStyle";
import { fitSize } from "@/components/nameFit";
import { evenly } from "@/lib/evenly";

const DEA: Player = { id: "dea", name: "Dea", hand: [], type: "bot" };
const DEA_LOOK = figuresAt([DEA], NONE_CHOSEN)[0];
const SIDE = "left";
const UNLIT = { opacity: 0 };
const WORDS = 16;
const LEADING = 1.2;
const KEY_WORD = 19;
/** A letter's share of its size, and what a key keeps clear at either side of its word. */
const LETTER = 0.66;
const KEY_PAD = 8;
const KEY_WORD_LEAST = 12;
/** The last of a given card's way, over which the hand it goes to takes it in. */
const TAKEN_FROM = 0.2;
/** Between two cards of a hand as it comes. */
const DEALT_APART = 18;

/** What the lesson has to say now: one thing at a time. */
export interface Said {
  text: string;
  /** `other`: a play the table would take, though not the one that is asked for. */
  tone: "asks" | "right" | "other" | "wrong";
  /** What it is about is still on its way to the cloth. */
  waits?: boolean;
}

export interface StageKey {
  text: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The step's own answer brings its feedback. */
  silent?: boolean;
}

interface StageHand {
  cards: readonly Card[];
  selected: ReadonlySet<string>;
  label: string;
  marked?: readonly string[];
  receivedId?: string;
  locked: boolean;
  onPress: (card: Card) => void;
}


/** A card on its way from one hand to the other, gone when it gets there. */
function Taken({ from, style, children }: { from: { dx: number; dy: number; scale: number }; style: object; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) at.set(withSpring(1, Motion.spring.dealt));
  }, [at, reduceMotion]);
  const flying = useAnimatedStyle(() => {
    const left = 1 - at.get();
    return { opacity: clamp01(left / TAKEN_FROM), transform: [{ translateX: from.dx * left }, { translateY: from.dy * left }, ...evenly(1 + (from.scale - 1) * left)] };
  });
  return <Animated.View style={[styles.at, style, flying]}>{children}</Animated.View>;
}

/** A card where the hand holds it, which it goes to as the hand closes up. */
function Holding({ testID, at, children }: { testID: string; at: Held; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const x = useOwnedValue(at.x);
  const y = useOwnedValue(at.y);
  const rot = useOwnedValue(at.rot);
  useEffect(() => {
    const goes = { duration: motionMs("refan", reduceMotion), easing: REFAN_EASING, reduceMotion: ReduceMotion.Never };
    x.set(withTiming(at.x, goes));
    y.set(withTiming(at.y, goes));
    rot.set(withTiming(at.rot, goes));
  }, [x, y, rot, at.x, at.y, at.rot, reduceMotion]);
  const held = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { rotate: `${rot.get()}deg` }] }));
  return <Animated.View testID={testID} pointerEvents="box-none" style={[styles.at, styles.corner, held]}>{children}</Animated.View>;
}

/** The lesson's one sentence: what to do, or how it went. */
function Words({ said, landing, layout: { words, k } }: { said: Said; landing: SharedValue<LandingSignal>; layout: StageLayout }) {
  const { waits = false } = said;
  const asked = useSharedValue(-1);
  useLayoutEffect(() => asked.set(landing.get().seq), [asked, landing]);
  const shown = useAnimatedStyle(() => ({ opacity: !waits || (asked.get() >= 0 && landing.get().seq > asked.get()) ? 1 : 0 }));
  const answer = said.tone !== "asks";
  const { hasPast, hasMore, scroller } = useMoreBelow(SLAB_FADE_H);
  const size = WORDS * Math.max(1, k);
  return (
    <Animated.View pointerEvents="box-none" style={[styles.at, styles.words, { left: words.x, width: words.w, bottom: words.bottom }, shown]}>
      <Slab k={k} style={[styles.plate, { gap: Spacing.sm * k, paddingHorizontal: Spacing.md * k, paddingVertical: Spacing.xs * k }]}>
        {said.tone === "right" && <Mark of="done" />}
        {said.tone === "wrong" && <Mark of="failed" />}
        <View style={[styles.lines, { maxHeight: words.most }]} {...a11yHidden()}>
          <ScrollView testID={answer ? "tutorial-answer" : "tutorial-asks"} {...scroller}>
            <Text textBreakStrategy="balanced" style={[styles.said, evenLines, { fontSize: size, lineHeight: size * LEADING }]}>{said.text}</Text>
          </ScrollView>
          <InsideFades hasPast={hasPast} hasMore={hasMore} />
        </View>
      </Slab>
    </Animated.View>
  );
}

/** The viewer's own clock as the table runs it, round and round its key. */
function TurnClock({ box, k, seconds }: { box: Rect; k: number; seconds: number }) {
  const { t } = useTranslation();
  const [run, setRun] = useState(0);
  const countdown = useCountdown({ seconds, resetKey: String(run), running: true, onExpire: () => setRun((n) => n + 1) });
  return (
    <>
      <KeyClock clock={countdown} timed width={box.w} height={box.h} corner={KEY_CORNER * k} scale={k} />
      <View style={styles.at}>
        <WindowTurnChip countdown={countdown} active scale={k} room={box.w} spokenSeat={t("gameTable.a11yYourTurn")} />
      </View>
    </>
  );
}

function PlayKey({ box, k, clockSeconds, action }: { box: Rect; k: number; clockSeconds?: number; action: StageKey }) {
  const size = fitSize(action.text.length, box.w - KEY_PAD * k, { letter: LETTER, least: KEY_WORD_LEAST, full: KEY_WORD * k });
  return (
    <View style={[styles.at, boxStyle(box)]}>
      {clockSeconds !== undefined && <TurnClock box={box} k={k} seconds={clockSeconds} />}
      <GoldButton text={action.text} label={action.label} size={size} k={k} disabled={action.disabled} feedback={action.silent ? null : "light"} onPress={action.onPress} style={styles.fill} />
    </View>
  );
}

/** The table's own PASSA: alive, and the only move, where nothing in hand goes. */
function PassKey({ box, k, action }: { box: Rect; k: number; action: StageKey }) {
  const still = useSharedValue(0);
  const alive = !action.disabled;
  return (
    <View style={[styles.at, boxStyle(box)]}>
      <PassaButton canPass={alive} onlyMove={alive} answers={alive} rejectX={still} flashStyle={UNLIT} onPress={action.onPress} a11yLabel={action.label} size={box.h} width={box.w} scale={k} />
    </View>
  );
}

/** The lesson on the table it is about: the opponent, the pile, what is said, the hand, and the two keys at their places. */
export function TutorialStage({
  header,
  said,
  held,
  passed,
  won,
  felt: lies,
  played,
  given,
  hand,
  clockSeconds,
  play,
  pass,
  onGoOn,
}: {
  header: ReactNode;
  said: Said;
  /** How many cards the opponent holds. */
  held: number;
  /** The opponent has passed. */
  passed: boolean;
  /** Which move of the lesson gave the opponent a trick; 0 for none. */
  won: number;
  felt: Felt;
  /** What has just been played out of the hand. */
  played: readonly Card[];
  /** The card handed to the opponent. */
  given?: Card;
  hand: StageHand;
  clockSeconds?: number;
  play: StageKey;
  pass?: StageKey;
  /** Given while the lesson would go on by itself: a touch anywhere goes on at once. */
  onGoOn?: () => void;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const landing = useSharedValue<LandingSignal>(NO_LANDING);
  const taken = useSharedValue<TakenBy | null>(null);
  useEffect(() => {
    taken.set(won === 0 ? null : { seat: LEFT, nth: won });
  }, [taken, won]);
  const lightOn = played.length > 0 ? null : "bottom";
  const lamps = useLamps(lightOn);
  useWarmCardArt();
  useEffect(installInputStyles, []);
  const layout = stageLayout(useOrientedWindow(), useSafeAreaInsets());
  const { k, lying, table, felt, seat, keys, header: head } = layout;
  const gone = new Set([...played, ...(given ? [given] : [])].map(({ id }) => id));
  const { cardW, cardH, lift, drawn, places } = layout.hand;
  const { cards } = hand;
  const full = places(cards.length);
  const rest = cards.filter(({ id }) => !gone.has(id));
  const closed = places(rest.length);
  const { x: pileX, y: pileY } = felt.anchors.pile;
  const cardOnFelt = CARD_H(felt.scale * FIELD_SCALE);
  const origins = new Map(cards.map(({ id }, i) => [id, { x: full[i].x + cardW / 2 - pileX, y: full[i].y + cardH / 2 - (hand.selected.has(id) ? lift : 0) - pileY, rot: full[i].rot, scale: cardH / cardOnFelt }]));
  const { x: fanX, y: fanY } = fanPoint({ dx: seat.at.x + seat.at.w / 2, dy: seat.at.y + seat.at.h / 2 }, SIDE, k, held);
  const takenH = heldCardH(SIDE, k);
  const takenAt = takenH / CARD_H(1);
  const from = given && origins.get(given.id);
  return (
    <View testID="menu-content" style={[StyleSheet.absoluteFill, styles.stage, clipOverflow]} role="main" onStartShouldSetResponder={() => onGoOn !== undefined} onResponderRelease={onGoOn}>
      {lying ? (
        <TablePicture rim={table.rim}>
          <TableLamps rim={table.rim} places={table.turnLight} lamps={lamps} on={lightOn} />
        </TablePicture>
      ) : (
        <RoomBackdrop />
      )}
      <HeldCardArt />
      <View style={[styles.at, { left: head.x, top: head.y, width: head.w }]}>{header}</View>
      <View pointerEvents="none" style={[styles.at, boxStyle(seat.at)]}>
        <OpponentSeat place={SIDE} at={seat.at} nameLine={seat.nameLine} markLine={seat.markLine} player={DEA} look={DEA_LOOK} isActive={false} cardCount={held} passed={passed} taken={taken} landing={landing} seat={LEFT} scale={k} />
      </View>
      <LessonPile table={felt} opponent={DEA} held={held} felt={lies} origins={origins} landing={landing} />
      {given && from && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
          <Taken from={{ dx: from.x + pileX - fanX, dy: from.y + pileY - fanY, scale: cardH / takenH }} style={{ left: fanX - CARD_W(takenAt) / 2, top: fanY - takenH / 2 }}>
            <CardView card={given} scale={takenAt} decorative />
          </Taken>
        </View>
      )}
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill} {...a11yToolbar(hand.label)}>
        {rest.map((card, i) => {
          const received = card.id === hand.receivedId;
          return (
            <Holding key={card.id} testID={`hand-card-${card.id}`} at={closed[i]}>
              <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(Motion.duration.travel).delay(i * DEALT_APART)} pointerEvents="box-none">
                <TutorialCard
                  testID={`tutorial-card-${card.id}`}
                  card={card}
                  scale={drawn}
                  lift={lift}
                  selected={hand.selected.has(card.id)}
                  received={received}
                  disabled={hand.locked || received}
                  onPress={received ? undefined : () => hand.onPress(card)}
                  marked={hand.marked?.includes(card.id)}
                />
              </Animated.View>
            </Holding>
          );
        })}
      </View>
      <Words key={said.text} said={said} landing={landing} layout={layout} />
      {pass && <PassKey box={keys.pass} k={k} action={pass} />}
      <PlayKey box={keys.play} k={k} clockSeconds={clockSeconds} action={play} />
      <A11yStatus label={said.text} role={said.tone === "wrong" ? "alert" : "text"} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { overflow: "hidden" },
  at: { position: "absolute" },
  fill: { flex: 1 },
  words: { alignItems: "center" },
  plate: { flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  lines: { flexGrow: 0, flexShrink: 1 },
  corner: { left: 0, top: 0 },
  said: { fontFamily: Font.title, color: Enamel.slab.ink, textAlign: "center" },
});
