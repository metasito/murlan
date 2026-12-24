import React, { useEffect, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import { CardView } from "@/components/CardView";
import { figureOf } from "@/components/parts/figureModel";
import { GoldButton, KEY_CORNER } from "@/components/parts/GoldButton";
import { Slab } from "@/components/parts/Slab";
import { fanPoint, heldCardH } from "@/components/fanGeometry";
import { PassaButton } from "@/components/table/actions";
import { useCountdown } from "@/components/table/countdown";
import { KeyClock } from "@/components/table/keyClock";
import { WindowTurnChip } from "@/components/table/notices/hud";
import { OpponentSeat } from "@/components/table/seats";
import { TablePicture, TurnLight } from "@/components/table/tablePicture";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { TutorialCard } from "@/components/TutorialCard";
import { LANDS, stageLayout, type StageLayout } from "@/components/tutorial/stageLayout";
import type { Rect } from "@/components/tableLayout";
import { A11yStatus, a11yGroup, a11yHidden, a11yToolbar } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import type { Card, Player } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Enamel, Font, IconSize, Motion, Spacing, Type } from "@/lib/theme";
import { clamp01 } from "@/lib/timeline/easing";
import { boxStyle } from "@/components/boxStyle";
import { fitSize } from "@/components/nameFit";

const DEA: Player = { id: "dea", name: "Dea", hand: [], type: "bot" };
const DEA_LOOK = figureOf(DEA.name);
const SIDE = "left";
const UNLIT = { opacity: 0 };
const WORDS = 16;
const NOTE = 14;
const LEADING = 1.3;
const KEY_WORD = 19;
/** A letter's share of its size, and what a key keeps clear at either side of its word. */
const LETTER = 0.66;
const KEY_PAD = 8;
const KEY_WORD_LEAST = 12;
/** The last of a given card's way, over which the hand it goes to takes it in. */
const TAKEN_FROM = 0.2;
/** Cards of one play overlap like this on the cloth. */
const PILE_STEP = 0.46;
const RECEIVED = { w: 110, up: 20 };

/** What the lesson has to say now: one thing at a time. */
export interface Said {
  text: string;
  /** A quieter line, once the step is done. */
  note?: string;
  tone: "asks" | "staged" | "blocked" | "right" | "wrong";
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


/** A card on its way to where it now lies, from one hand or, once the step has come in, the other. One that is `taken` is gone when it gets there. */
function Thrown({ from, waits = 0, taken = false, style, children }: { from: { dx: number; dy: number; scale: number }; waits?: number; taken?: boolean; style: object; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) at.set(withDelay(waits, withSpring(1, Motion.spring.dealt), ReduceMotion.System));
  }, [at, reduceMotion, waits]);
  const flying = useAnimatedStyle(() => {
    const left = 1 - at.get();
    return { opacity: taken ? clamp01(left / TAKEN_FROM) : 1, transform: [{ translateX: from.dx * left }, { translateY: from.dy * left }, { scale: 1 + (from.scale - 1) * left }] };
  });
  return <Animated.View style={[styles.at, style, flying]}>{children}</Animated.View>;
}

/** Where a card leaves a hand: its middle, and how high it is drawn there. */
interface Slot { x: number; y: number; h: number }

function Play({ cards, layout, x, y, thrownFrom, waits }: { cards: readonly Card[]; layout: StageLayout; x: number; y: number; thrownFrom: (card: Card) => Slot; waits?: number }) {
  const { pile } = layout;
  const step = pile.cardW * PILE_STEP;
  const first = x - (pile.cardW + step * (cards.length - 1)) / 2;
  return cards.map((card, i) => {
    const left = first + step * i;
    const slot = thrownFrom(card);
    const from = { dx: slot.x - left - pile.cardW / 2, dy: slot.y - y - pile.cardH / 2, scale: slot.h / pile.cardH };
    return (
      <Thrown key={card.id} from={from} waits={waits} style={{ left, top: y }}>
        <CardView card={card} scale={pile.drawn} decorative />
      </Thrown>
    );
  });
}

const TONES = {
  right: { icon: "checkmark-circle-outline", color: Colors.success },
  wrong: { icon: "close-circle-outline", color: Colors.dangerDim },
} as const;

/** The one plate over the hand: what to do, whether the chosen cards would go, or how it went. */
function Words({ said, layout: { words, k } }: { said: Said; layout: StageLayout }) {
  const answers = said.tone === "right" || said.tone === "wrong";
  const answer = answers ? TONES[said.tone as keyof typeof TONES] : null;
  const size = WORDS * Math.max(1, k);
  const note = NOTE * Math.max(1, k);
  const staged = said.tone === "staged" || said.tone === "blocked";
  return (
    <View pointerEvents="box-none" style={[styles.at, styles.words, { left: words.x, width: words.w, bottom: words.bottom }]}>
      <Slab k={k} style={[styles.plate, { gap: Spacing.sm * k, paddingHorizontal: Spacing.md * k, paddingVertical: Spacing.sm * k }]}>
        {answer && <Ionicons name={answer.icon} size={IconSize.l} color={answer.color} {...a11yHidden()} />}
        <ScrollView testID={answers ? "tutorial-answer" : undefined} style={[styles.lines, { maxHeight: words.most }]} contentContainerStyle={styles.lineGap} {...(answers || staged ? a11yHidden() : null)}>
          <Text testID={staged ? "tutorial-staged" : undefined} style={[styles.said, { fontSize: size, lineHeight: size * LEADING }, !answers && styles.asks, said.tone === "staged" && styles.ready, said.tone === "blocked" && styles.blocked]}>
            {said.text}
          </Text>
          {said.note ? (
            <Text style={[styles.note, { fontSize: note, lineHeight: note * LEADING }]}>
              {said.note}
            </Text>
          ) : null}
        </ScrollView>
      </Slab>
    </View>
  );
}

function StageButton({ box, k, action, children }: { box: Rect; k: number; action: StageKey; children?: ReactNode }) {
  const size = fitSize(action.text.length, box.w - KEY_PAD * k, { letter: LETTER, least: KEY_WORD_LEAST, full: KEY_WORD * k });
  return (
    <View style={[styles.at, boxStyle(box)]}>
      {children}
      <GoldButton text={action.text} label={action.label} size={size} k={k} disabled={action.disabled} feedback={action.silent ? null : "light"} onPress={action.onPress} style={styles.fill} />
    </View>
  );
}

/** The viewer's own clock as the table runs it, round and round its key. */
function ClockKey({ box, k, seconds, action }: { box: Rect; k: number; seconds: number; action: StageKey }) {
  const { t } = useTranslation();
  const [run, setRun] = useState(0);
  const countdown = useCountdown({ seconds, resetKey: String(run), running: true, onExpire: () => setRun((n) => n + 1) });
  return (
    <StageButton box={box} k={k} action={action}>
      <KeyClock clock={countdown} timed width={box.w} height={box.h} corner={KEY_CORNER * k} scale={k} />
      <View style={styles.at}>
        <WindowTurnChip countdown={countdown} active scale={k} room={box.w} chipText={null} spokenSeat={t("gameTable.a11yYourTurn")} />
      </View>
    </StageButton>
  );
}

/** The table's own PASSA: alive, and the only move, where nothing in hand goes. */
function PassKey({ box, k, action }: { box: Rect; k: number; action: StageKey }) {
  const still = useSharedValue(0);
  const alive = !action.disabled;
  return (
    <View style={[styles.at, boxStyle(box)]}>
      <PassaButton canPass={alive} onlyMove={alive} turn={alive} rejectX={still} flashStyle={UNLIT} onPress={action.onPress} a11yLabel={action.label} size={box.h} width={box.w} scale={k} />
    </View>
  );
}

/** One step of the lesson, on the table it is about: the opponent, the pile, what is said, the hand, and the two keys at their places. */
export function TutorialStage({
  step,
  header,
  said,
  spoken,
  held,
  passed,
  pile,
  played,
  given,
  hand,
  clockSeconds,
  play,
  pass,
}: {
  /** Another step deals its own cards. */
  step: string;
  header: ReactNode;
  said: Said;
  /** Read out when it changes: the answer, or what the chosen cards would do. */
  spoken: { text: string; alert: boolean };
  /** How many cards the opponent holds. */
  held: number;
  /** The opponent has passed. */
  passed: boolean;
  /** What the opponent has played, and how that is said. */
  pile?: { cards: readonly Card[]; label: string };
  /** What has been answered with. */
  played?: readonly Card[];
  /** The card handed to the opponent. */
  given?: Card;
  hand?: StageHand;
  clockSeconds?: number;
  play: StageKey;
  pass?: StageKey;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const layout = stageLayout(useOrientedWindow(), useSafeAreaInsets());
  const { k, lying, table, seat, keys, header: head } = layout;
  const gone = new Set([...(played ?? []), ...(given ? [given] : [])].map(({ id }) => id));
  const lefts = layout.hand.lefts(hand?.cards.length ?? 0);
  const mine = (card: Card): Slot => ({ x: lefts[hand?.cards.findIndex(({ id }) => id === card.id) ?? 0] + layout.hand.cardW / 2, y: layout.hand.y + layout.hand.cardH / 2, h: layout.hand.cardH });
  const { x: fanX, y: fanY } = fanPoint({ dx: seat.at.x + seat.at.w / 2, dy: seat.at.y + seat.at.h / 2 }, SIDE, k, held);
  const theirs: Slot = { x: fanX, y: fanY, h: heldCardH(SIDE, k) };
  const takenAt = theirs.h / CARD_H(1);
  const over = pile ? { x: layout.pile.x + layout.pile.cardW * LANDS.x, y: layout.pile.y + layout.pile.cardH * LANDS.y } : layout.pile;
  return (
    <View testID="menu-content" style={[StyleSheet.absoluteFill, styles.stage]} role="main">
      {lying ? (
        <TablePicture rim={table.rim}>
          <TurnLight places={table.turnLight} on={played ? null : "bottom"} />
        </TablePicture>
      ) : (
        <RoomBackdrop />
      )}
      <View style={[styles.at, { left: head.x, top: head.y, width: head.w }]}>{header}</View>
      <View pointerEvents="none" style={[styles.at, boxStyle(seat.at)]}>
        <OpponentSeat place={SIDE} at={seat.at} nameLine={seat.nameLine} markLine={seat.markLine} player={DEA} look={DEA_LOOK} isActive={false} cardCount={held} passed={passed} scale={k} />
      </View>
      <Animated.View key={step} entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel)} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {pile && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yGroup(pile.label)}>
            <Play cards={pile.cards} layout={layout} x={layout.pile.x} y={layout.pile.y} thrownFrom={() => theirs} waits={Motion.duration.travel} />
          </View>
        )}
        {played && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
            <Play cards={played} layout={layout} x={over.x} y={over.y} thrownFrom={mine} />
          </View>
        )}
        {given && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
            <Thrown taken from={{ dx: mine(given).x - theirs.x, dy: mine(given).y - theirs.y, scale: layout.hand.cardH / theirs.h }} style={{ left: theirs.x - CARD_W(takenAt) / 2, top: theirs.y - theirs.h / 2 }}>
              <CardView card={given} scale={takenAt} decorative />
            </Thrown>
          </View>
        )}
        <Words said={said} layout={layout} />
        {hand && (
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill} {...a11yToolbar(hand.label)}>
            {hand.cards.map((card, i) => {
              if (gone.has(card.id)) return null;
              const received = card.id === hand.receivedId;
              return (
                <Animated.View key={card.id} entering={reduceMotion ? undefined : FadeInDown.duration(Motion.duration.travel)} pointerEvents="box-none" style={[styles.at, { left: lefts[i], top: layout.hand.y }]}>
                  {received && <Received k={k} cardW={layout.hand.cardW} />}
                  <TutorialCard
                    testID={`tutorial-card-${card.id}`}
                    card={card}
                    scale={layout.hand.drawn}
                    selected={hand.selected.has(card.id)}
                    disabled={hand.locked || received}
                    onPress={received ? undefined : () => hand.onPress(card)}
                    marked={hand.marked?.includes(card.id)}
                  />
                </Animated.View>
              );
            })}
          </View>
        )}
      </Animated.View>
      {pass && <PassKey box={keys.pass} k={k} action={pass} />}
      {clockSeconds === undefined ? <StageButton box={keys.play} k={k} action={play} /> : <ClockKey box={keys.play} k={k} seconds={clockSeconds} action={play} />}
      <A11yStatus label={spoken.text} role={spoken.alert ? "alert" : "text"} />
    </View>
  );
}

function Received({ k, cardW }: { k: number; cardW: number }) {
  const { t } = useTranslation();
  const w = RECEIVED.w * Math.max(1, k);
  const size = NOTE * Math.max(1, k);
  return (
    <View style={[styles.at, { width: w, left: (cardW - w) / 2, top: -RECEIVED.up * k }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.received, { fontSize: size }]}>
        {t("tutorial.justReceived")}
      </Text>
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
  lineGap: { gap: Spacing.xxs },
  said: { fontFamily: Font.title, color: Enamel.slab.ink },
  note: { ...Type.body, color: Enamel.track.ink },
  asks: { textAlign: "center" },
  ready: { color: Colors.success },
  blocked: { color: Colors.dangerDim },
  received: { fontFamily: Font.small, color: Enamel.slab.ink, textAlign: "center" },
});
