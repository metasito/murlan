import React, { useState, type ComponentProps, type ReactNode } from "react";
import { Image, Platform, StyleSheet, Text, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Gradient } from "@/components/parts/Gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Eyes, type Mood } from "@/components/parts/Eyes";
import { botDifficultyOf, figureOf, type Figure as FigureOf, type Hat } from "@/components/parts/figureModel";
import { useChosenFigures } from "@/lib/chosenFigures";
import { a11yHidden } from "@/lib/a11y";
import { nameInitial } from "@/lib/game/initials";
import { faded, lightInSteps } from "@/lib/motion";
import { usePicture } from "@/lib/pictures";
import { webDeps } from "@/lib/platform";
import { inTwo, useDecoded, useSharpest } from "@/lib/sharp";
import { Colors, Font, IconSize, Menu, TableLook } from "@/lib/theme";

const WEB = Platform.OS === "web";

const BUST: Record<FigureOf["who"], Record<Hat, () => number>> = {
  bot: {
    crown: inTwo(300, () => require("../../assets/images/table/bust_right.webp") as number, () => require("../../assets/images/table/large/bust_right.webp") as number),
    horns: inTwo(300, () => require("../../assets/images/table/bust_top.webp") as number, () => require("../../assets/images/table/large/bust_top.webp") as number),
    nightcap: inTwo(300, () => require("../../assets/images/table/bust_left.webp") as number, () => require("../../assets/images/table/large/bust_left.webp") as number),
    cone: inTwo(300, () => require("../../assets/images/table/bot_cone.webp") as number, () => require("../../assets/images/table/large/bot_cone.webp") as number),
    topper: inTwo(300, () => require("../../assets/images/table/bot_topper.webp") as number, () => require("../../assets/images/table/large/bot_topper.webp") as number),
  },
  person: {
    crown: inTwo(300, () => require("../../assets/images/table/person_crown.webp") as number, () => require("../../assets/images/table/large/person_crown.webp") as number),
    horns: inTwo(300, () => require("../../assets/images/table/person_horns.webp") as number, () => require("../../assets/images/table/large/person_horns.webp") as number),
    nightcap: inTwo(300, () => require("../../assets/images/table/person_nightcap.webp") as number, () => require("../../assets/images/table/large/person_nightcap.webp") as number),
    cone: inTwo(300, () => require("../../assets/images/table/person_cone.webp") as number, () => require("../../assets/images/table/large/person_cone.webp") as number),
    topper: inTwo(300, () => require("../../assets/images/table/person_topper.webp") as number, () => require("../../assets/images/table/large/person_topper.webp") as number),
  },
};

/** The same figure in the light of the lamp of a seat on the move, by the side the table is on, in the same cut. */
const LIT: Record<"left" | "right", typeof BUST> = {
  left: {
    bot: {
      crown: inTwo(300, () => require("../../assets/images/table/lit_bot_crown_left.webp") as number, () => require("../../assets/images/table/large/lit_bot_crown_left.webp") as number),
      horns: inTwo(300, () => require("../../assets/images/table/lit_bot_horns_left.webp") as number, () => require("../../assets/images/table/large/lit_bot_horns_left.webp") as number),
      nightcap: inTwo(300, () => require("../../assets/images/table/lit_bot_nightcap_left.webp") as number, () => require("../../assets/images/table/large/lit_bot_nightcap_left.webp") as number),
      cone: inTwo(300, () => require("../../assets/images/table/lit_bot_cone_left.webp") as number, () => require("../../assets/images/table/large/lit_bot_cone_left.webp") as number),
      topper: inTwo(300, () => require("../../assets/images/table/lit_bot_topper_left.webp") as number, () => require("../../assets/images/table/large/lit_bot_topper_left.webp") as number),
    },
    person: {
      crown: inTwo(300, () => require("../../assets/images/table/lit_person_crown_left.webp") as number, () => require("../../assets/images/table/large/lit_person_crown_left.webp") as number),
      horns: inTwo(300, () => require("../../assets/images/table/lit_person_horns_left.webp") as number, () => require("../../assets/images/table/large/lit_person_horns_left.webp") as number),
      nightcap: inTwo(300, () => require("../../assets/images/table/lit_person_nightcap_left.webp") as number, () => require("../../assets/images/table/large/lit_person_nightcap_left.webp") as number),
      cone: inTwo(300, () => require("../../assets/images/table/lit_person_cone_left.webp") as number, () => require("../../assets/images/table/large/lit_person_cone_left.webp") as number),
      topper: inTwo(300, () => require("../../assets/images/table/lit_person_topper_left.webp") as number, () => require("../../assets/images/table/large/lit_person_topper_left.webp") as number),
    },
  },
  right: {
    bot: {
      crown: inTwo(300, () => require("../../assets/images/table/lit_bot_crown_right.webp") as number, () => require("../../assets/images/table/large/lit_bot_crown_right.webp") as number),
      horns: inTwo(300, () => require("../../assets/images/table/lit_bot_horns_right.webp") as number, () => require("../../assets/images/table/large/lit_bot_horns_right.webp") as number),
      nightcap: inTwo(300, () => require("../../assets/images/table/lit_bot_nightcap_right.webp") as number, () => require("../../assets/images/table/large/lit_bot_nightcap_right.webp") as number),
      cone: inTwo(300, () => require("../../assets/images/table/lit_bot_cone_right.webp") as number, () => require("../../assets/images/table/large/lit_bot_cone_right.webp") as number),
      topper: inTwo(300, () => require("../../assets/images/table/lit_bot_topper_right.webp") as number, () => require("../../assets/images/table/large/lit_bot_topper_right.webp") as number),
    },
    person: {
      crown: inTwo(300, () => require("../../assets/images/table/lit_person_crown_right.webp") as number, () => require("../../assets/images/table/large/lit_person_crown_right.webp") as number),
      horns: inTwo(300, () => require("../../assets/images/table/lit_person_horns_right.webp") as number, () => require("../../assets/images/table/large/lit_person_horns_right.webp") as number),
      nightcap: inTwo(300, () => require("../../assets/images/table/lit_person_nightcap_right.webp") as number, () => require("../../assets/images/table/large/lit_person_nightcap_right.webp") as number),
      cone: inTwo(300, () => require("../../assets/images/table/lit_person_cone_right.webp") as number, () => require("../../assets/images/table/large/lit_person_cone_right.webp") as number),
      topper: inTwo(300, () => require("../../assets/images/table/lit_person_topper_right.webp") as number, () => require("../../assets/images/table/large/lit_person_topper_right.webp") as number),
    },
  },
};
const MEDAL_LIT = () => require("../../assets/images/table/lit_medal.webp") as number;

/** The figure's picture in medals: its size, and where the medal's middle falls in it. */
const BUST_IN_MEDALS = { w: 100 / 64, h: 116 / 64, x: 50 / 64, y: 80 / 64 };
/** The middle between its eyes in that picture, from its corner, and the width its eyes are drawn for, all in medals. */
const EYES: Record<FigureOf["who"], Record<Hat, { x: number; y: number }>> = {
  bot: { crown: { x: 48 / 64, y: 86.5 / 64 }, horns: { x: 49.5 / 64, y: 86.5 / 64 }, nightcap: { x: 48.7 / 64, y: 86.7 / 64 }, cone: { x: 45.3 / 64, y: 86.3 / 64 }, topper: { x: 55.2 / 64, y: 86 / 64 } },
  person: { crown: { x: 45.3 / 64, y: 86.3 / 64 }, horns: { x: 55.2 / 64, y: 86 / 64 }, nightcap: { x: 47 / 64, y: 86 / 64 }, cone: { x: 45.3 / 64, y: 86.3 / 64 }, topper: { x: 55.2 / 64, y: 86 / 64 } },
};
const EYES_FOR = 60.85 / 64;
/** Where on the medal a figure's chest stays however large it stands, in medals from the top. */
const CHEST = 0.79;
/** The middle its head turns about: the brim of its hat, the widest of it, which so keeps its place beside the table's rim. */
const BRIM = 0.2;
/** How far the tallest hat stands above the medal, in medals. */
export const FIGURE_OVER_MEDAL = 0.34;
/** How far the medal's dark rim and the light line round it reach past its face, for a medal this wide. */
const MEDAL = { size: 64, rim: 2.5, edge: 4 };
const SHADE = { y: 6, blur: 14 };
/** The initial that stands for a figure whose picture did not come, in medals. */
const INITIAL = 0.5;

/**
 * `share` of the dark tint over a figure's picture, as the filter that draws the same: `keeps` of every colour and `adds` of the
 * tint. On the web only, where a tinted copy is a filter of its own in the page; iOS lays one over the whole box and Android cuts at it.
 */
function darkened(share: number): string {
  const [keeps, adds] = [1 - share, share * TINT_LIGHT];
  const brightness = keeps + 2 * adds;
  return `contrast(${(keeps / brightness).toFixed(3)}) brightness(${brightness.toFixed(3)})`;
}
/** How light the tint is, which is a grey. */
const TINT_LIGHT = 0.15;

/**
 * A player, a bot or a person, as `figureOf` gives them standing out of their medal. The box is the medal's face:
 * the hat rises `FIGURE_OVER_MEDAL` above it.
 */
export function Figure({
  name,
  look,
  size,
  stature = 1,
  unit,
  mood,
  out = false,
  waits,
  lit,
  looking,
  litFrom = "left",
  testID,
  style,
  children,
}: {
  name: string;
  /** Who they are at a table with others, where `figuresAt` spreads the hats. */
  look?: FigureOf;
  /** The medal's diameter. */
  size: number;
  /** How large it stands on its medal, `FIGURE_OVER_MEDAL` being for 1. */
  stature?: number;
  /** Points to one of the design's, for the rim and the shadow, where the medal alone does not say. */
  unit?: number;
  /** For a figure that answers what happens; one that only names somebody leaves it out. */
  mood?: Mood;
  /** Out of the trick: drawn dark. A tint over the picture and not a `filter`, which iOS lays over the whole box and Android cuts at it. */
  out?: boolean;
  /** Somebody else is on move: a shade darker. Left out by a figure that never waits, which is then drawn without the shade. */
  waits?: boolean;
  /** How strongly the lamp over it burns, 0 to 1. Left out off the table, where no lamp is. */
  lit?: SharedValue<number>;
  /** Moves its eyes and its head, where it follows what goes on. */
  looking?: Readonly<Record<"eyes" | "head", ComponentProps<typeof Animated.View>["style"]>>;
  /** The side its lamp shines from, which is the table's. */
  litFrom?: "left" | "right";
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** Rings on the medal, which the figure stands in front of. */
  children?: ReactNode;
}) {
  const chosen = useChosenFigures();
  const { hat, who, medal } = look ?? figureOf(name, chosen);
  const u = unit ?? size / MEDAL.size;
  const tall = size * stature;
  const picture = useSharpest(BUST[who][hat](), tall * BUST_IN_MEDALS.w);
  const { asked, missing, onError, onLoad } = usePicture(picture);
  const litPicture = useSharpest(lit ? LIT[litFrom][who][hat]() : BUST[who][hat](), tall * BUST_IN_MEDALS.w);
  const bustLit = usePicture(litPicture);
  // Whoever is on move waits in the dark too, with their light over it: where that has not come nothing would say it is their turn.
  const unlit = useBurns(lit, bustLit.missing);
  const dark = out ? TableLook.out.of : waits && !unlit ? TableLook.out.waits : 0;
  const shaded = WEB && dark > 0 ? { filter: darkened(dark) } : undefined;
  const eyes = EYES[who][hat];
  const disc = { inset: -MEDAL.edge * u, borderRadius: size / 2 + MEDAL.edge * u };
  const medalLit = { left: -MEDAL.edge * u, top: -MEDAL.edge * u, width: size + 2 * MEDAL.edge * u, height: size + 2 * MEDAL.edge * u };
  const bust = {
    left: size / 2 - tall * BUST_IN_MEDALS.x,
    top: size * CHEST - tall * (BUST_IN_MEDALS.y + CHEST - 0.5),
    width: tall * BUST_IN_MEDALS.w,
    height: tall * BUST_IN_MEDALS.h,
  };
  const tint = !WEB && (out || waits !== undefined) && !missing && <Image source={picture} resizeMode="stretch" fadeDuration={0} tintColor={TableLook.out.tint} style={[styles.bust, bust, { opacity: dark }]} />;
  return (
    <View testID="figure" style={[{ width: size, height: size }, style]} {...a11yHidden()}>
      <View style={[styles.rim, disc, { borderWidth: (MEDAL.edge - MEDAL.rim) * u, boxShadow: `0px ${SHADE.y * u}px ${SHADE.blur * u}px ${TableLook.shade}` }]} />
      <Gradient
        testID={testID}
        colors={medal}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
      {lit && <Light testID="medal-lit" on={lit} out={out} source={MEDAL_LIT()} style={litFrom === "right" ? { ...medalLit, ...styles.over } : medalLit} />}
      {children}
      {out && <View testID="figure-out" style={[styles.veil, disc]} />}
      {missing && (
        <View testID="figure-initial" style={[StyleSheet.absoluteFill, styles.instead]}>
          <Text allowFontScaling={false} style={[styles.initial, { fontSize: size * INITIAL }]}>
            {nameInitial(name)}
          </Text>
        </View>
      )}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.head, looking?.head]}>
        <Image key={asked} testID="figure-bust" source={picture} onError={onError} onLoad={onLoad} resizeMode="stretch" fadeDuration={0} style={[styles.bust, bust, shaded]} />
        {!out && tint}
        {lit && !missing && <LightPicture testID="figure-lit" on={lit} out={out} source={litPicture} {...bustLit} style={bust} />}
        {!missing && <Eyes x={bust.left + tall * eyes.x} y={bust.top + tall * eyes.y} w={tall * EYES_FOR} who={who} gaze={who === "person" ? "person" : (botDifficultyOf(name) ?? "medium")} mood={mood} looking={looking?.eyes} style={out || !lit ? shaded : undefined} />}
        {out && tint}
      </Animated.View>
    </View>
  );
}

/** Whether the lamp over a figure burns, followed only `when` asked. */
function useBurns(lit: SharedValue<number> | undefined, when: boolean): boolean {
  const [burns, setBurns] = useState(false);
  useAnimatedReaction(
    () => when && lit !== undefined && lit.get() > 0.5,
    (now, was) => {
      if (now !== (was ?? false)) scheduleOnRN(setBurns, now);
    },
    webDeps([when, lit])
  );
  return when && burns;
}

interface Lit { testID: string; on: SharedValue<number>; /** Out of the trick, which no light hides. */ out: boolean; style: ViewStyle }

type Shown = { source: number } & ReturnType<typeof usePicture>;

/** A picture of light that comes up and goes with a lamp: always there, so that a turn builds nothing. */
function LightPicture({ testID, on, out, source, asked, missing, onError, onLoad, style }: Lit & Shown) {
  const burns = useAnimatedStyle(() => faded(out || missing ? 0 : lightInSteps(on.get())));
  useDecoded(source);
  return <Animated.Image key={asked} testID={testID} source={source} onError={onError} onLoad={onLoad} resizeMode="stretch" fadeDuration={0} style={[styles.bust, style as ImageStyle, burns]} />;
}

function Light({ source, ...light }: Lit & { source: number }) {
  return <LightPicture source={source} {...usePicture(source)} {...light} />;
}

const EMPTY_GLYPH_LARGE_FROM = 60;

/** A medal nobody stands out of yet, in `Figure`'s box. */
export function EmptyMedal({ size }: { size: number }) {
  return (
    <View style={[styles.empty, { width: size, height: size, borderRadius: size / 2 }]} {...a11yHidden()}>
      <Ionicons name="person-add-outline" size={size < EMPTY_GLYPH_LARGE_FROM ? IconSize.m : IconSize.l} color={Colors.textMuted} {...a11yHidden()} />
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: "center", justifyContent: "center", backgroundColor: Menu.well, borderWidth: 2, borderColor: Menu.wellEdge },
  instead: { alignItems: "center", justifyContent: "center" },
  initial: { fontFamily: Font.display, color: TableLook.onIvory },
  bust: { position: "absolute", pointerEvents: "none" },
  head: { transformOrigin: `50% ${100 * BRIM}%` },
  over: { transform: [{ scaleX: -1 }] },
  rim: { position: "absolute", backgroundColor: TableLook.medal.rim, borderColor: TableLook.medal.edge },
  veil: { position: "absolute", backgroundColor: TableLook.out.tint, opacity: TableLook.out.of },
});
