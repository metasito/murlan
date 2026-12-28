import React, { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { placesBehind, TITLE_LEADING, wordsPose, type HomeLayout } from "@/components/homeCardField";
import { atHome, beatAt, type Flight } from "@/components/parts/camera";
import { a11yHidden } from "@/lib/a11y";
import { webDeps } from "@/lib/platform";
import { Font, Menu, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { ownLayer, underway } from "@/lib/motion";
import { along } from "@/lib/timeline/easing";

const LINE_LEADING = 1.35;
/** A line of text has this much air of its own above its letters, in its own size. */
const LINE_AIR = 0.27;
/** The share of home's own way out by which the sentence is gone: the room's title comes up where it stood. */
const WORDS_GONE = 0.25;

export interface HomeWording {
  title: string | ReactNode;
  /** A sentence, or the notice or control that stands in its place. */
  under: string | ReactNode;
}

/** What the front card says is its own while it is seen: as the hand turns on, it goes out with those words and not with the plain ones. */
function useSaid(wording: HomeWording, index: number, front: boolean, turn: SharedValue<number>): HomeWording | null {
  const [kept, setKept] = useState<HomeWording | null>(null);
  if (front && kept !== wording) setKept(wording);
  useAnimatedReaction(
    () => !front && wordsPose(placesBehind(index, turn.get()), 1).opacity === 0,
    (gone, was) => {
      if (gone && gone !== was) scheduleOnRN(setKept, null);
    },
    webDeps([front, index, turn])
  );
  return front ? wording : kept;
}

function Wording({ wording: now, index, front, turn, layout, flight }: { wording: HomeWording; index: number; front: boolean; turn: SharedValue<number>; layout: HomeLayout; flight: Flight }) {
  const said = useSaid(now, index, front, turn);
  const wording = said ?? now;
  const titled = useAnimatedStyle(() => ({ opacity: atHome(flight) }));
  const lined = useAnimatedStyle(() => ({ opacity: flight.to.get() === "room" ? 1 - along(beatAt("home", flight.clock.get(), flight.heading.get()), 0, WORDS_GONE) : atHome(flight) }));
  const { title, under, line, lineW } = layout.words;
  const slide = useAnimatedStyle(() => {
    const { opacity, x } = wordsPose(placesBehind(index, turn.get()), layout.k);
    return { opacity, transform: [{ translateX: x }], ...ownLayer(underway(opacity)) };
  });
  return (
    <Animated.View pointerEvents={front ? "box-none" : "none"} style={[styles.wording, slide]} {...a11yHidden(!front)}>
      <Animated.View style={titled}>
      {typeof wording.title === "string" ? (
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}
          style={[styles.title, { fontSize: title, lineHeight: title * TITLE_LEADING }]}
        >
          {wording.title}
        </Text>
      ) : said ? (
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
      ) : said ? (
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
