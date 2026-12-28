import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeLayout } from "@/components/homeCardField";
import { OPENING_ART } from "@/components/openingChunk";
import { HomeBackdrop } from "@/components/HomeBackdrop";
import type { HomeMode } from "@/components/homeMenuModel";
import { FIRST_UNDER_HAT, GLOW_CUT, HAT, LETTERS, PLATE, SEAT, SHEET, SUIT_CUTS, type Piece, type Quad } from "@/components/openingArt";
import { HAT_LANDS, HAT_ORIGIN, hatAt, letterAt, lightAt, logoAt, plateAt, roomAt, SHORT, suitAt, WHOLE, type Cut, type Flying } from "@/components/openingMotion";
import { FINISHED, openingPlace } from "@/components/openingPlace";
import { Wordmark } from "@/components/Wordmark";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { smallPicturesIn } from "@/lib/sharp";
import { Hold, Menu } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

const GLOW = 1024;
/** How far the room beyond reaches under the one that slides in. */
const UNDER = 2;

/** Angle, reach and size of each suit that flies out: a fixed handful, all above the logo's own line. */
const FLYING: readonly Flying[] = [
  [3.01, 330, 21],
  [3.25, 230, 17],
  [3.55, 370, 23],
  [3.77, 260, 16],
  [4.01, 350, 20],
  [4.31, 215, 18],
  [4.64, 300, 24],
  [4.88, 380, 17],
  [5.13, 240, 22],
  [5.31, 340, 16],
  [5.61, 270, 21],
  [5.83, 360, 18],
  [6.08, 225, 23],
  [6.32, 320, 19],
].map(([angle, reach, size]) => ({ angle, reach, size }));

/** One piece of the sheet, filling its parent. */
function Cutting({ cut: [x, y, w, h], width, height, onLoad, onError }: { cut: Quad; width: number; height: number; onLoad?: () => void; onError?: () => void }) {
  const sx = width / w;
  const sy = height / h;
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <Image
        source={OPENING_ART}
        resizeMode="stretch"
        fadeDuration={0}
        onLoad={onLoad}
        onError={onError}
        style={{ position: "absolute", left: -x * sx, top: -y * sy, width: SHEET.w * sx, height: SHEET.h * sy }}
      />
    </View>
  );
}

interface Playing {
  t: SharedValue<number>;
  cut: Cut;
  /** The word stood there before the clock started, so it does not come in. */
  standing: boolean;
  /** Points to one unit of the logo. */
  u: number;
}

const at = ([x, y, w, h]: Quad, u: number) => ({ position: "absolute" as const, left: x * u, top: y * u, width: w * u, height: h * u });

function Letter({ piece, i, t, cut, standing, u, children }: Playing & { piece: Piece; i: number; children?: ReactNode }) {
  const [, , w, h] = piece.box;
  const built = cut.from > 0;
  const style = useAnimatedStyle(() => {
    const { opacity, scaleX, scaleY, sink, turn } = letterAt(i, t.get(), built);
    return { opacity: standing ? 1 : built ? plateAt(t.get(), cut.from).opacity : opacity, transform: [{ translateY: sink * h * u }, { rotate: `${turn}deg` }, { scaleX }, { scaleY }] };
  });
  return (
    <Animated.View style={[at(piece.box, u), style]}>
      {children ?? <Cutting cut={piece.cut} width={w * u} height={h * u} />}
    </Animated.View>
  );
}

/** The first letter loses the corner the hat would not hide, as the hat comes down on it. */
function FirstLetter(props: Playing) {
  const { t, u } = props;
  const bare = useAnimatedStyle(() => ({ opacity: t.get() < HAT_LANDS ? 1 : 0 }));
  const under = useAnimatedStyle(() => ({ opacity: t.get() < HAT_LANDS ? 0 : 1 }));
  const whole = LETTERS[0];
  const [x, y, w, h] = FIRST_UNDER_HAT.box;
  return (
    <Letter {...props} piece={whole} i={0}>
      <Animated.View style={bare}>
        <Cutting cut={whole.cut} width={whole.box[2] * u} height={whole.box[3] * u} />
      </Animated.View>
      <Animated.View style={[at([x - whole.box[0], y - whole.box[1], w, h], u), under]}>
        <Cutting cut={FIRST_UNDER_HAT.cut} width={w * u} height={h * u} />
      </Animated.View>
    </Letter>
  );
}

function Plate({ t, cut, standing, u }: Playing) {
  const built = cut.from > 0;
  const style = useAnimatedStyle(() => {
    const { opacity, rise } = plateAt(t.get(), cut.from);
    return { opacity: standing ? 1 : opacity, transform: [{ translateY: built ? 0 : rise * u }] };
  });
  return (
    <Animated.View testID="opening-plate" style={[at(PLATE.box, u), style]}>
      <Cutting cut={PLATE.cut} width={PLATE.box[2] * u} height={PLATE.box[3] * u} />
    </Animated.View>
  );
}

function Hat({ t, u }: Playing) {
  const style = useAnimatedStyle(() => {
    const { opacity, x, y, turn, stretch } = hatAt(t.get());
    return {
      opacity,
      transform: [
        { translateX: (x - HAT.pivot.x) * u },
        { translateY: (y - HAT.pivot.y) * u },
        { rotate: `${turn}deg` },
        { scaleX: Math.pow(2 - stretch, 0.7) },
        { scaleY: stretch },
      ],
    };
  });
  return (
    <Animated.View style={[at([0, 0, HAT.w, HAT.h], u), { transformOrigin: `${HAT_ORIGIN[0]}% ${HAT_ORIGIN[1]}%` }, style]}>
      <Cutting cut={HAT.cut} width={HAT.w * u} height={HAT.h * u} />
    </Animated.View>
  );
}

function Suit({ flying, i, t, k, x, y }: { flying: Flying; i: number; t: SharedValue<number>; k: number; x: number; y: number }) {
  const cut = SUIT_CUTS[i % SUIT_CUTS.length];
  const height = flying.size * k;
  const width = (height * cut[2]) / cut[3];
  const style = useAnimatedStyle(() => {
    const pose = suitAt(flying, t.get());
    return {
      opacity: pose.scale === 0 ? 0 : 1,
      transform: [{ translateX: pose.x * k }, { translateY: pose.y * k }, { rotate: `${pose.turn}rad` }, ...evenly(pose.scale)],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute", left: x - width / 2, top: y - height / 2 }, style]}>
      <Cutting cut={cut} width={width} height={height} />
    </Animated.View>
  );
}

/**
 * The logo builds in the dark, its hat is tossed on, and the light comes on where it lands; then the
 * room slides in and the logo flies to its place on home. One clock drives it all.
 */
export function OpeningFilm({
  whole,
  standing,
  flies,
  mark,
  room,
  layout,
  onStart,
  onReveal,
  onEnd,
}: {
  /** The first launch's full length. */
  whole: boolean;
  standing: boolean;
  /** It ends on home: otherwise the logo stays where it is, in its room, until it is faded out. Not to change once it is on its way. */
  flies: boolean;
  /** The logo's own opacity. */
  mark: SharedValue<number>;
  room: HomeMode;
  layout: HomeLayout;
  /** The pictures are in, and the clock has started. */
  onStart: () => void;
  /** Home may be used: from here only the logo is still on its way. */
  onReveal: () => void;
  onEnd: () => void;
}) {
  const { width: vw, height: vh } = useOrientedWindow();
  const reduceMotion = usePrefersReducedMotion();
  const reduceFlashes = useReduceFlashes();
  const cut = whole ? WHOLE : SHORT;
  const [begun, setBegun] = useState(false);
  const [logoIn, setLogoIn] = useState(false);
  const t = useOwnedValue(cut.from);
  /** Just short of handing home over: the logo is whole, its room is in, and nothing moves. */
  const still = cut.reveal - 0.01;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const run = (to: number, from: number) => withTiming(to, { duration: (to - from) * 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never });
  const hold = () => {
    void Promise.race([smallPicturesIn(), new Promise((late) => setTimeout(late, Hold.logo))]).then(() => {
      if (live.current) t.set(run(cut.end, still));
    });
  };
  const begin = () => {
    if (begun) return;
    setBegun(true);
    onStart();
    t.set(run(still, cut.from));
  };
  const reveal = () => onReveal();
  const end = () => onEnd();
  useAnimatedReaction(
    () => (t.get() >= cut.end ? 3 : t.get() >= cut.reveal ? 2 : t.get() >= still ? 1 : 0),
    (step, before) => {
      if (before === null || step === before) return;
      if (step === 1) scheduleOnRN(hold);
      if (before < 2 && step >= 2) scheduleOnRN(reveal);
      if (step === 3) scheduleOnRN(end);
    }
  );

  const { k, logo } = layout;
  const [fx, fy, fw, fh] = FINISHED;
  const { u, cx, cy } = openingPlace({ width: vw, height: vh });
  const left = cx - (fw * u) / 2;
  const top = cy - (fh * u) / 2;
  const seat = { x: left + (SEAT.x - fx) * u, y: top + (SEAT.y - fy) * u };
  const play = { t, cut, standing, u };

  const appear = useAnimatedStyle(() => ({ opacity: flies && t.get() >= cut.reveal ? 0 : 1 }));
  const slide = useAnimatedStyle(() => {
    const { off, scale } = roomAt(t.get(), cut.reveal);
    return { transform: [{ translateX: -off * vw }, ...evenly(scale)] };
  });
  const dark = useAnimatedStyle(() => ({ opacity: lightAt(t.get(), cut.from).dark }));
  const flash = useAnimatedStyle(() => {
    const light = lightAt(t.get(), cut.from);
    return { opacity: reduceFlashes ? 0 : light.flash, transform: [...evenly(light.spread)] };
  });
  const flight = useAnimatedStyle(() => {
    const { home, turn, dip } = logoAt(flies ? t.get() : Math.min(t.get(), cut.reveal), cut.reveal);
    const scale = 1 + (logo.w / (fw * u) - 1) * home;
    return {
      opacity: mark.get(),
      transform: [
        { translateX: (logo.x + logo.w / 2 - cx) * home },
        { translateY: (logo.y + logo.h / 2 - cy) * home + dip },
        { rotate: `${turn}deg` },
        ...evenly(scale),
      ],
    };
  });
  const pieces = useAnimatedStyle(() => ({ opacity: logoIn && t.get() >= cut.reveal ? 0 : 1 }));
  const finished = useAnimatedStyle(() => ({ opacity: logoAt(t.get(), cut.reveal).finished }));

  if (reduceMotion) return null;
  return (
    <View testID="opening-film" style={[styles.whole, { opacity: begun ? 1 : 0 }]}>
      <Animated.View style={[styles.whole, appear]}>
        <Animated.View style={[styles.whole, slide]}>
          {/* The room's own mirror image stands past its edge until it has slid in, and a little way under it: two edges that only meet part between pixels as they slide. */}
          <View style={[styles.whole, styles.framed, styles.beyond]}>
            <HomeBackdrop mode={room} />
          </View>
          <View style={[styles.whole, styles.framed]}>
            <HomeBackdrop mode={room} />
          </View>
        </Animated.View>
        <Animated.View style={[styles.whole, styles.night, dark]} />
        <Animated.View style={[{ position: "absolute", left: seat.x - (GLOW * k) / 2, top: seat.y - (GLOW * k) / 2 }, flash]}>
          <Cutting cut={GLOW_CUT} width={GLOW * k} height={GLOW * k} onLoad={begin} onError={begun ? undefined : onEnd} />
        </Animated.View>
        {FLYING.map((flying, i) => (
          <Suit key={i} flying={flying} i={i} t={t} k={k} x={seat.x} y={seat.y} />
        ))}
      </Animated.View>
      <Animated.View style={[{ position: "absolute", left, top, width: fw * u, height: fh * u }, flight]}>
        <Animated.View style={[{ position: "absolute", left: -fx * u, top: -fy * u }, pieces]}>
          <Plate {...play} />
          {LETTERS.map((piece, i) => (i < 6 ? null : <Letter key={i} piece={piece} i={i} {...play} />))}
          <FirstLetter {...play} />
          {LETTERS.map((piece, i) => (i < 1 || i > 5 ? null : <Letter key={i} piece={piece} i={i} {...play} />))}
          <Hat {...play} />
        </Animated.View>
        <Animated.View style={finished}>
          {begun && <Wordmark width={fw * u} onLoad={() => setLogoIn(true)} />}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  whole: StyleSheet.absoluteFill,
  framed: { overflow: "hidden" },
  beyond: { left: "100%", right: "-100%", marginLeft: -UNDER, transform: [{ scaleX: -1 }] },
  night: { backgroundColor: Menu.night },
});
