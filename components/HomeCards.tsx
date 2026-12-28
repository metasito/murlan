import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { Picture } from "@/components/parts/Picture";
import { Gradient } from "@/components/parts/Gradient";
import { GestureDetector, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { clamp, Easing, useAnimatedStyle, ReduceMotion, useDerivedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CARD_TALL, cardPose, faceShown, frontAt, namesSize, nearestFront, objectRoom, PAN_MAX, panLanding, placesBehind, turnsTo, undealt, type CardField } from "@/components/homeCardField";
import { WAYS_TO_PLAY, type HomeMode } from "@/components/homeMenuModel";
import { MODE_OBJECT, OBJECT_ON_CARD } from "@/components/ModeObject";
import { FRAME_CORNER, FRAME_METAL, FRAME_PERSPECTIVE, FRAME_SHADE, FRAME_SHADE_OPACITY, FRAME_WINDOW } from "@/components/parts/frameModel";
import { Portrait } from "@/components/parts/Portrait";
import { away, beatAt, CAMERA_MS, FLOWN_MS, type Flight } from "@/components/parts/camera";
import { SINK_MS } from "@/components/parts/press";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { useOrientedWindow, useZoom, useFontScale } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { onePlane } from "@/lib/onePlane";
import { Colors, Font, Layer, Menu, Motion, motionMs, RoomGround, withAlpha } from "@/lib/theme";
import { inTwo } from "@/lib/sharp";
import { absoluteBox } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";

/** A picture of the thing a card stands for, and where it sits: all in card widths, from the card's top left corner. */
interface HomeObject {
  picture: () => number;
  box: readonly [x: number, y: number, w: number, h: number];
}

interface HomeCardArt {
  front: () => number;
  waiting: () => number;
  object: HomeObject;
  /** The same thing cut short, for a waiting card that has no room for all of it. */
  short?: HomeObject;
  /** The object's size on the front card, and the share of its own panel it fills on a waiting one. */
  size: number;
  fits: number;
}

const ART: Record<HomeMode, HomeCardArt> = {
  online: {
    front: inTwo(605, () => require("../assets/images/home/front_online.webp") as number, () => require("../assets/images/home/large/front_online.webp") as number),
    waiting: inTwo(605, () => require("../assets/images/home/wait_online.webp") as number, () => require("../assets/images/home/large/wait_online.webp") as number),
    object: { picture: MODE_OBJECT.online, box: OBJECT_ON_CARD.online.box },
    size: OBJECT_ON_CARD.online.size,
    fits: 0.93,
  },
  friends: {
    front: inTwo(605, () => require("../assets/images/home/front_friends.webp") as number, () => require("../assets/images/home/large/front_friends.webp") as number),
    waiting: inTwo(605, () => require("../assets/images/home/wait_friends.webp") as number, () => require("../assets/images/home/large/wait_friends.webp") as number),
    object: { picture: MODE_OBJECT.friends, box: OBJECT_ON_CARD.friends.box },
    size: OBJECT_ON_CARD.friends.size,
    fits: 0.95,
  },
  offline: {
    front: inTwo(605, () => require("../assets/images/home/front_bots.webp") as number, () => require("../assets/images/home/large/front_bots.webp") as number),
    waiting: inTwo(605, () => require("../assets/images/home/wait_bots.webp") as number, () => require("../assets/images/home/large/wait_bots.webp") as number),
    object: { picture: MODE_OBJECT.offline, box: OBJECT_ON_CARD.offline.box },
    short: { picture: inTwo(331, () => require("../assets/images/home/object_bots_head.webp") as number, () => require("../assets/images/home/large/object_bots_head.webp") as number), box: [-0.0843, -0.1071, 1.1829, 1.3171] },
    size: OBJECT_ON_CARD.offline.size,
    fits: 1.06,
  },
  passAndPlay: {
    front: inTwo(605, () => require("../assets/images/home/front_passAndPlay.webp") as number, () => require("../assets/images/home/large/front_passAndPlay.webp") as number),
    waiting: inTwo(605, () => require("../assets/images/home/wait_passAndPlay.webp") as number, () => require("../assets/images/home/large/wait_passAndPlay.webp") as number),
    object: { picture: MODE_OBJECT.passAndPlay, box: OBJECT_ON_CARD.passAndPlay.box },
    size: OBJECT_ON_CARD.passAndPlay.size,
    fits: 0.86,
  },
};

const SHADOW = inTwo(360, () => require("../assets/images/home/shadow.webp") as number, () => require("../assets/images/home/large/shadow.webp") as number);

/** The bright panel behind a waiting card's thing, in card widths. */
const PANEL = { inset: 0.16, w: 0.34, corner: 0.055 };
const DEPTH_STEP = 20;
const NAME_SHADE_TOP = "38%";
const NAME_SHADE_FOOT = "70%";
const NAME_LEADING = 1.06;
const UNREACHABLE_DIM = 0.3;
/** The bright panel comes in once a card is this far back, and the short object takes over there. */
const PANEL_FROM = 0.45;
const SHORT_FROM = 0.5;

/** The front card draws back this much before the camera goes into it, and ends this far past the window. */
const PULL = 0.035;
const PAST = 1.14;

/** The card under the finger draws back this much and goes down this far, in card widths. */
const HELD = { shrink: 0.03, down: 0.0125 };
/** How far a finger goes before it is turning the hand and not pressing. */
const DRAG_SLOP = 7;
/** A finger's travel that turns the hand by one card, in card widths. */
const DRAG_PER_CARD = 0.85;
/** Where a card is dealt from after the opening, in card widths from its place, and how it is turned there. */
const DEAL_FROM = { x: 3.4, y: 0.5, turn: 24 };
const SPEED_MAX = 9;


function CardObject({ object, w }: { object: HomeObject; w: number }) {
  const [x, y, width, height] = object.box;
  return <Picture source={object.picture()} style={absoluteBox({ x, y, w: width, h: height }, w)} />;
}

/** Which card a finger is on, and how far down it is. */
interface Held {
  card: SharedValue<number>;
  press: SharedValue<number>;
}

export interface HomeCardFace {
  mode: HomeMode;
  /** The name as a waiting card shows it, one entry a line. */
  name: readonly string[];
  /** Who is asking the player in: while the card is in front it is their portrait. */
  guest?: string;
  /** Said under the name of a card that cannot be reached now. */
  unreachable?: boolean;
}

function HomeCardView({ face, size, index, inFront, turn, deal, held, field, flight, heroFlies }: { held: Held; face: HomeCardFace; /** Its name's, on the nearest waiting card. */ size: number; index: number; /** The one the camera goes into, wherever the hand still has it. */ inFront: boolean; turn: SharedValue<number>; deal: SharedValue<number>; field: CardField; flight: Flight; heroFlies: boolean }) {
  const window = useOrientedWindow();
  /** How large the front card is once its metal has passed every edge of the window. */
  const through = Math.max(window.width / (field.w * 0.9), window.height / (field.w * 1.3)) * PAST;
  const { w, places, arc, name } = field;
  const art = ART[face.mode];
  const panel = Menu.panel[face.mode];
  const bust = art.short !== undefined;
  const blocked = !!face.unreachable;
  // Upright only a waiting card's head shows, which its name fills: the thing on it would be cut in two.
  const upright = name.top !== undefined;
  const pose = useDerivedValue(() => cardPose({ places, arc }, placesBehind(index, turn.get())));

  const paint = useAnimatedStyle(() => ({ zIndex: Math.round(Layer.held + pose.get().depth * DEPTH_STEP) }));
  const body = useAnimatedStyle(() => {
    let { x, y, ry, rz, scale } = pose.get();
    const { rx } = pose.get();
    const behind = placesBehind(index, turn.get());
    const coming = undealt(behind, deal.get());
    const clock = flight.clock.get();
    const heading = flight.heading.get();
    const under = held.card.get() === index ? held.press.get() : 0;
    scale *= 1 - HELD.shrink * under;
    y += HELD.down * w * under;
    if (away(clock, heading)) {
      if (inFront && flight.to.get() !== "page") {
        const e = beatAt("dolly", clock, heading);
        const middle = Math.min(1, e * 1.5);
        const centred = middle * middle * (3 - 2 * middle);
        const pull = heading > 0 ? Math.sin(Math.PI * Math.min(1, clock / CAMERA_MS.pull)) * PULL : 0;
        scale = (scale * (1 - pull)) / (1 - e * (1 - 1 / through));
        x += (window.width / 2 - x) * centred;
        y += (window.height / 2 - y) * centred;
        ry *= 1 - Math.min(1, e * 2);
        rz *= 1 - Math.min(1, e * 2);
      } else {
        const e = beatAt(flight.to.get() === "page" ? "aside" : "others", clock, heading);
        const lying = window.width > window.height;
        x += window.width * (lying ? 0.62 * (1.25 - ((x - places[0].x) / w) * 0.35) : index % 2 ? 0.5 : -0.5) * e;
        y -= lying ? 0 : window.height * 0.5 * e;
        scale *= 1 + 0.55 * e;
        ry -= 26 * e;
      }
    }
    return {
      transform: onePlane([
        { translateX: x - w / 2 + coming * w * DEAL_FROM.x },
        { translateY: y - (w * CARD_TALL) / 2 + coming * w * DEAL_FROM.y },
        { perspective: w * FRAME_PERSPECTIVE },
        { rotateZ: `${rz + coming * DEAL_FROM.turn}deg` },
        { rotateY: `${ry}deg` },
        { rotateX: `${rx}deg` },
        { scale },
      ]),
    };
  });
  const waiting = useAnimatedStyle(() => ({ opacity: clamp((pose.get().waiting - PANEL_FROM) * 2.2, 0, 1) }));
  const strip = useAnimatedStyle(() => {
    const shown = faceShown(pose.get().side);
    const width = shown - 0.12;
    return { transform: [{ translateX: (FRAME_WINDOW.inset + 1 - shown + 0.004 + width / 2 - PANEL.w / 2) * w }, { scaleX: width / PANEL.w }] };
  });
  const object = useAnimatedStyle(() => {
    const { ry, side, waiting: back } = pose.get();
    const size = art.size + (objectRoom(side) / art.fits - art.size) * back;
    const lean = Math.tan((clamp(ry, -62, 62) * Math.PI) / 180);
    const drop = bust ? (1 - size) * 0.52 * (1 - back) + back * 0.02 : -back * 0.05;
    return { transform: [{ translateX: (side - lean * 0.06 - back * 0.006) * w }, { translateY: drop * w }, ...evenly(size)] };
  });
  const whole = useAnimatedStyle(() => {
    const flown = heroFlies && nearestFront(placesBehind(index, turn.get())) && away(flight.clock.get(), flight.heading.get());
    if (upright) return { opacity: flown ? 0 : 1 - clamp(pose.get().waiting * 3, 0, 1) };
    return { opacity: flown || (bust && pose.get().waiting > SHORT_FROM) ? 0 : 1 };
  });
  const visiting = useAnimatedStyle(() => ({ opacity: 1 - clamp(pose.get().waiting * 3, 0, 1) }));
  const short = useAnimatedStyle(() => ({ opacity: pose.get().waiting > SHORT_FROM ? 1 : 0 }));
  const reduceMotion = usePrefersReducedMotion();
  const lost = useOwnedValue(blocked ? 1 : 0);
  useEffect(() => lost.set(withTiming(blocked ? 1 : 0, { duration: motionMs("reveal", reduceMotion), reduceMotion: ReduceMotion.Never })), [blocked, lost, reduceMotion]);
  const dim = useAnimatedStyle(() => ({ opacity: pose.get().dim + UNREACHABLE_DIM * lost.get() * pose.get().waiting }));
  const named = useAnimatedStyle(() => ({ opacity: pose.get().name }));
  const level = useAnimatedStyle(() => ({ transform: [...evenly(places[1].scale / Math.min(places[1].scale, pose.get().scale))] }));

  const inner = w * (1 - 2 * FRAME_WINDOW.inset);
  return (
    <Animated.View style={[styles.layer, paint]}>
      <Animated.View style={[{ width: w, height: w * CARD_TALL }, body]}>
        <Picture source={SHADOW()} style={[absoluteBox(FRAME_SHADE, w), styles.shade]} />
        <View style={[styles.bleed, { borderRadius: w * FRAME_CORNER, backgroundColor: panel.back }]} />
        <Picture
          testID={`home-card-face-${face.mode}`}
          source={art.front()}
          instead={<Gradient testID={`home-card-plain-${face.mode}`} colors={RoomGround[face.mode]} style={[absoluteBox(FRAME_METAL, w), { borderRadius: w * FRAME_CORNER }]} />}
          style={absoluteBox(FRAME_METAL, w)}
        />
        <Animated.View style={[absoluteBox(FRAME_METAL, w), waiting]}>
          <Picture source={art.waiting()} w={w * FRAME_METAL.w} style={styles.whole} />
        </Animated.View>
        <View
          style={[
            styles.window,
            { left: w * FRAME_WINDOW.inset, top: w * FRAME_WINDOW.inset, width: inner, height: w * (CARD_TALL - 2 * FRAME_WINDOW.inset), borderRadius: w * FRAME_WINDOW.corner },
          ]}
        >
          <View style={{ position: "absolute", left: -w * FRAME_WINDOW.inset, top: -w * FRAME_WINDOW.inset, width: w, height: w * CARD_TALL }}>
            {!upright && <Animated.View
              style={[
                styles.panel,
                { top: w * PANEL.inset, bottom: w * PANEL.inset, width: w * PANEL.w, borderRadius: w * PANEL.corner },
                waiting,
                strip,
              ]}
            >
              <Gradient colors={panel.lit} style={styles.bleed} />
            </Animated.View>}
            <Animated.View style={[styles.bleed, object]}>
              <Animated.View style={[styles.bleed, whole]}>
                <CardObject object={art.object} w={w} />
              </Animated.View>
              {art.short && !upright ? (
                <Animated.View style={[styles.bleed, short]}>
                  <CardObject object={art.short} w={w} />
                </Animated.View>
              ) : null}
            </Animated.View>
          </View>
        </View>
        {face.guest !== undefined && (
          <Animated.View testID="home-guest" style={[styles.bleed, visiting]}>
            <Portrait name={face.guest} w={w} mood="glad" />
          </Animated.View>
        )}
        <Animated.View style={[styles.bleed, styles.dim, { borderRadius: w * FRAME_CORNER }, dim]} />
        <Animated.View style={[styles.bleed, named]}>
          <Gradient
            colors={upright ? NAME_SHADE_UPRIGHT : NAME_SHADE}
            style={[styles.nameShade, upright ? { top: 0, bottom: NAME_SHADE_FOOT } : { top: NAME_SHADE_TOP, bottom: 0 }, { borderRadius: w * FRAME_CORNER }]}
          />
          <Animated.View style={[styles.name, { left: name.x, width: name.w, top: name.top, bottom: name.bottom, transformOrigin: upright ? "left top" : "right bottom" }, level]}>
            <Text allowFontScaling={false} style={[styles.nameText, { fontSize: size, lineHeight: size * NAME_LEADING }]}>
              {face.name.join("\n")}
            </Text>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const NAME_SHADE = [withAlpha(Colors.shadow, 0), withAlpha(Colors.shadow, 0.72), withAlpha(Colors.shadow, 0.8)] as const;
const NAME_SHADE_UPRIGHT = [NAME_SHADE[1], withAlpha(Colors.shadow, 0.55), NAME_SHADE[0]] as const;

export interface HomeCardChoice extends HomeCardFace {
  /** The whole of what the card is called, with why it is not open to this player if it is not. */
  label: string;
}

/**
 * The four ways to play as one hand of cards. The front one is played by a tap; a tap on another
 * brings it to the front and, where nothing stands in its way, goes on into it. A drag turns the hand past any card that cannot be reached.
 */
export function HomeCards({
  cards,
  front,
  chosen,
  taken,
  turn,
  deal,
  flight,
  flies,
  field,
  onChoose,
  onTake,
  onRefuse,
  onPlay,
}: {
  cards: readonly HomeCardChoice[];
  /** The front card's place in `cards`. */
  front: number;
  /** The player brought it there, so the hand is seen to turn; otherwise it is simply there. */
  chosen: boolean;
  /** The camera is on its way into it already, so the hand turns no longer than that takes. */
  taken: boolean;
  /** How many cards the hand is turned by, for whatever else moves with it. */
  turn: SharedValue<number>;
  /** How much of the hand has been dealt: 1 but for the opening. */
  deal: SharedValue<number>;
  /** The camera's way into the front card and back. */
  flight: Flight;
  /** Which card's object the room draws itself while it flies. */
  flies: HomeMode | null;
  field: CardField;
  /** The hand was turned to it. */
  onChoose: (mode: HomeMode) => void;
  /** It was pressed where it waits. */
  onTake: (mode: HomeMode) => void;
  /** It was pressed and cannot be reached. */
  onRefuse: () => void;
  onPlay: () => void;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const zoom = useZoom();
  const aim = useOwnedValue(front);
  const from = useOwnedValue(0);
  const start = useOwnedValue(0);
  const dragged = useRef(false);
  const press = useOwnedValue(0);
  const under = useOwnedValue(-1);
  const [held] = useState<Held>(() => ({ card: under, press }));
  const hold = (index: number) => {
    "worklet";
    under.set(index);
    press.set(reduceMotion ? 1 : withTiming(1, { duration: SINK_MS, reduceMotion: ReduceMotion.Never }));
  };
  const release = () => {
    "worklet";
    press.set(reduceMotion ? 0 : withSpring(0, Motion.spring.release));
  };
  const perCard = field.w * DRAG_PER_CARD * zoom;
  const blocked = cards.map((card) => !!card.unreachable);
  const size = namesSize(cards.map(({ name }) => name), field, Math.max(1, useFontScale()));

  useLayoutEffect(() => {
    if (frontAt(aim.get()) === front) return;
    const to = aim.get() + turnsTo(front, aim.get());
    aim.set(to);
    turn.set(reduceMotion || !chosen ? to : taken ? withTiming(to, { duration: FLOWN_MS.front, easing: Easing.out(Easing.cubic) }) : withSpring(to, Motion.spring.turn));
  }, [aim, chosen, front, reduceMotion, taken, turn]);

  const chose = (index: number) => {
    uiFeedback("light");
    onChoose(WAYS_TO_PLAY[index]);
  };
  const setDragged = (value: boolean) => {
    dragged.current = value;
  };
  const pressIn = (index: number) => {
    setDragged(false);
    hold(index);
  };

  const pan = usePanGesture({
    activeOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    onActivate: (e) => {
      release();
      from.set(turn.get());
      start.set(e.translationX);
      scheduleOnRN(setDragged, true);
    },
    onUpdate: (e) => {
      const travelled = (start.get() - e.translationX) / perCard;
      turn.set(from.get() + clamp(travelled, -PAN_MAX, PAN_MAX));
    },
    onDeactivate: (e) => {
      const speed = clamp(-e.velocityX / perCard, -SPEED_MAX, SPEED_MAX);
      const base = aim.get();
      const to = panLanding({ turn: turn.get(), aim: base, speed, blocked, canceled: e.canceled });
      const changed = frontAt(to) !== frontAt(base);
      aim.set(to);
      // A cancelled pan was never let go, so its flick carries no spring either.
      turn.set(reduceMotion ? to : withSpring(to, { ...Motion.spring.turn, velocity: e.canceled ? 0 : speed }));
      if (changed) scheduleOnRN(chose, frontAt(to));
    },
  });
  const tap = useTapGesture({
    maxDistance: DRAG_SLOP,
    onBegin: () => hold(frontAt(aim.get())),
    onActivate: () => scheduleOnRN(onPlay),
    onFinalize: () => release(),
  });

  const waiting = [1, 2, 3].map((slot) => (front + slot) % cards.length);
  return (
    <View testID="home-play" style={styles.layer}>
      <View style={styles.layer} pointerEvents="none" {...a11yHidden()}>
        {cards.map((card, index) => (
          <HomeCardView key={card.mode} face={card} size={size} index={index} inFront={index === front} turn={turn} deal={deal} held={held} field={field} flight={flight} heroFlies={flies === card.mode} />
        ))}
      </View>
      <GestureDetector gesture={pan}>
        <View style={[styles.layer, styles.hand]}>
          <GestureDetector gesture={tap}>
            <View testID="home-front-card" style={[absoluteBox(field.front), styles.frontTap]} />
          </GestureDetector>
          {waiting.map((index, slot) => (
            // A disabled Pressable lets the touch through to this box, which answers it with why.
            <View
              key={slot}
              onStartShouldSetResponder={() => blocked[index]}
              onResponderGrant={() => pressIn(index)}
              onResponderTerminate={release}
              onResponderRelease={() => {
                release();
                if (!dragged.current) onRefuse();
              }}
              style={absoluteBox(field.strips[slot])}
            >
              <Pressable
                testID="home-mode-tile"
                onPressIn={() => pressIn(index)}
                onPressOut={release}
                onPress={() => {
                  if (dragged.current) return;
                  uiFeedback("light");
                  onTake(WAYS_TO_PLAY[index]);
                }}
                disabled={blocked[index]}
                accessibilityLabel={cards[index].label}
                {...a11yState({ role: "button", disabled: blocked[index] })}
                style={{ width: field.strips[slot].w, height: field.strips[slot].h }}
              />
            </View>
          ))}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, pointerEvents: "box-none" },
  hand: { zIndex: Layer.overlay },
  frontTap: Platform.OS === "web" ? { cursor: "pointer" } : {},
  bleed: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  whole: { width: "100%", height: "100%" },
  shade: { opacity: FRAME_SHADE_OPACITY },
  window: { position: "absolute", overflow: "hidden" },
  panel: { position: "absolute", left: 0, overflow: "hidden" },
  dim: { backgroundColor: Colors.shadow },
  nameShade: { position: "absolute", left: 0, right: 0 },
  name: { position: "absolute" },
  nameText: { fontFamily: Font.title, color: Menu.words },
});
