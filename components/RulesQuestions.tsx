import React, { useState } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Page } from "@/components/pageFrame";
import { ScrollPanel } from "@/components/ScrollPanel";
import { useTextRoom } from "@/components/textRoom";
import { a11yHidden, a11yState, a11yVeiled } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { Colors, Enamel, Font, FontSize, IconSize, motionMs, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

export interface Question {
  question: string;
  answer: string;
  /** What its answer is known by. */
  id: string;
}

const LINE = 20;
/** Of the page lying down, what the questions have beside the answer. */
const LIST = 0.43;
const ROW = { least: 46, pad: Spacing.sm };
/** How much of one more row the foot of the list shows: that is what says it goes on. */
const PEEK = 0.75;
/** On a page this tall the answer is set this large, as the board it stands on is. */
const ROOMY = 400;
const ANSWER_LARGE = 16;

/** The questions beside the answer to the one pressed: neither moves the other. */
export function QuestionsView({ page: { across, h }, questions }: { page: Page; questions: readonly Question[] }) {
  const [open, setOpen] = useState(0);
  const { question, answer, id } = questions[open];
  const roomy = h >= ROOMY;
  const room = h - ROW.pad;
  const rowH = room / (Math.max(1, Math.floor(room / (ROW.least * useTextRoom()) - PEEK)) + PEEK);
  return (
    <View style={[styles.split, { height: h }]}>
      <ScrollPanel testID="rules-questions" style={{ width: across * LIST }} within={styles.list} rowH={rowH}>
        {questions.map((item, i) => {
          const chosen = i === open;
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                uiFeedback("selection");
                setOpen(i);
              }}
              accessibilityLabel={item.question}
              {...a11yState({ role: "button", expanded: chosen })}
              style={pressDim([styles.row, { height: rowH }])}
            >
              <View style={[styles.rowFace, chosen && styles.chosen]}>
                <Text numberOfLines={2} style={[styles.asked, chosen && styles.askedNow]} {...a11yHidden()} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{item.question}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollPanel>
      <ScrollPanel key={id} style={styles.sheet} within={styles.told}>
        <Text accessibilityRole="header" style={styles.heading}>{question}</Text>
        <View testID={id}>
          <Text style={[styles.answer, roomy && styles.answerLarge]}>{answer}</Text>
        </View>
      </ScrollPanel>
    </View>
  );
}

/** One question of a list that is as wide as the page, with its answer opening under it. */
export function QuestionItem({ item }: { item: Question }) {
  const reduceMotion = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const height = useSharedValue(0);
  const opacity = useSharedValue(0);
  const contentHeight = useSharedValue(0);

  const toggleOpen = () => {
    const nextOpen = !open;
    const to = nextOpen ? 1 : 0;
    uiFeedback("selection");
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
    <View>
      <Pressable
        onPress={toggleOpen}
        style={pressDim(styles.question)}
        accessibilityLabel={item.question}
        {...a11yState({ role: "button", expanded: open })}
        hitSlop={Spacing.xs}
      >
        <Text style={[styles.asked, styles.fills]} {...a11yHidden()}>{item.question}</Text>
        <Ionicons
          name={open ? "chevron-up-outline" : "chevron-down-outline"}
          size={IconSize.m}
          color={Colors.accentText}
          {...a11yHidden()}
        />
      </Pressable>
      <Animated.View testID={item.id} style={answerStyle} {...a11yVeiled(!open)}>
        <View style={styles.measured} onLayout={measureAnswer}>
          <Text style={[styles.answer, styles.under]}>{item.answer}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  split: { flexDirection: "row", gap: Spacing.md },
  list: { padding: ROW.pad },
  row: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.xxs },
  rowFace: { flex: 1, justifyContent: "center", paddingHorizontal: Spacing.cosy, borderRadius: Radius.key },
  chosen: Surface.ivory,
  asked: { fontFamily: Font.name, fontSize: FontSize.md, lineHeight: LINE, color: Colors.text },
  askedNow: { color: Enamel.ivory.ink },
  fills: { flex: 1 },
  sheet: { flex: 1 },
  told: { padding: Spacing.md, gap: Spacing.sm },
  heading: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text },
  question: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: TOUCH_TARGET_MIN, gap: Spacing.cosy },
  measured: { position: "absolute", top: 0, left: 0, right: 0 },
  answer: { fontFamily: Font.text, fontSize: FontSize.md, lineHeight: LINE, color: Colors.textSecondary },
  answerLarge: { fontSize: ANSWER_LARGE, lineHeight: ANSWER_LARGE * 1.5 },
  under: { paddingBottom: Spacing.wide },
});
