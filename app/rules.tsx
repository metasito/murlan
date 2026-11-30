import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  type LayoutChangeEvent,
} from "react-native";
import { router } from "expo-router";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ReduceMotion,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Colors, FontSize, motionMs, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuLayout } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { CardView } from "@/components/CardView";
import { CARD_H } from "@/components/cardFaceModel";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useIsLandscape } from "@/lib/device/orientation";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { dealCards, type Card, type CombinationType, type Rank, type Suit } from "@/lib/game/gameEngine";
import { a11yHidden, a11yState, a11yVeiled } from "@/lib/a11y";
import { spokenComboName } from "@/lib/comboName";
import { Wordmark } from "@/components/Wordmark";

interface FAQ {
  question: string;
  answer: string;
}

const FAQ_COUNT = 18;

/** What the heads-up deal leaves face down, from the deal itself rather than a
 *  number in the copy that a change to `HEADS_UP_HAND` would leave behind. */
const HEADS_UP_UNDEALT = dealCards(2).excluded.length;

const CTA_ICON = 18;
const FAQ_ICON = 16;
const WORDMARK_W = 220;
const WORDMARK_W_LANDSCAPE = 170;
const CTA_MAX_W = 360;
const STRENGTH_SCALE = 0.62;
const STRENGTH_ITEM_W = 56;
const COMBO_SCALE = 0.5;
/** How much of each card the next one in a combo fan covers; the corner index stays clear. */
const FAN_OVERLAP = -18;
const FAN_W = 88;
const FAQ_LINE = 20;

function useFaqs(): FAQ[] {
  const { t } = useTranslation();
  return React.useMemo(
    () =>
      Array.from({ length: FAQ_COUNT }, (_, i) => {
        const n = i + 1;
        return {
          question: t(`rules.faq.q${n}` as TranslationKey),
          answer: t(`rules.faq.a${n}` as TranslationKey, { undealt: HEADS_UP_UNDEALT }),
        };
      }),
    [t]
  );
}

function FAQItem({ item, isLast, index }: { item: FAQ; isLast: boolean; index: number }) {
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
    <View style={[styles.faqItem, isLast && styles.faqItemLast]}>
      <Pressable
        onPress={toggleOpen}
        style={styles.faqQuestion}
        accessibilityLabel={item.question}
        {...a11yState({ role: "button", expanded: open })}
        hitSlop={Spacing.xs}
      >
        <Text style={styles.faqQuestionText} {...a11yHidden()}>{item.question}</Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={FAQ_ICON}
          color={Colors.gold}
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

export default function RulesScreen() {
  const { t } = useTranslation();
  const faqs = useFaqs();
  const isLandscape = useIsLandscape();

  const strength: { card: Card; label: string }[] = [
    { card: card("joker_colored", null), label: t("rules.strengthJokerColored") },
    { card: card("joker_bw", null), label: t("rules.strengthJokerBlack") },
    { card: card("2", "hearts"), label: t("rules.strengthTwo") },
    { card: card("A", "spades"), label: t("rules.strengthAce") },
    { card: card("K", "diamonds"), label: t("rules.strengthKing") },
    { card: card("Q", "clubs"), label: t("rules.strengthQueen") },
    { card: card("J", "hearts"), label: t("rules.strengthJack") },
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
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t("rules.headerTitle")} />

      <View style={styles.contentWrapper}>
        <View style={[styles.hero, isLandscape && styles.heroLandscape]}>
          <View style={styles.heroBrand}>
            <Wordmark width={isLandscape ? WORDMARK_W_LANDSCAPE : WORDMARK_W} />
            <Text style={styles.heroSubtitle}>{t("rules.heroSubtitle")}</Text>
          </View>
          <View style={[styles.heroCta, isLandscape && styles.heroCtaLandscape]}>
            <MenuButton
              label={t("rules.startTutorial")}
              onPress={() => router.push("/tutorial")}
              accessibilityLabel={t("rules.startTutorialA11yLabel")}
              icon={<Ionicons name="school" size={CTA_ICON} color={Colors.bg} />}
            />
            <Text style={styles.heroCtaNote}>{t("rules.startTutorialSubtitle")}</Text>
          </View>
        </View>

        <MenuCard title={t("rules.strengthSectionLabel")} padding="sm" style={styles.section}>
          {/* Bounded, or the row sizes to its cards and takes the page
              sideways with it instead of scrolling inside it: React Native
              defaults `flexShrink` to 0, so a child wider than its parent
              overflows rather than shrinking (`MenuLayout`'s `bounded` carries
              the same note). At 390 the content reached x=612. */}
          <ScrollView
            horizontal
            style={styles.strengthScroller}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strengthRow}
          >
            {strength.map((item) => (
              <StrengthCard key={item.card.id} {...item} />
            ))}
            <View style={styles.strengthGap} {...a11yHidden()}>
              <Ionicons name="ellipsis-horizontal" size={CTA_ICON} color={Colors.textMuted} {...a11yHidden()} />
            </View>
            <StrengthCard {...weakest} />
          </ScrollView>
        </MenuCard>

        <MenuCard title={t("rules.combosSectionLabel")} padding="sm" style={styles.section}>
          {combos.map((c, i) => (
            <View key={c.type} style={[styles.comboRow, i < combos.length - 1 && styles.divided]}>
              <ComboFan cards={COMBO_CARDS[c.type]} />
              <View style={styles.comboCopy}>
                <Text style={styles.comboName}>{spokenComboName(c.type, t)}</Text>
                <Text style={styles.comboDesc}>{c.desc}</Text>
              </View>
            </View>
          ))}
        </MenuCard>

        <MenuCard title={t("rules.faqSectionLabel")} padding="sm" style={styles.section}>
          {faqs.map((item, i) => (
            <FAQItem key={i} item={item} isLast={i === faqs.length - 1} index={i} />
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

const COMBO_CARDS: Record<CombinationType, Card[]> = {
  single: run(["K"], ["spades"]),
  pair: run(["9", "9"], ["hearts", "clubs"]),
  triple: run(["7", "7", "7"], ["diamonds", "spades", "hearts"]),
  straight: run(["5", "6", "7", "8", "9"], ["clubs", "diamonds", "spades", "hearts"]),
  bomb: run(["Q", "Q", "Q", "Q"], ["spades", "hearts", "diamonds", "clubs"]),
  royal_straight: run(["9", "10", "J", "Q", "K"], ["hearts"]),
};

function StrengthCard({ card: c, label }: { card: Card; label: string }) {
  return (
    <View style={styles.strengthItem}>
      <CardView card={c} scale={STRENGTH_SCALE} decorative />
      <Text style={styles.strengthLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function ComboFan({ cards }: { cards: Card[] }) {
  return (
    <View style={styles.fan} {...a11yHidden()}>
      {cards.map((c, i) => (
        <CardView key={c.id} card={c} scale={COMBO_SCALE} compact decorative style={i > 0 ? styles.fanOverlap : undefined} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  contentWrapper: {
    width: "100%",
    maxWidth: 800,
    alignSelf: "center",
    gap: Spacing.xl,
  },
  section: { marginBottom: 0 },

  hero: { alignItems: "center", gap: Spacing.roomy, paddingTop: Spacing.sm },
  heroLandscape: { flexDirection: "row", justifyContent: "center", gap: Spacing.xl, paddingTop: 0 },
  heroBrand: { alignItems: "center", gap: Spacing.slim },
  heroSubtitle: {
    fontFamily: "Inter_500Medium",
    fontSize: FontSize.xs,
    color: Colors.gold,
    letterSpacing: 3,
    textTransform: "uppercase",
  },
  heroCta: { width: "100%", maxWidth: CTA_MAX_W, alignItems: "center", gap: Spacing.xs },
  heroCtaLandscape: { flex: 1 },
  heroCtaNote: { ...Type.body, textAlign: "center" },

  strengthScroller: {
    width: "100%",
    flexGrow: 0,
    flexShrink: 1,
  },
  strengthRow: {
    alignItems: "flex-start",
    gap: Spacing.xs,
    padding: Spacing.xs,
  },
  strengthItem: { width: STRENGTH_ITEM_W, alignItems: "center", gap: Spacing.slim },
  strengthGap: { height: CARD_H(STRENGTH_SCALE), justifyContent: "center" },
  strengthLabel: { ...Type.caption, color: Colors.textSecondary, textAlign: "center" },

  comboRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingVertical: Spacing.cosy,
    paddingHorizontal: Spacing.sm,
  },
  divided: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  fan: { width: FAN_W, flexDirection: "row" },
  fanOverlap: { marginLeft: FAN_OVERLAP },
  comboCopy: { flex: 1, gap: Spacing.xxs },
  comboName: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.lg,
    color: Colors.text,
  },
  comboDesc: { ...Type.body, lineHeight: FAQ_LINE },

  faqItem: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    paddingHorizontal: Spacing.sm,
  },
  faqItemLast: {
    borderBottomWidth: 0,
  },
  faqQuestion: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Spacing.wide,
    minHeight: TOUCH_TARGET_MIN,
    gap: Spacing.cosy,
  },
  faqQuestionText: {
    flex: 1,
    fontFamily: "Rajdhani_600SemiBold",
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
    fontFamily: "Inter_400Regular",
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
    paddingBottom: Spacing.wide,
  },
});
