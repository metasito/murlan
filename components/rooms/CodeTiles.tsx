import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { TextInput } from "@/components/parts/TextInput";
import { Picture } from "@/components/parts/Picture";
import { useFontScale } from "@/lib/device/orientation";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { keyboardBehavior } from "@/lib/device/keyboard";
import type { Box } from "@/components/homeCardField";
import { beatAt } from "@/components/parts/camera";
import { Sunk } from "@/components/parts/Track";
import { useFlight } from "@/components/rooms/Arriving";
import { a11yHidden, useA11yHint } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { linkedCode } from "@/lib/deepLink";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Enamel, EnamelEdge, enamelEdge, Font, Motion, TOUCH_TARGET_MIN } from "@/lib/theme";
import type { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { ROOM_CODE_LENGTH } from "@/shared/roomCode";
import { clamp01 } from "@/lib/timeline/easing";
import { boxStyle } from "@/components/boxStyle";
import { Slab } from "@/components/parts/Slab";
import { useShake } from "@/components/parts/useShake";
import { evenly } from "@/lib/evenly";

export const LINKS = {
  white: () => require("../../assets/images/room/link_white.webp") as number,
  pink: () => require("../../assets/images/room/link_pink.webp") as number,
};
export const linkPictures = (): number[] => Object.values(LINKS).map((picture) => picture());
const LINK = { w: 60, tall: 158 / 256, under: 0.44 };
const CORNER = 15;
const KEY_CORNER = 10;
const PAD = 5;
const GAP = 5;
const KEPT_GAP = 3;
const SIDE = 3;
const DROP = 14;
const KEYBOARD_GAP = 12;
const LETTER = 0.62;
const LEADING = 1.1;

/** One letter of a code, an ivory key that falls into the hollow kept for it. */
function Letter({ text, w, h, k, still = false }: { text: string; w: number; h: number; k: number; still?: boolean }) {
  const reduceMotion = usePrefersReducedMotion() || still;
  const down = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) down.set(withSpring(1, Motion.spring.land));
  }, [down, reduceMotion]);
  const falling = useAnimatedStyle(() => ({ opacity: Math.min(1, down.get() * 4), transform: [{ translateY: (down.get() - 1) * DROP * k }, ...evenly(1.25 - 0.25 * down.get())] }));
  // As large as its key already.
  const size = (Math.min(w, h) * LETTER) / Math.max(1, useFontScale());
  return (
    <Animated.View style={falling}>
      <Slab
        of="ivory"
        k={k}
        corner={KEY_CORNER}
        style={[styles.key, { width: w, height: h, ...enamelEdge("ivory", k, { cast: `0px ${6 * k}px ${8 * k}px rgba(0,0,0,0.5)` }) }]}
      >
        <Text style={[styles.letter, { fontSize: size, lineHeight: size * LEADING }]}>{text}</Text>
      </Slab>
    </Animated.View>
  );
}

/** A black board hung between two links of a chain, which the code of a room stands on. */
export function CodeBoard({ box, k, wrong = false, children }: { box: Box; k: number; wrong?: boolean; children: React.ReactNode }) {
  const flight = useFlight();
  const link = LINK.w * k;
  const out = link * (1 - LINK.under);
  const board = { width: box.w - 2 * out, height: box.h };
  const end = { width: link, height: link * LINK.tall, top: (box.h - link * LINK.tall) / 2 };
  const left = useAnimatedStyle(() => {
    const e = flight ? beatAt("seat3", flight.clock.get(), flight.heading.get()) : 1;
    return { opacity: clamp01(e * 5 - 0.6), transform: [{ translateX: (1 - e) * (box.w / 2 - out) }, { rotateZ: `${(1 - e) * -70}deg` }] };
  });
  const right = useAnimatedStyle(() => {
    const e = flight ? beatAt("seat3", flight.clock.get(), flight.heading.get()) : 1;
    return { opacity: clamp01(e * 5 - 0.6), transform: [{ translateX: (e - 1) * (box.w / 2 - out) }, { rotateZ: `${(1 - e) * 110}deg` }] };
  });
  const unrolled = useAnimatedStyle(() => {
    const e = flight ? beatAt("seat3", flight.clock.get(), flight.heading.get()) : 1;
    return { opacity: clamp01(e * 5 - 0.6), transform: [{ scaleX: Math.max(0.001, e) }] };
  });
  return (
    <View testID="code-board" style={{ width: box.w, height: box.h }}>
      <Animated.View style={[styles.link, end, { left: 0 }, left]} {...a11yHidden()}>
        <Picture source={LINKS.white()} style={styles.fill} />
      </Animated.View>
      <Animated.View style={[styles.link, end, { right: 0 }, right]} {...a11yHidden()}>
        <Picture source={LINKS.pink()} style={styles.fill} />
      </Animated.View>
      <Animated.View style={[{ marginLeft: out }, board, unrolled]}>
        <Sunk corner={CORNER * k} />
        {children}
        {/* Over the letters, whose own shadows fall below the board. */}
        {wrong && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: CORNER * k, boxShadow: EnamelEdge.refused }]} />}
      </Animated.View>
    </View>
  );
}

/** A code on its keys, side by side in a sunk board. */
export function CodeKeys({ code, box, k }: { code: string; box: { w: number; h: number }; k: number }) {
  const gap = KEPT_GAP * k;
  const w = (box.w - 2 * PAD * k - gap * (code.length - 1)) / code.length;
  return (
    <View style={[styles.row, { padding: PAD * k, gap }]} {...a11yHidden()}>
      {[...code].map((letter, i) => (
        <Letter key={i} text={letter} w={w} h={box.h - (2 * PAD + SIDE) * k} k={k} still />
      ))}
    </View>
  );
}

/** Where a room's code is typed: a hollow for every letter, and the one it goes into next a little lighter. */
export function CodeTiles({ box, k, value, onChange, field, open = true, wrong, label, hint }: { /** Why this code opened nothing. */ wrong?: string; box: Box; k: number; value: string; onChange: (code: string) => void; field?: ReturnType<typeof useGuardedSubmit>["field"]; /** Whether the camera has come to rest: what is typed on the way would be lost. */ open?: boolean; label: string; hint: string }) {
  const [focused, setFocused] = useState(false);
  const spoken = useA11yHint(hint);
  const inside = box.w - 2 * LINK.w * k * (1 - LINK.under) - 2 * PAD * k;
  const w = (inside - GAP * k * (ROOM_CODE_LENGTH - 1)) / ROOM_CODE_LENGTH;
  const h = box.h - 2 * PAD * k;
  const no = useShake(wrong);
  const input = useRef<TextInputInstance>(null);
  useEffect(() => {
    if (wrong !== undefined) input.current?.focus();
  }, [wrong]);
  const next = Math.min(value.length, ROOM_CODE_LENGTH - 1);
  return (
    <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} keyboardVerticalOffset={KEYBOARD_GAP} style={[styles.typed, boxStyle(box)]}>
      <Animated.View style={no}>
      <CodeBoard box={box} k={k} wrong={wrong !== undefined}>
        <View style={[styles.row, { padding: PAD * k, gap: GAP * k }]} {...a11yHidden()}>
          {Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => (
            <View key={i} testID="code-hollow" style={[styles.hollow, { width: w, height: h, borderRadius: KEY_CORNER * k }, focused && wrong === undefined && i === next && styles.next]}>
              {value[i] ? <Letter text={value[i]} w={w} h={h - SIDE * k} k={k} /> : null}
            </View>
          ))}
        </View>
        <TextInput
          ref={input}
          value={value}
          onChangeText={(text) => {
            const typed = linkedCode(text) ?? text.trim().toUpperCase();
            // What was refused is typed over, not on to.
            const next = (wrong !== undefined && typed.startsWith(value) ? typed.slice(value.length) : typed).slice(0, ROOM_CODE_LENGTH);
            if (next.length > value.length || wrong !== undefined) uiFeedback("selection");
            onChange(next);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...field}
          editable={open}
          returnKeyType="go"
          autoCapitalize="characters"
          autoCorrect={false}
          caretHidden
          accessibilityLabel={label}
          {...spoken.props}
          style={styles.input}
        />
        {spoken.node}
      </CodeBoard>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  link: { position: "absolute" },
  row: { flexDirection: "row", alignItems: "flex-start" },
  typed: { position: "absolute", justifyContent: "flex-end" },
  hollow: { backgroundColor: Enamel.slab.lit },
  // Round the hollow, which a letter covers.
  next: { backgroundColor: Enamel.off.lip, outlineColor: Colors.focusRing, outlineWidth: 2, outlineStyle: "solid" },
  key: { alignItems: "center", justifyContent: "center" },
  letter: { fontFamily: Font.display, color: Enamel.ivory.ink },
  // The letters are the keys' own: the field lies over them unseen, as large as the board.
  input: {
    ...StyleSheet.absoluteFill,
    minHeight: TOUCH_TARGET_MIN,
    color: "transparent",
    ...(Platform.OS === "web" ? ({ outlineStyle: "none", caretColor: "transparent" } as object) : null),
  },
});
