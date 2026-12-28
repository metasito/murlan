import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { useFontScale } from "@/lib/device/orientation";
import { Gradient } from "@/components/parts/Gradient";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { stepDown } from "@/components/nameFit";
import { IS_KEY } from "@/components/parts/keyInput";
import { useSink } from "@/components/parts/press";
import { Slab } from "@/components/parts/Slab";
import { cutsOf, lineCutsOf, longestWord } from "@/components/parts/trackCuts";
import { a11yHidden, a11yRoving, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, enamelEdge, Font, FontSize, Motion, pressDim, sunkEdge, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

export interface TrackOption<T> {
  value: T;
  label: string;
  /** A quieter line under the label. */
  detail?: string;
  /** Said instead where the label does not go on one line: neither ever goes over two. */
  short?: string;
  /** Spoken instead of the label, where the label alone says too little. */
  a11yLabel?: string;
  testID?: string;
}

/** Until a track that takes the room there is has been measured. */
const UNMEASURED = 300;
const CORNER = 15;
const KEY_CORNER = 12;
const PAD = 4;
const TRACK_H = TOUCH_TARGET_MIN + PAD;
/** Where an option has a second line. */
const DETAILED_H = 62;
/** Beside a title a track gets no taller than this: its words have no more width to grow in. */
const VIEWS_TALL = 1.3;
const KEY_SIDE = 3;
/** A letter's share of its size: in one long word, in a line of several, in the quieter line. */
const LETTER = { word: 0.56, line: 0.53, detail: 0.46 };
/** `lined`: how much smaller than what is read a line may come out by the letters' shares, which are a little generous, where that alone keeps every label on one: it is set at what is read all the same. */
const SIZE = { word: FontSize.lg, lineFloor: FontSize.sm, lined: 0.93 * FontSize.sm, overDetail: FontSize.md, wrapped: FontSize.sm, digit: FontSize.xl, detail: FontSize.sm, detailFloor: FontSize.xs };
const LEADING = 1.2;
const NEARLY = 0.9;
/** How much of two lines a label's words can fill, breaking only between them. */
const TWO_LINES_FULL = 0.8;
const DETAIL_GAP = 3;
/** Of a key's height, what two lines fill of it at most. */
const TWO_LINES_TALL = 0.8;
/** The same for one line over its second. */
const DETAILED_TALL = 0.88;
/** Between a label and both ends of its key together, and the least of it before a label is set smaller than what is read. */
const ENDS = { roomy: 16, least: 7 };
/** Between a label of several words and each end of its key: on less it goes over two lines. */
const AIR = 6;
/** How much smaller an option's words stand while it is held. */
const HELD_SHRINK = 0.06;

/** Shorter than this is a number, set larger. */
const DIGITS = 3;

/** How large a label can be on one line of a key `w` wide, with `ends` of it free. */
const lineIn = (label: string, w: number, ends: number) => (w - ends) / (label.length * LETTER.line);
/** Whether it can be read there. */
const goesOnOne = (label: string, w: number, k: number, text: number) => lineIn(label, w, ENDS.least * k) >= SIZE.lineFloor * Math.max(1, k) * text;

/** Label and detail as large as all the options can have them, for text set `text` times as large; either goes over two lines only where it would be too small on one. */
function sizesOf(options: readonly TrackOption<unknown>[], widths: readonly number[], inside: number, k: number, text: number) {
  const large = Math.max(1, k) * text;
  const detail = Math.min(SIZE.detail * large, ...options.map(({ detail }, i) => (detail ? (widths[i] - 4 * k) / (detail.length * LETTER.detail) : Infinity)));
  const twoLines = detail < SIZE.detailFloor;
  const detailed = options.some((option) => option.detail);
  const label = options.map(({ label, detail }, i) => {
    if (label.length < DIGITS) return SIZE.digit * large;
    const line = Math.max(lineIn(label, widths[i], ENDS.roomy * k), Math.min(FontSize.sm * text, lineIn(label, widths[i], ENDS.least * k)));
    // Over a second line of its own the first has what that leaves of the key.
    const over = detail ? (DETAILED_TALL * inside - DETAIL_GAP * k) / LEADING - SIZE.detail * text : Infinity;
    if (line >= (detailed ? SIZE.overDetail : SIZE.lineFloor) * large) return Math.max(SIZE.lineFloor * text, Math.min(SIZE.word * large, line, over));
    const overTwo = (2 * TWO_LINES_FULL * (widths[i] - 6 * k)) / (label.length * LETTER.line);
    return Math.min(SIZE.word * large, (widths[i] - 6 * k) / (longestWord(label) * LETTER.word), overTwo, detail ? Infinity : (TWO_LINES_TALL * inside) / (2 * LEADING));
  });
  // The text setting is laid over these again as they are drawn, and past it the steps are too far apart.
  const set = text > 1 ? (size: number) => size / text : stepDown;
  return { label: set(Math.min(twoLines ? SIZE.wrapped * large : Infinity, ...label)), detail: twoLines ? SIZE.detailFloor : set(detail), detailLines: twoLines ? 2 : 1, gap: twoLines ? 0 : DETAIL_GAP };
}

function Words({ option, size, w, k, ink, oneLine }: { /** The key was cut to its label's one line. */ oneLine: boolean; option: TrackOption<unknown>; size: ReturnType<typeof sizesOf>; /** The key's. */ w: number; k: number; ink: string }) {
  const { label } = option;
  const maxWidth = !oneLine && label.includes(" ") ? Math.max(w - 2 * AIR * k, longestWord(label) * LETTER.word * size.label) : undefined;
  return (
    <>
      <Text {...a11yHidden()} numberOfLines={oneLine ? 1 : 2} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.label, { maxWidth, fontSize: size.label, lineHeight: size.label * LEADING, color: ink }]}>
        {label}
      </Text>
      {option.detail ? (
        <Text {...a11yHidden()} numberOfLines={size.detailLines} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.detail, { fontSize: size.detail, lineHeight: size.detail * LEADING, marginTop: size.gap * k, color: ink }]}>
          {option.detail}
        </Text>
      ) : null}
    </>
  );
}

/** The hollow itself, as large as what holds it. */
export function Sunk({ corner }: { corner: number }) {
  return <Gradient colors={[Enamel.track.lit, Enamel.track.foot]} style={[StyleSheet.absoluteFill, { borderRadius: corner }, sunkEdge]} />;
}

/** Under the finger: the chosen one's key goes down with it, and any other, which has no key yet, gives by itself. */
function Option({ label, chosen, sink, k, room, style, children, ...press }: Omit<PressableProps, "style" | "children"> & { label: string; chosen: boolean; /** The key's. */ sink: ReturnType<typeof useSink>["sink"]; k: number; /** How wide its words may stand. */ room: number; style: ViewStyle; children: ReactNode }) {
  const own = useSink(2 * k, HELD_SHRINK);
  return (
    <Pressable
      {...press}
      accessibilityLabel={label}
      onPressIn={(chosen ? sink : own.sink).onPressIn}
      // Both: what is held may be chosen by the time it is let go.
      onPressOut={() => {
        sink.onPressOut();
        own.sink.onPressOut();
      }}
      style={chosen ? [styles.option, style] : pressDim(styles.option, style)}
    >
      <Animated.View style={[styles.words, { maxWidth: room }, own.sunk]}>{children}</Animated.View>
    </Pressable>
  );
}

/** A choice of a few: a sunk black track, and the ivory key that slides to the one chosen. */
export function Track<T extends string | number>({
  options: asked,
  value,
  onChange,
  width: given,
  k = 1,
  height: givenH,
  views = false,
  columns,
  byLabel = false,
  a11yLabel,
  testID,
  style,
}: {
  options: readonly TrackOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Omitted: as wide as what holds it. */
  width?: number;
  height?: number;
  /** How large the design is drawn here. */
  k?: number;
  /** The options are views of one screen, read out as tabs. */
  views?: boolean;
  /** In rows of this many, for options too long to stand side by side; `height` is then a row's. */
  columns?: number;
  /** Keys may be cut to their labels to keep each on one line, before any is said `short`. */
  byLabel?: boolean;
  a11yLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const [measured, setMeasured] = useState(UNMEASURED);
  const width = given ?? measured;
  const text = Math.max(1, useFontScale());
  const across = columns ?? asked.length;
  const pad = PAD * k;
  const whole = byLabel && lineCutsOf(asked, width, 2 * (pad + AIR * k)).letter / LETTER.line / text >= SIZE.lined * Math.max(1, k);
  const options = asked.map((option) => (option.short === undefined || whole ? option : { ...option, label: (goesOnOne(option.label, width / across - 2 * pad, k, text) ? option.label : option.short).replaceAll(" ", "\u00a0") }));
  const rowH = givenH ?? (views ? Math.min(VIEWS_TALL, text) : text) * (options.some(({ detail }) => detail) ? DETAILED_H : TRACK_H) * k;
  const height = rowH * Math.ceil(options.length / across);
  const keyH = rowH - 2 * pad - KEY_SIDE * k;
  const sizesAt = (cuts: readonly number[]) => sizesOf(options, options.map((_, i) => (cuts[(i % across) + 1] - cuts[i % across]) * width - 2 * pad), keyH, k, text);
  const even = Array.from({ length: across + 1 }, (_, i) => i / across);
  const byWords = columns ? even : cutsOf(options);
  const [evenly, worded] = [sizesAt(even), sizesAt(byWords)];
  // Equal keys, unless the words are set plainly larger where the long ones take more.
  const equal = evenly.label >= worded.label * NEARLY && evenly.detail >= worded.detail * NEARLY;
  const onOne = (at: readonly number[], { label: size }: { label: number }) => options.every(({ label }, i) => label.length * LETTER.line * size * text <= (at[i + 1] - at[i]) * width - 2 * (pad + AIR * k));
  const lined = lineCutsOf(options, width, 2 * (pad + AIR * k));
  const breaks = !columns && !options.some(({ detail }) => detail) && !onOne(even, evenly) && !onOne(byWords, worded);
  const line = lined.letter / LETTER.line / text;
  const oneLine = breaks && line >= SIZE.lined * Math.max(1, k);
  const fits = Math.min(SIZE.word * Math.max(1, k), line);
  const [cuts, size] = oneLine ? [lined.cuts, { ...evenly, label: text > 1 ? fits : Math.max(FontSize.sm, stepDown(fits)) }] : equal ? [even, evenly] : [byWords, worded];
  const chosen = Math.max(0, options.findIndex((option) => option.value === value));
  const boxOf = (i: number) => {
    const column = i % across;
    return { x: cuts[column] * width + pad, y: Math.floor(i / across) * rowH, w: (cuts[column + 1] - cuts[column]) * width - 2 * pad };
  };
  const to = boxOf(chosen);
  const x = useOwnedValue(to.x);
  const y = useOwnedValue(to.y);
  const w = useOwnedValue(to.w);
  const { sunk, sink } = useSink(2 * k);
  const [rested, setRested] = useState(value);
  // On its way the key has the words of what it passes printed on it, up to its edge.
  const sliding = rested !== value && !reduceMotion;
  const seated = useRef(width);
  useEffect(() => {
    // A window that changes size moves the key with its track; only a choice makes it slide.
    const slides = sliding && seated.current === width;
    seated.current = width;
    const there = () => setRested(value);
    x.set(slides ? withSpring(to.x, Motion.spring.key, (finished) => {
      "worklet";
      if (finished) scheduleOnRN(there);
    }) : to.x);
    y.set(slides ? withSpring(to.y, Motion.spring.key) : to.y);
    w.set(slides ? withSpring(to.w, Motion.spring.key) : to.w);
    if (!slides) there();
  }, [sliding, to.w, to.x, to.y, value, w, width, x, y]);
  const key = useAnimatedStyle(() => ({ width: w.get(), transform: [{ translateX: x.get() }, { translateY: y.get() }] }));
  const held = useAnimatedStyle(() => ({ transform: [{ translateX: -x.get() }, { translateY: -y.get() }] }));

  return (
    <View testID={testID} style={[{ width: given ?? "100%", height }, style]} onLayout={given === undefined ? (e) => setMeasured(e.nativeEvent.layout.width) : undefined} accessibilityRole={views ? "tablist" : "radiogroup"} accessibilityLabel={a11yLabel}>
      <Sunk corner={CORNER * k} />
      <Animated.View pointerEvents="none" style={[styles.key, { top: pad, height: keyH }, key]}>
        <Animated.View style={[styles.fill, sunk]}>
          <Slab of="ivory" k={k} corner={KEY_CORNER} style={[styles.fill, raised(k)]} />
        </Animated.View>
      </Animated.View>
      {options.map((option, i) => {
        const box = boxOf(i);
        return (
          <Option
            key={String(option.value)}
            testID={option.testID}
            chosen={i === chosen}
            sink={sink}
            k={k}
            room={box.w}
            onPress={() => {
              uiFeedback("selection");
              onChange(option.value);
            }}
            label={option.a11yLabel ?? option.label}
            {...a11yState({ role: views ? "tab" : "radio", selected: i === chosen })}
            {...a11yRoving(i === chosen)}
            {...IS_KEY}
            style={{ left: box.x - pad, top: box.y, width: box.w + 2 * pad, height: rowH }}
          >
            <Words option={option} size={size} w={box.w} k={k} oneLine={oneLine} ink={i === chosen && !sliding ? Enamel.ivory.ink : Enamel.track.ink} />
          </Option>
        );
      })}
      {sliding && (
        <Animated.View pointerEvents="none" style={[styles.key, styles.clip, { top: pad, height: keyH, borderRadius: KEY_CORNER * k }, key]} {...a11yHidden()}>
          <Animated.View style={held}>
            {options.map((option, i) => {
              const box = boxOf(i);
              return (
                <View key={String(option.value)} style={[styles.printed, { left: box.x, top: box.y - pad, width: box.w, height: rowH }]}>
                  <Words option={option} size={size} w={box.w} k={k} oneLine={oneLine} ink={Enamel.ivory.ink} />
                </View>
              );
            })}
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

const raised = (k: number) => enamelEdge("ivory", k, { cast: `0px ${7 * k}px ${10 * k}px rgba(0,0,0,0.55)` });

/** What stands over a track, or over anything else that needs a name in a room. */
export function TrackLabel({ k = 1, style, children }: { k?: number; style?: StyleProp<ViewStyle>; children: string }) {
  const size = stepDown(FontSize.sm * Math.max(1, k));
  return (
    <View style={style}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.name, { fontSize: size, lineHeight: size * LEADING }]}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  key: { position: "absolute", left: 0 },
  clip: { overflow: "hidden" },
  printed: { position: "absolute", alignItems: "center", justifyContent: "center" },
  option: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, position: "absolute", alignItems: "center", justifyContent: "center" },
  words: { alignItems: "center", justifyContent: "center" },
  label: { fontFamily: Font.title, textAlign: "center" },
  detail: { fontFamily: Font.text, textAlign: "center" },
  name: { fontFamily: Font.small, color: Enamel.slab.ink },
});
