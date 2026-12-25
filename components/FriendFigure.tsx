import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { figureOf } from "@/components/parts/figureModel";
import { FRAME_TALL } from "@/components/parts/Frame";
import { UNDER_FRAME } from "@/components/parts/underFrame";
import { Portrait, PortraitName } from "@/components/parts/Portrait";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { wholeOnFocus } from "@/lib/platform";
import { Enamel, Font, FontSize, IconSize, pressDim, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/** How far a hat stands out over its frame, and a frame's corner, both of the frame's width. */
export const HAT = 0.2;
const CORNER = 0.092;
/** The name under the frame, the line under that, and what there is to press at the foot. */
const NAME_H = UNDER_FRAME.name * UNDER_FRAME.leading;
const WORDS_H = NAME_H + UNDER_FRAME.line * UNDER_FRAME.leading;
const KEY_FACE = 36;
/** The side of the key that says no. */
const NO = 30;
/** What is left of a frame's light where its player is not here. */
const AWAY = 0.45;
export const FIGURE_APART = 14;
/** How wide everything under a frame may be: into the room between two figures, and never up to the next. */
const under = (w: number) => w + FIGURE_APART - Spacing.xs;
/** A letter's share of its size, in a line and on a key, and what a key keeps free at its ends. */
const LETTER = { line: 0.45, key: 0.57 };
const KEY_ENDS = 12;

/** How wide a friend's figure is where it has this height for all of it, with or without a line under the name. */
export const figureWidth = (h: number, line = true) => (h - UNDER_FRAME.gap - (line ? WORDS_H : NAME_H) - TOUCH_TARGET_MIN) / (FRAME_TALL + HAT);

/** The whole line where a figure this wide has room for it under its name, or the short one. */
export const lineOf = (w: number, whole: string, short: string): string => (whole.length * LETTER.line * UNDER_FRAME.line <= under(w) ? whole : short);

/** The one thing to do with a friend, at the foot of their figure. */
export function FrameKey({ label, words, done = false, tone = "ivory", within, disabled = false, onPress }: { label: string; words: string; /** Done a moment ago: a tick for its words. */ done?: boolean; /** Gold for the one thing there is to do here, dark for taking something back. */ tone?: "gold" | "ivory" | "dark"; /** The figure's width, where a key that says no stands beside this: a yes too long for what is left is a tick. */ within?: number; disabled?: boolean; onPress: () => void }) {
  const of = done ? "dark" : tone;
  const ink = of === "dark" ? Enamel.slab.ink : Enamel[of].ink;
  const ticks = done || (within !== undefined && words.length * LETTER.key * FontSize.sm + KEY_ENDS > under(within) - TOUCH_TARGET_MIN);
  return (
    <SlabKey label={label} onPress={onPress} disabled={disabled || done} gold={of === "gold"} ivory={of === "ivory"} face={KEY_FACE} style={[styles.key, within === undefined && styles.alone]}>
      {ticks ? <Ionicons name="checkmark" size={IconSize.m} color={ink} {...a11yHidden()} /> : <SlabText size={FontSize.sm} color={ink}>{words}</SlabText>}
    </SlabKey>
  );
}

const Foot = ({ w, children }: { w: number; children?: ReactNode }) => <View style={[styles.foot, { width: under(w), marginLeft: (w - under(w)) / 2 }]}>{children}</View>;

/** Nobody's place in a row of figures, as tall as one of them; `stands` where they have their key. */
export const FigurePlace = ({ w, stands, children }: { w: number; stands?: ReactNode; children: ReactNode }) => (
  <View style={{ width: w, paddingTop: w * HAT }}>
    <View style={{ minHeight: w * FRAME_TALL + UNDER_FRAME.gap + WORDS_H }}>{children}</View>
    <Foot w={w}>{stands}</Foot>
  </View>
);

/**
 * Somebody who is not at a table: their figure, their name and one line about them. Where they are not
 * here the frame goes dark in its own colour and the figure stays; `children` stand at its foot.
 */
export function FriendFigure({
  name,
  w,
  away = false,
  words,
  mark,
  open,
  refuse,
  children,
}: {
  name: string;
  w: number;
  away?: boolean;
  /** The line under the name. */
  words?: string;
  /** Before that line. */
  mark?: ReactNode;
  /** A press on the figure. */
  open?: { label: string; testID?: string; onPress: () => void };
  /** The way to say no to what they ask, beside the key. */
  refuse?: { label: string; onPress: () => void };
  children?: ReactNode;
}) {
  const figure = (
    <>
      {away && <View testID="frame-dark" style={[styles.dark, { width: w, height: w * FRAME_TALL, borderRadius: w * CORNER, top: w * HAT }]} />}
      <Portrait name={name} look={figureOf(name)} w={w} frameStyle={away ? styles.away : undefined} />
      <View style={[styles.words, { width: under(w), minHeight: words === undefined ? NAME_H : WORDS_H }]}>
        <View {...(open && a11yHidden())}><PortraitName name={name} room={under(w)} /></View>
        {words !== undefined && (
          <View style={styles.line}>
            {mark}
            <Text style={styles.state} numberOfLines={2} {...(open && a11yHidden())}>{words}</Text>
          </View>
        )}
      </View>
    </>
  );
  const box = [styles.figure, { width: w, paddingTop: w * HAT }];
  return (
    <View testID="friend-figure" style={styles.whole} {...wholeOnFocus}>
      {open ? (
        <Pressable onPress={open.onPress} style={pressDim(box)} accessibilityRole="button" accessibilityLabel={open.label} testID={open.testID}>
          {figure}
        </Pressable>
      ) : (
        <View style={box}>{figure}</View>
      )}
      {children && (
        <Foot w={w}>
          {children}
          {refuse && (
            <SlabKey label={refuse.label} onPress={refuse.onPress} plate={NO}>
              <Ionicons name="close-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
            </SlabKey>
          )}
        </Foot>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { alignItems: "center", minHeight: TOUCH_TARGET_MIN },
  dark: { position: "absolute", backgroundColor: Enamel.slab.foot },
  away: { opacity: AWAY },
  words: { alignItems: "center", marginTop: UNDER_FRAME.gap },
  line: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, maxWidth: "100%" },
  state: { flexShrink: 1, textAlign: "center", fontFamily: Font.text, fontSize: UNDER_FRAME.line, lineHeight: UNDER_FRAME.line * UNDER_FRAME.leading, color: Enamel.track.ink },
  whole: { flexGrow: 1 },
  foot: { marginTop: "auto", minHeight: TOUCH_TARGET_MIN, flexDirection: "row", justifyContent: "center" },
  key: { flexGrow: 1, flexBasis: 0 },
  alone: { marginHorizontal: Spacing.xs },
});
