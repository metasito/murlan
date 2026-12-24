import React, { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cardRadius } from "@/components/cardFaceModel";
import { CardView } from "@/components/CardView";
import { figureOf } from "@/components/parts/figureModel";
import { GoldButton, KEY_CORNER } from "@/components/parts/GoldButton";
import { Portrait } from "@/components/parts/Portrait";
import { Slab } from "@/components/parts/Slab";
import { useCountdown } from "@/components/table/countdown";
import { KeyClock } from "@/components/table/keyClock";
import { WindowTurnChip } from "@/components/table/notices/hud";
import { TablePicture, TurnLight } from "@/components/table/tablePicture";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { TutorialCard } from "@/components/TutorialCard";
import { LANDS, stageLayout, type StageLayout } from "@/components/tutorial/stageLayout";
import type { Rect } from "@/components/tableLayout";
import { A11yStatus, a11yGroup, a11yHidden, a11yToolbar } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import type { Card } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Enamel, Font, IconSize, Motion, Spacing, TABLE_FONT_SCALE_MAX, Type } from "@/lib/theme";

const DEA = "Dea";
const WORDS = 16;
const NOTE = 14;
const LEADING = 1.3;
const KEY_WORD = 19;
/** A letter's share of its size, and what a key keeps clear at either side of its word. */
const LETTER = 0.66;
const KEY_PAD = 8;
const KEY_WORD_LEAST = 12;
const MARK = 3;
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

const boxOf = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });

/** A card on its way from the hand to where it now lies. */
function Thrown({ from, style, children }: { from: { dx: number; dy: number; scale: number }; style: object; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) at.set(withSpring(1, Motion.spring.dealt));
  }, [at, reduceMotion]);
  const flying = useAnimatedStyle(() => {
    const left = 1 - at.get();
    return { transform: [{ translateX: from.dx * left }, { translateY: from.dy * left }, { scale: 1 + (from.scale - 1) * left }] };
  });
  return <Animated.View style={[styles.at, style, flying]}>{children}</Animated.View>;
}

function Play({ cards, layout, x, y, thrownFrom }: { cards: readonly Card[]; layout: StageLayout; x: number; y: number; thrownFrom?: { lefts: readonly number[] } }) {
  const { pile, hand } = layout;
  const step = pile.cardW * PILE_STEP;
  const first = x - (pile.cardW + step * (cards.length - 1)) / 2;
  return cards.map((card, i) => {
    const left = first + step * i;
    const place = { left, top: y };
    const face = <CardView card={card} scale={pile.drawn} decorative />;
    if (!thrownFrom) return <View key={card.id} style={[styles.at, place]}>{face}</View>;
    const from = { dx: thrownFrom.lefts[i] + hand.cardW / 2 - left - pile.cardW / 2, dy: hand.y + hand.cardH / 2 - y - pile.cardH / 2, scale: hand.cardW / pile.cardW };
    return <Thrown key={card.id} from={from} style={place}>{face}</Thrown>;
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
    <View pointerEvents="none" style={[styles.at, styles.words, { left: words.x, width: words.w, bottom: words.bottom }]}>
      <Slab k={k} style={[styles.plate, { gap: Spacing.sm * k, paddingHorizontal: Spacing.md * k, paddingVertical: Spacing.sm * k }]}>
        {answer && <Ionicons name={answer.icon} size={IconSize.l} color={answer.color} {...a11yHidden()} />}
        <View testID={answers ? "tutorial-answer" : undefined} style={styles.lines} {...(answers || staged ? a11yHidden() : null)}>
          <Text testID={staged ? "tutorial-staged" : undefined} maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={[styles.said, { fontSize: size, lineHeight: size * LEADING }, !answers && styles.asks, said.tone === "staged" && styles.ready, said.tone === "blocked" && styles.blocked]}>
            {said.text}
          </Text>
          {said.note ? (
            <Text maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={[styles.note, { fontSize: note, lineHeight: note * LEADING }]}>
              {said.note}
            </Text>
          ) : null}
        </View>
      </Slab>
    </View>
  );
}

function StageButton({ box, k, tone, action, children }: { box: Rect; k: number; tone?: "gold" | "red"; action: StageKey; children?: ReactNode }) {
  const size = Math.max(KEY_WORD_LEAST, Math.min(KEY_WORD * k, (box.w - KEY_PAD * k) / (action.text.length * LETTER)));
  return (
    <View style={[styles.at, boxOf(box)]}>
      {children}
      <GoldButton text={action.text} label={action.label} size={size} k={k} tone={tone} disabled={action.disabled} feedback={action.silent ? null : "light"} onPress={action.onPress} style={styles.fill} />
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

/** One step of the lesson, on the table it is about: the opponent, the pile, what is said, the hand, and the two keys at their places. */
export function TutorialStage({
  step,
  header,
  said,
  spoken,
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
  const { k, lying, table, opponent, keys, header: head } = layout;
  const called = NOTE * Math.max(1, k);
  const gone = new Set([...(played ?? []), ...(given ? [given] : [])].map(({ id }) => id));
  const lefts = layout.hand.lefts(hand?.cards.length ?? 0);
  const leftOf = (card: Card) => lefts[hand?.cards.findIndex(({ id }) => id === card.id) ?? 0];
  const over = pile ? { x: layout.pile.x + layout.pile.cardW * LANDS.x, y: layout.pile.y + layout.pile.cardH * LANDS.y } : layout.pile;
  return (
    <View testID="menu-content" style={StyleSheet.absoluteFill} role="main">
      {lying ? (
        <TablePicture rim={table.rim}>
          <TurnLight places={table.turnLight} on={played ? null : "bottom"} />
        </TablePicture>
      ) : (
        <RoomBackdrop />
      )}
      <View style={[styles.at, { left: head.x, top: head.y, width: head.w }]}>{header}</View>
      {(pile || hand) && (
        <View style={[styles.at, { left: opponent.x, top: opponent.y, width: opponent.w }]} {...a11yGroup(DEA)}>
          <Portrait name={DEA} look={figureOf(DEA)} w={opponent.w} />
          <Text numberOfLines={1} maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={[styles.name, { fontSize: called }]} {...a11yHidden()}>{DEA}</Text>
        </View>
      )}
      <Animated.View key={step} entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel)} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {pile && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yGroup(pile.label)}>
            <Play cards={pile.cards} layout={layout} x={layout.pile.x} y={layout.pile.y} />
          </View>
        )}
        {played && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
            <Play cards={played} layout={layout} x={over.x} y={over.y} thrownFrom={{ lefts: played.map(leftOf) }} />
          </View>
        )}
        {given && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
            <Play cards={[given]} layout={layout} x={opponent.x + opponent.w + layout.pile.cardW * (1 / 2 + PILE_STEP)} y={layout.pile.y} thrownFrom={{ lefts: [leftOf(given)] }} />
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
                    style={hand.marked?.includes(card.id) ? { borderRadius: cardRadius(layout.hand.cardW), boxShadow: `0px 0px 0px ${MARK}px ${Colors.mark}` } : undefined}
                  />
                </Animated.View>
              );
            })}
          </View>
        )}
      </Animated.View>
      {pass && <StageButton box={keys.pass} k={k} tone="red" action={pass} />}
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
      <Text numberOfLines={1} maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={[styles.received, { fontSize: size }]}>
        {t("tutorial.justReceived")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  fill: { flex: 1 },
  words: { alignItems: "center" },
  plate: { flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  lines: { flexShrink: 1, gap: Spacing.xxs },
  said: { fontFamily: Font.title, color: Enamel.slab.ink },
  note: { ...Type.body, color: Enamel.track.ink },
  asks: { textAlign: "center" },
  ready: { color: Colors.success },
  blocked: { color: Colors.dangerDim },
  name: { fontFamily: Font.title, color: Enamel.slab.ink, textAlign: "center", marginTop: Spacing.xs },
  received: { fontFamily: Font.small, color: Enamel.slab.ink, textAlign: "center" },
});
