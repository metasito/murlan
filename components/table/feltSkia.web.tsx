// CanvasKit stays out of the web first load (docs/BUNDLE.md): the boundary that loads it is its
// own chunk, mounted a frame after the table has painted, and the fallback holds the felt until
// Skia has drawn — or for good, where WebGL is drawn on the CPU.
import { Component, lazy, type ComponentType, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { FeltFallback } from "./feltFallback";
import type { FeltProps } from "./feltReady";
import { levelShade } from "./rail";

const NoSkia = () => null;

/** A piece of the Skia chunk once CanvasKit has loaded, and nothing where it cannot. */
export function skiaPiece<P>(pick: (m: typeof import("./feltSkiaBoundary")) => ComponentType<P>) {
  return lazy(async (): Promise<{ default: ComponentType<P> }> => {
    const m = await import("./feltSkiaBoundary");
    return { default: (await m.canvasKitLoadsAtMount()) ? pick(m) : NoSkia };
  });
}

/** When the Skia chunk itself cannot load, the fallback felt stays and the table plays on. */
export class SkiaLoadFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The baked studio light (look A): the cloth is lit once into one DOM canvas and never redrawn while the light holds; no Skia felt. */
export function Felt({ rig, stops, pool }: FeltProps) {
  const shadeStyle = useAnimatedStyle(() => ({ opacity: levelShade(rig.lamp.value.level) }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <FeltFallback stops={stops} pool={pool} sx={rig.sx} sy={rig.sy} />
      <Animated.View testID="felt-level-shade" style={[StyleSheet.absoluteFill, styles.shade, shadeStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({ shade: { backgroundColor: "black" } });
