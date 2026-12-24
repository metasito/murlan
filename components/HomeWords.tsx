import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { placesBehind, TITLE_LEADING, type HomeLayout } from "@/components/homeCardField";
import { away, beatAt, type Flight } from "@/components/parts/camera";
import { a11yHidden } from "@/lib/a11y";
import { Font, Menu, TABLE_FONT_SCALE_MAX } from "@/lib/theme";

const LINE_LEADING = 1.35;
/** A line of text has this much air of its own above its letters, in its own size. */
const LINE_AIR = 0.27;
/** How far the words travel for one card turned, in widths of their own column: past it, so two titles never cross. */
const TRAVEL = 1.12;
/** The column shows this much to its left, in the design's points: a letter leans out of its box, and the hand overshoots a little. */
const BLEED = 10;

export interface HomeWording {
  title: string;
  /** A sentence, or the notice or control that stands in its place. */
  under: string | ReactNode;
}

function Wording({ wording, index, front, turn, layout, flight }: { wording: HomeWording; index: number; front: boolean; turn: SharedValue<number>; layout: HomeLayout; flight: Flight }) {
  const titled = useAnimatedStyle(() => ({ opacity: away(flight.clock.get(), flight.heading.get()) ? 0 : 1 }));
  const lined = useAnimatedStyle(() => ({ opacity: 1 - beatAt("home", flight.clock.get(), flight.heading.get()) }));
  const { w, title, under, line, lineW } = layout.words;
  const slide = useAnimatedStyle(() => {
    const u = placesBehind(index, turn.get());
    return { opacity: Math.abs(u) < 1 ? 1 : 0, transform: [{ translateX: u * w * TRAVEL }] };
  });
  return (
    <Animated.View pointerEvents={front ? "box-none" : "none"} style={[styles.wording, { left: BLEED * layout.k }, slide]} {...a11yHidden(!front)}>
      <Animated.View style={titled}>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}
        style={[styles.title, { fontSize: title, lineHeight: title * TITLE_LEADING }]}
      >
        {wording.title}
      </Text>
      </Animated.View>
      <Animated.View pointerEvents="box-none" style={lined}>
      {typeof wording.under === "string" ? (
        <Text
          maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}
          style={[styles.line, { fontSize: line, lineHeight: line * LINE_LEADING, maxWidth: lineW, marginTop: under - line * LINE_AIR }]}
        >
          {wording.under}
        </Text>
      ) : front ? (
        wording.under
      ) : null}
      </Animated.View>
    </Animated.View>
  );
}

/** Each way to play's title and what stands under it, riding with the cards. Only the front one's are read out. */
export function HomeWords({ words, front, turn, layout, flight }: { words: readonly HomeWording[]; front: number; turn: SharedValue<number>; layout: HomeLayout; flight: Flight }) {
  const { x, y, w, h } = layout.words;
  const bleed = BLEED * layout.k;
  return (
    <View style={[styles.column, { left: x - bleed, top: y, width: w + bleed, height: h }]}>
      {words.map((wording, index) => (
        <Wording key={index} wording={wording} index={index} front={index === front} turn={turn} layout={layout} flight={flight} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { position: "absolute", overflow: "hidden", pointerEvents: "box-none" },
  wording: { position: "absolute", right: 0, top: 0 },
  title: { fontFamily: Font.display, color: Menu.words },
  line: { fontFamily: Font.textStrong, color: Menu.line },
});
