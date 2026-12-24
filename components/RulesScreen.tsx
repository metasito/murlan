import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";
import { router } from "expo-router";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ReduceMotion,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Colors, Font, FontSize, IconSize, motionMs, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuLayout } from "@/components/MenuLayout";
import { NARROW_FROM, useAside } from "@/components/pageFrame";
import { useOrientedWindow } from "@/lib/device/orientation";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { CardFan, fanScale } from "@/components/CardFan";
import { CardView } from "@/components/CardView";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import { hasFinePointer, usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { dealCards, targetsFor, type Card, type CombinationType, type Rank, type Suit } from "@/lib/game/gameEngine";
import { a11yHidden, a11yState, a11yVeiled } from "@/lib/a11y";
import { comboName } from "@/lib/comboName";

interface FAQ {
  question: string;
  answer: string;
}

const FAQ_COUNT = 19;

/** What the heads-up deal leaves face down, from the deal itself rather than a
 *  number in the copy that a change to `HEADS_UP_HAND` would leave behind. */
const HEADS_UP_UNDEALT = dealCards(2).excluded.length;

/** Every ladder the copy lists, from the engine's, keyed `match2` … `short4`. */
const LADDERS = Object.fromEntries(
  (["match", "short"] as const).flatMap((length) =>
    [2, 3, 4].map((seats) => [`${length}${seats}`, targetsFor(seats, length).join(" → ")])
  )
);

/** Under the cards beside the slab: the way into the tutorial and what it is. */
const CTA_H = 112;
const STRENGTH_SCALE = 0.62;
const STRENGTH_LYING = 0.54;
const STRENGTH_ITEM_W = 56;
/** Two rows of five on a small phone lying down. */
const STRENGTH_FIFTH = "20%";
const COMBO_SCALE = 0.72;
/** A combination as it is held: how far each card's corner shows, how much it leans, and how much lower the outer ones hang. */
const FAN_STEP = 19;
const FAN_LEAN = 5;
const FAN_SAG = 1.6;
const FAN_DROP = 6;
const FAN_W = CARD_W(COMBO_SCALE) + 4 * FAN_STEP;
const FAQ_LINE = 20;

function useFaqs(): FAQ[] {
  const { t } = useTranslation();
  return React.useMemo(() => {
    const params = {
      undealt: HEADS_UP_UNDEALT,
      ...LADDERS,
      playOnline: t("quickmatch.title"),
      mode1v1: t("quickmatch.mode2Label"),
      modeTrio: t("quickmatch.modeTrioLabel"),
      mode4Free: t("quickmatch.mode4FreeLabel"),
      mode2v2: t("quickmatch.mode2v2Label"),
      nextRound: t("result.nextRound"),
      newMatch: t("result.newMatch"),
      ready: t("roundOverOverlay.nextRoundWaiting", { count: 2, total: 4 }),
      menu: t("result.home"),
      easy: t("bot.difficultyEasy"),
      normal: t("bot.difficultyNormal"),
      hard: t("bot.difficultyHard"),
    };
    return Array.from({ length: FAQ_COUNT }, (_, i) => {
      const n = i + 1;
      return { question: t(`rules.faq.q${n}` as TranslationKey), answer: t(`rules.faq.a${n}` as TranslationKey, params) };
    });
  }, [t]);
}

function FAQItem({ item, index }: { item: FAQ; index: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const height = useSharedValue(0);
  const opacity = useSharedValue(0);
  const contentHeight = useSharedValue(0);

  const toggleOpen = () => {
    const nextOpen = !open;
    const to = nextOpen ? 1 : 0;
    setOpen(nextOpen);
    height.value = withTiming(to, { duration: motionMs("travel", reduceMotion), reduceMotion: ReduceMotion.Never });
    opacity.value = withTiming(to, { duration: motionMs("shift", reduceMotion), reduceMotion: ReduceMotion.Never });
  };

  const measureAnswer = (e: LayoutChangeEvent) => {
    contentHeight.value = e.nativeEvent.layout.height;
  };

  const answerStyle = useAnimatedStyle(() => ({
    height: height.value * contentHeight.value,
    opacity: opacity.value,
    overflow: "hidden",
  }));

  return (
    <View style={styles.faqItem}>
      <Pressable
        onPress={toggleOpen}
        style={pressDim(styles.faqQuestion)}
        accessibilityLabel={item.question}
        {...a11yState({ role: "button", expanded: open })}
        hitSlop={Spacing.xs}
      >
        <Text style={styles.faqQuestionText} {...a11yHidden()}>{item.question}</Text>
        <Ionicons
          name={open ? "chevron-up-outline" : "chevron-down-outline"}
          size={IconSize.m}
          color={Colors.accentText}
          {...a11yHidden()}
        />
      </Pressable>
      <Animated.View testID={`faq-answer-${index}`} style={answerStyle} {...a11yVeiled(!open)}>
        <View
          style={styles.faqAnswerMeasure}
          onLayout={measureAnswer}
        >
          <Text style={styles.faqAnswer}>{item.answer}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

export function RulesScreen() {
  const { t } = useTranslation();
  const faqs = useFaqs();
  const { lying, w: asideW, h: asideH } = useAside();
  const { width: windowW } = useOrientedWindow();
  const inLine = lying && windowW >= NARROW_FROM;
  const itemW = lying && !inLine ? STRENGTH_FIFTH : STRENGTH_ITEM_W;
  const strengthScale = inLine ? STRENGTH_LYING : STRENGTH_SCALE;

  const strength: { card: Card; label: string }[] = [
    { card: card("joker_colored", null), label: t("rules.strengthJokerColored") },
    { card: card("joker_bw", null), label: t("rules.strengthJokerBlack") },
    { card: card("2", "hearts"), label: t("rules.strengthTwo") },
    { card: card("A", "spades"), label: t("cards.rankAce") },
    { card: card("K", "diamonds"), label: t("cards.rankKing") },
    { card: card("Q", "clubs"), label: t("cards.rankQueen") },
    { card: card("J", "hearts"), label: t("cards.rankJack") },
    { card: card("10", "spades"), label: t("rules.strengthTen") },
  ];
  const weakest = { card: card("3", "clubs"), label: t("rules.strengthThree") };

  const combos = [
    { type: "single" as const, desc: t("rules.comboSingleDesc") },
    { type: "pair" as const, desc: t("rules.comboPairDesc") },
    { type: "triple" as const, desc: t("rules.comboTripleDesc") },
    { type: "straight" as const, desc: t("rules.comboStraightDesc") },
    { type: "bomb" as const, desc: t("rules.comboBombDesc") },
    { type: "royal_straight" as const, desc: t("rules.comboRoyalDesc") },
  ];

  return (
    <MenuLayout
      header={<ScreenHeader title={t("rules.headerTitle")} />}
      aside={
        <View style={styles.aside}>
          {lying && <CardFan cards={STRONGEST_CARDS} scale={fanScale(asideW, asideH - CTA_H)} />}
          <MenuButton
            label={t("rules.startTutorial")}
            onPress={() => router.push("/tutorial")}
            accessibilityLabel={t("rules.startTutorialA11yLabel")}
            icon={<Ionicons name="school" size={IconSize.m} color={Colors.actionInk} />}
          />
          <Text style={styles.ctaNote}>{t("rules.startTutorialSubtitle")}</Text>
        </View>
      }
    >
      <View style={styles.contentWrapper}>
        <MenuCard title={t("rules.strengthSectionLabel")} padding="sm" style={styles.section}>
          <View style={[styles.strengthRow, inLine ? styles.strengthLine : lying && styles.strengthTwo]}>
            {strength.map((item) => (
              <StrengthCard key={item.card.id} {...item} scale={strengthScale} w={itemW} />
            ))}
            <View style={[styles.strengthGap, { width: itemW, height: CARD_H(strengthScale) }]} {...a11yHidden()}>
              <Ionicons name="ellipsis-horizontal-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
            </View>
            <StrengthCard {...weakest} scale={strengthScale} w={itemW} />
          </View>
        </MenuCard>

        <MenuCard title={t("rules.combosSectionLabel")} padding="sm" style={styles.section}>
          <View style={styles.combos}>
            {combos.map((c) => (
              <View key={c.type} style={styles.combo}>
                <ComboFan cards={COMBO_CARDS[c.type]} />
                <View style={styles.comboCopy}>
                  <Text style={styles.comboName}>{comboName(c.type, t)}</Text>
                  <Text style={styles.comboDesc}>{c.desc}</Text>
                </View>
              </View>
            ))}
          </View>
        </MenuCard>

        {hasFinePointer() && (
          <MenuCard title={t("rules.keyboardTitle")} padding="sm" style={styles.section}>
            <Text testID="rules-keyboard" style={styles.keyboardHelp}>{t("rules.keyboardBody")}</Text>
          </MenuCard>
        )}

        <MenuCard title={t("rules.faqSectionLabel")} padding="sm" style={styles.section}>
          {faqs.map((item, i) => (
            <FAQItem key={i} item={item} index={i} />
          ))}
        </MenuCard>
      </View>
    </MenuLayout>
  );
}

function card(rank: Rank, suit: Suit | null): Card {
  return { id: `${rank}_${suit ?? "joker"}`, rank, suit, isJoker: suit === null };
}

const run = (ranks: Rank[], suits: Suit[]): Card[] =>
  ranks.map((rank, i) => card(rank, suits[i % suits.length]));

const STRONGEST_CARDS: Card[] = [card("2", "hearts"), card("joker_bw", null), card("joker_colored", null)];

const COMBO_CARDS: Record<CombinationType, Card[]> = {
  single: run(["K"], ["spades"]),
  pair: run(["9", "9"], ["hearts", "clubs"]),
  triple: run(["7", "7", "7"], ["diamonds", "spades", "hearts"]),
  straight: run(["5", "6", "7", "8", "9"], ["clubs", "diamonds", "spades", "hearts"]),
  bomb: run(["Q", "Q", "Q", "Q"], ["spades", "hearts", "diamonds", "clubs"]),
  royal_straight: run(["9", "10", "J", "Q", "K"], ["hearts"]),
};

function StrengthCard({ card: c, label, scale, w }: { card: Card; label: string; scale: number; w: ViewStyle["width"] }) {
  return (
    <View style={[styles.strengthItem, { width: w }]}>
      <CardView card={c} scale={scale} decorative />
      <Text style={styles.strengthLabel} numberOfLines={2} adjustsFontSizeToFit>{label}</Text>
    </View>
  );
}

const held = (i: number, count: number): ViewStyle => {
  const off = i - (count - 1) / 2;
  return { left: (FAN_W - CARD_W(COMBO_SCALE)) / 2 + off * FAN_STEP, transform: [{ translateY: off * off * FAN_SAG }, { rotate: `${off * FAN_LEAN}deg` }] };
};

function ComboFan({ cards }: { cards: Card[] }) {
  return (
    <View style={styles.fan} {...a11yHidden()}>
      {cards.map((c, i) => (
        <View key={c.id} style={[styles.fanned, held(i, cards.length)]}>
          <CardView card={c} scale={COMBO_SCALE} compact decorative />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  contentWrapper: {
    width: "100%",
    maxWidth: 800,
    alignSelf: "center",
    gap: Spacing.lg,
  },
  section: { marginBottom: 0 },

  aside: { alignItems: "center", gap: Spacing.sm },
  ctaNote: { ...Type.body, textAlign: "center" },

  strengthRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "flex-start",
    columnGap: Spacing.xs,
    rowGap: Spacing.sm,
    padding: Spacing.xs,
  },
  strengthLine: { flexWrap: "nowrap" },
  strengthTwo: { columnGap: 0 },
  strengthItem: { flexShrink: 1, alignItems: "center", gap: Spacing.slim },
  strengthGap: { flexShrink: 1, alignItems: "center", justifyContent: "center" },
  strengthLabel: { ...Type.caption, color: Colors.textSecondary, textAlign: "center" },

  combos: { flexDirection: "row", flexWrap: "wrap", rowGap: Spacing.md, paddingVertical: Spacing.sm },
  combo: { width: "100%", flexDirection: "row", alignItems: "center", gap: Spacing.md, paddingHorizontal: Spacing.sm },
  fan: { width: FAN_W, height: CARD_H(COMBO_SCALE) + FAN_DROP * 2 },
  fanned: { position: "absolute", top: FAN_DROP },
  comboCopy: { flex: 1, gap: Spacing.xxs },
  comboName: {
    fontFamily: Font.title,
    fontSize: FontSize.lg,
    color: Colors.text,
  },
  comboDesc: { ...Type.body, lineHeight: FAQ_LINE },

  keyboardHelp: { ...Type.body, lineHeight: FAQ_LINE, padding: Spacing.sm },

  faqItem: { paddingHorizontal: Spacing.sm },
  faqQuestion: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET_MIN,
    gap: Spacing.cosy,
  },
  faqQuestionText: {
    flex: 1,
    fontFamily: Font.name,
    fontSize: FontSize.md,
    color: Colors.text,
    lineHeight: 20,
  },
  faqAnswerMeasure: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  faqAnswer: {
    fontFamily: Font.text,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
    paddingBottom: Spacing.wide,
  },
});
