import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { placesBehind, TITLE_LEADING, type HomeLayout } from "@/components/homeCardField";
import { atHome, beatAt, type Flight } from "@/components/parts/camera";
import { a11yHidden } from "@/lib/a11y";
import { Font, Menu } from "@/lib/theme";
import { along } from "@/lib/timeline/easing";

const LINE_LEADING = 1.35;
/** A line of text has this much air of its own above its letters, in its own size. */
const LINE_AIR = 0.27;
/** How far the words go for one card turned, in the design's points, and the share of that turn after which they are gone: the next ones come only then. */
const TRAVEL = 36;
const GONE = 0.48;
/** The share of home's own way out by which the sentence is gone: the room's title comes up where it stood. */
const WORDS_GONE = 0.25;

export interface HomeWording {
  title: string | ReactNode;
  /** A sentence, or the notice or control that stands in its place. */
  under: string | ReactNode;
}

function Wording({ wording, index, front, turn, layout, flight }: { wording: HomeWording; index: number; front: boolean; turn: SharedValue<number>; layout: HomeLayout; flight: Flight }) {
  const titled = useAnimatedStyle(() => ({ opacity: atHome(flight) }));
  const lined = useAnimatedStyle(() => ({ opacity: flight.to.get() === "room" ? 1 - along(beatAt("home", flight.clock.get(), flight.heading.get()), 0, WORDS_GONE) : atHome(flight) }));
  const { title, under, line, lineW } = layout.words;
  const slide = useAnimatedStyle(() => {
    const u = placesBehind(index, turn.get());
    return { opacity: Math.max(0, 1 - Math.abs(u) / GONE), transform: [{ translateX: u * TRAVEL * layout.k }] };
  });
  return (
    <Animated.View pointerEvents={front ? "box-none" : "none"} style={[styles.wording, slide]} {...a11yHidden(!front)}>
      <Animated.View style={titled}>
      {typeof wording.title === "string" ? (
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.title, { fontSize: title, lineHeight: title * TITLE_LEADING }]}
        >
          {wording.title}
        </Text>
      ) : front ? (
        wording.title
      ) : null}
      </Animated.View>
      <Animated.View pointerEvents="box-none" style={lined}>
      {typeof wording.under === "string" ? (
        <Text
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
  return (
    <View style={[styles.column, { left: x, top: y, width: w, height: h }]}>
      {words.map((wording, index) => (
        <Wording key={index} wording={wording} index={index} front={index === front} turn={turn} layout={layout} flight={flight} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { position: "absolute", pointerEvents: "box-none" },
  wording: { position: "absolute", left: 0, right: 0, top: 0 },
  title: { fontFamily: Font.display, color: Menu.words },
  line: { fontFamily: Font.textStrong, color: Menu.line },
});
