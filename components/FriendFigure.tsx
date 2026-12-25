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
/** The name and two lines under the frame, and how far they stand below the key on its edge. */
const WORDS_H = 52;
const UNDER_KEY = 26;
const KEY_FACE = 36;
/** The side of the key that says no, and how far its target stands out of the frame. */
const NO = 30;
const NO_OUT = 12;
/** What is left of a frame's light where its player is not here. */
const AWAY = 0.45;
export const FIGURE_APART = 14;
const edgeAt = (w: number) => w * (HAT + FRAME_TALL) - TOUCH_TARGET_MIN / 2;

/** How wide a friend's figure is where it has this height for all of it. */
export const figureWidth = (h: number) => (h - WORDS_H - UNDER_KEY) / (FRAME_TALL + HAT);

/** The one thing to do with a friend, on the lower edge of their frame. */
export function FrameKey({ label, words, done = false, tone = "ivory", wide = false, disabled = false, onPress }: { label: string; words: string; /** Done a moment ago: a tick for its words. */ done?: boolean; /** Gold for the one thing there is to do here, dark for taking something back. */ tone?: "gold" | "ivory" | "dark"; /** From edge to edge of the frame. */ wide?: boolean; disabled?: boolean; onPress: () => void }) {
  const of = done ? "dark" : tone;
  const ink = of === "dark" ? Enamel.slab.ink : Enamel[of].ink;
  return (
    <SlabKey label={label} onPress={onPress} disabled={disabled || done} gold={of === "gold"} ivory={of === "ivory"} face={KEY_FACE} style={[styles.key, wide && styles.wide]}>
      {done ? <Ionicons name="checkmark" size={IconSize.m} color={ink} {...a11yHidden()} /> : <SlabText size={FontSize.sm} color={ink}>{words}</SlabText>}
    </SlabKey>
  );
}

/** Nobody's place in a row of figures, as tall as one of them; `stands` on its lower edge. */
export const FigurePlace = ({ w, stands, children }: { w: number; stands?: ReactNode; children: ReactNode }) => (
  <View style={{ width: w, paddingTop: w * HAT, minHeight: w * (HAT + FRAME_TALL) + UNDER_KEY + WORDS_H }}>
    {children}
    {stands && <View pointerEvents="box-none" style={[styles.edge, { top: edgeAt(w) }]}>{stands}</View>}
  </View>
);

/**
 * Somebody who is not at a table: their figure, their name and one line about them. Where they are not
 * here the frame goes dark in its own colour and the figure stays; `children` stand on the frame.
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
  /** The way to say no to what they ask, in the corner of the frame. */
  refuse?: { label: string; onPress: () => void };
  children?: ReactNode;
}) {
  const room = w + FIGURE_APART - Spacing.xs;
  const figure = (
    <>
      {away && <View testID="frame-dark" style={[styles.dark, { width: w, height: w * FRAME_TALL, borderRadius: w * CORNER, top: w * HAT }]} />}
      <Portrait name={name} look={figureOf(name)} w={w} frameStyle={away ? styles.away : undefined} />
      <View style={[styles.words, { width: room, marginTop: UNDER_KEY }]}>
        <View {...(open && a11yHidden())}><PortraitName name={name} room={room} /></View>
        {words !== undefined && (
          <View style={[styles.line, { maxWidth: w }]}>
            {mark}
            <Text style={styles.state} numberOfLines={2} {...(open && a11yHidden())}>{words}</Text>
          </View>
        )}
      </View>
    </>
  );
  const box = [styles.figure, { width: w, paddingTop: w * HAT }];
  return (
    <View testID="friend-figure" {...wholeOnFocus}>
      {open ? (
        <Pressable onPress={open.onPress} style={pressDim(box)} accessibilityRole="button" accessibilityLabel={open.label} testID={open.testID}>
          {figure}
        </Pressable>
      ) : (
        <View style={box}>{figure}</View>
      )}
      {refuse && (
        <SlabKey label={refuse.label} onPress={refuse.onPress} plate={NO} style={[styles.corner, { top: w * HAT - NO_OUT, right: -NO_OUT }]}>
          <Ionicons name="close-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
        </SlabKey>
      )}
      {children && (
        <View pointerEvents="box-none" style={[styles.edge, { top: edgeAt(w) }]}>
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { alignItems: "center", minHeight: TOUCH_TARGET_MIN },
  dark: { position: "absolute", backgroundColor: Enamel.slab.foot },
  away: { opacity: AWAY },
  words: { alignItems: "center", minHeight: WORDS_H },
  line: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  state: { flexShrink: 1, textAlign: "center", fontFamily: Font.text, fontSize: UNDER_FRAME.line, color: Enamel.track.ink },
  corner: { position: "absolute" },
  edge: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center" },
  key: { flexGrow: 1, flexBasis: 0, marginHorizontal: Spacing.slim },
  wide: { marginHorizontal: 0 },
});
