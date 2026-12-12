// CanvasKit stays out of the web first load (docs/BUNDLE.md): the boundary that loads it is its
// own chunk, mounted a frame after the table has painted, and the fallback holds the felt until
// Skia has drawn — or for good, where WebGL is drawn on the CPU.
import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { drawsOnGpu } from "./drawsOnGpu";
import { FeltFallback } from "./feltFallback";
import { isFeltWarm } from "./feltWarm";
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

const SkiaFelt = skiaPiece((m) => m.default);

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

export function Felt({ rig, stops, pool, ready, onReady, cards }: FeltProps) {
  // The warm-up has already paid for CanvasKit: Skia mounts at once and no fallback context is made.
  const [warm] = useState(() => isFeltWarm() && drawsOnGpu());
  const [skia, setSkia] = useState(warm);
  const shadeStyle = useAnimatedStyle(() => ({ opacity: levelShade(rig.lamp.value.level) }));

  useEffect(() => {
    if (warm) return;
    const id = requestAnimationFrame(() => setSkia(drawsOnGpu()));
    return () => cancelAnimationFrame(id);
  }, [warm]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {!ready && !warm && <FeltFallback stops={stops} pool={pool} sx={rig.sx} sy={rig.sy} />}
      {!ready && !warm && <Animated.View testID="felt-level-shade" style={[StyleSheet.absoluteFill, styles.shade, shadeStyle]} />}
      {skia && (
        <SkiaLoadFailed>
          <Suspense fallback={null}>
            <SkiaFelt lamp={rig.lamp} now={rig.now} tracks={rig.tracks} sx={rig.sx} sy={rig.sy} stops={stops} onReady={onReady} cards={cards} />
          </Suspense>
        </SkiaLoadFailed>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ shade: { backgroundColor: "black" } });
