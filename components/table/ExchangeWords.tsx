import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { boxStyle } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import { useRefusal } from "@/components/parts/useRefusal";
import type { Rect } from "@/components/tableLayout";
import { a11yGroup, a11yHidden, a11yVeiled } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { mix } from "@/lib/timeline/easing";
import { useOwnedValue } from "@/lib/motion";
import { Font, Layer, motionMs, TableLook } from "@/lib/theme";
import { clothFit } from "./clothFit";
import { ClothWord } from "./clothWord";
import type { ExchangeWord } from "./exchangeModel";
import { TableText } from "./TableText";

/** The line under the first: its size in points of the furniture, and its height as a share of the first's. */
const NOTE = { text: 15, share: 0.42 };
/** How much of a word is there on its first frame, so that it is said on the frame its card comes to rest. */
const FIRST = 0.15;

interface Place {
  /** Where each is said, in the points this is drawn in. */
  places: { pass: Rect; ask: Rect };
  scale: number;
  pulse: number;
  veiled: boolean;
}

/** What the exchange says, on the cloth itself and without a plate, until `word` is null. */
export function ExchangeWords({ word, ...place }: Place & { word: ExchangeWord | null }) {
  const [last, setLast] = useState(word);
  if (word !== null && JSON.stringify(word) !== JSON.stringify(last)) setLast(word);
  return last && <Said key={`${last.at}:${last.sentence}`} {...place} word={last} shown={word !== null} onGone={() => setLast(null)} />;
}

function Said({ word, shown, onGone, places, scale: u, pulse, veiled }: Place & { word: ExchangeWord; shown: boolean; onGone: () => void }) {
  const reduceMotion = usePrefersReducedMotion();
  const refused = useRefusal(pulse);
  const seen = useOwnedValue(0);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  const fade = motionMs("notice", reduceMotion);
  useEffect(() => {
    const leave = () => gone.current();
    seen.set(
      withTiming(shown ? 1 : 0, { duration: fade, reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished && !shown) scheduleOnRN(leave);
      })
    );
  }, [seen, shown, fade]);
  const style = useAnimatedStyle(() => ({ opacity: shown ? mix(FIRST, 1, seen.value) : seen.value }));
  const at = places[word.at];
  // One that is leaving is no longer said: what looks for it finds only what stands.
  const id = (testID: string | undefined) => (shown ? testID : undefined);
  const lineH = word.at === "ask" ? at.h / 2 : at.h;
  const { size, lines } = clothFit(word.sentence, at.w / u);
  const noteH = lineH * NOTE.share;
  return (
    <View
      testID={id(word.asks ? "exchange-prompt" : undefined)}
      pointerEvents="none"
      {...(word.mine && shown ? a11yGroup(word.sentence) : a11yHidden())}
      {...a11yVeiled(veiled)}
      style={[styles.place, boxStyle(at)]}
    >
      <Animated.View testID={id(word.asks ? "exchange-prompt-pulse" : undefined)} {...a11yHidden()} style={[StyleSheet.absoluteFill, refused]}>
        <Animated.View testID={id("exchange-words")} style={[styles.laid, word.mine && styles.first, style]}>
          <ClothWord testID={id(word.sentenceID)} mine={word.mine} size={size} numberOfLines={lines} scale={u} height={lineH / lines}>
            {word.sentence}
          </ClothWord>
          {word.note && (
            <TableText testID={id(word.note.testID)} numberOfLines={1} style={[styles.note, { fontSize: tableFontSize(NOTE.text, u), lineHeight: noteH }]}>
              {word.note.text}
            </TableText>
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", zIndex: Layer.felt },
  laid: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  // Over the line the last seconds are counted on.
  first: { justifyContent: "flex-start" },
  note: { fontFamily: Font.tableBold, color: TableLook.ivory },
});
