import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useOpenness } from "@/components/sheetMotion";
import { a11yHidden } from "@/lib/a11y";
import { KNOB_GLYPH, KnobGlyph } from "./knobGlyph";

/** The two glyphs' own strokes, in the icon font's units. */
const EM = 512;
const BAR = { w: 404, h: 52, apart: 96 };
const CROSS_W = 360;

/**
 * The menu key's three bars, which turn into the cross that closes it. The font's glyphs stand at
 * either end and the drawn bars only between them: a rounded box is not the glyph to the pixel.
 */
export function MenuGlyph({ open, knob, color }: { open: boolean; knob: number; color: string }) {
  const turned = useOpenness(open);
  const menu = useAnimatedStyle(() => ({ opacity: turned.get() === 0 ? 1 : 0 }));
  const cross = useAnimatedStyle(() => ({ opacity: turned.get() === 1 ? 1 : 0 }));
  const between = useAnimatedStyle(() => ({ opacity: turned.get() > 0 && turned.get() < 1 ? 1 : 0 }));
  const unit = (knob * KNOB_GLYPH) / EM;
  return (
    <View pointerEvents="none" {...a11yHidden()}>
      <Animated.View style={menu}>
        <KnobGlyph name="menu-outline" knob={knob} color={color} />
      </Animated.View>
      <Animated.View style={[styles.over, cross]}>
        <KnobGlyph name="close-outline" knob={knob} color={color} />
      </Animated.View>
      <Animated.View testID="menu-bars" style={[styles.over, between]}>
        {([1, 0, -1] as const).map((side) => (
          <Bar key={side} side={side} turned={turned} unit={unit} color={color} />
        ))}
      </Animated.View>
    </View>
  );
}

/** `side`: the upper bar, the one that goes, or the lower. */
function Bar({ side, turned, unit, color }: { side: 1 | 0 | -1; turned: SharedValue<number>; unit: number; color: string }) {
  const pose = useAnimatedStyle(() => {
    const at = turned.get();
    return {
      transform: [
        { translateY: -side * BAR.apart * unit * (1 - at) },
        { rotate: `${side * 45 * at}deg` },
        { scaleX: 1 - at * (side === 0 ? 1 : 1 - CROSS_W / BAR.w) },
      ],
    };
  });
  return <Animated.View style={[styles.bar, { width: BAR.w * unit, height: BAR.h * unit, borderRadius: (BAR.h * unit) / 2, backgroundColor: color }, pose]} />;
}

const styles = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  bar: { position: "absolute" },
});
